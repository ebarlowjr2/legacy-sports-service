import express from 'express';
import cron from 'node-cron';
import os from 'os';
import { config, validateConfig } from './config';
import { LEAGUES } from './config/leagues';
import { ingestLeagueRange } from './ingest/espnLeagueRange';
import { ingestLeagueToday } from './ingest/espnLeagueToday';
import { ingestNbaRange, ingestNbaToday } from './ingest/espnNba';
import { backfillAllEventTeamIds } from './tasks/backfillEventTeamIds';
import { espnLeagueTodaySummary } from './lib/espnHasGamesToday';
import { supabaseAdmin } from './lib/supabaseAdmin';
import { acquireLock, releaseLock } from './lib/ingestLock';
import { ingestRostersForSport, ingestRosterForTeam, ingestAllRosters } from './ingest/rosters';

const app = express();

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    service: 'legacy-sports-service',
    leagues: LEAGUES.map(l => l.league),
  });
});

// Manual trigger endpoint (for testing) - today only
app.get('/ingest/nba/today', async (req, res) => {
  try {
    const result = await ingestNbaToday();
    res.json({ success: true, ...result });
  } catch (error) {
    console.error('[API] Error in /ingest/nba/today:', error);
    res.status(500).json({ success: false, error: String(error) });
  }
});

// Manual trigger endpoint - full range (last 7 + next 7 days)
app.get('/ingest/nba/range', async (req, res) => {
  try {
    const daysBack = parseInt(req.query.daysBack as string) || 7;
    const daysForward = parseInt(req.query.daysForward as string) || 7;
    const result = await ingestNbaRange(daysBack, daysForward);
    res.json({ success: true, ...result, daysBack, daysForward });
  } catch (error) {
    console.error('[API] Error in /ingest/nba/range:', error);
    res.status(500).json({ success: false, error: String(error) });
  }
});

// Generic league today-only ingestion endpoint
app.get('/ingest/league/:league/today', async (req, res) => {
  const leagueParam = String(req.params.league || '').toUpperCase();
  const cfg = LEAGUES.find(l => l.league === leagueParam);
  if (!cfg) return res.status(400).json({ ok: false, error: `Unknown league: ${leagueParam}` });

  try {
    const result = await ingestLeagueToday(cfg);
    res.json({ ok: true, result });
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e?.message || 'ingest failed' });
  }
});

// Generic league ingestion endpoint
app.get('/ingest/league/:league/range', async (req, res) => {
  try {
    const leagueParam = String(req.params.league || '').toUpperCase();
    const back = Number(req.query.back ?? 7);
    const ahead = Number(req.query.ahead ?? 7);

    const cfg = LEAGUES.find(l => l.league === leagueParam);
    if (!cfg) {
      return res.status(400).json({ ok: false, error: `Unknown league: ${leagueParam}. Available: ${LEAGUES.map(l => l.league).join(', ')}` });
    }

    const result = await ingestLeagueRange(cfg, back, ahead);
    res.json({ ok: true, result });
  } catch (error) {
    console.error(`[API] Error in /ingest/league/:league/range:`, error);
    res.status(500).json({ ok: false, error: String(error) });
  }
});

// Backfill event team IDs from raw JSON
app.get('/tasks/backfill-event-team-ids', async (req, res) => {
  try {
    console.log('[API] Starting backfill of event team IDs...');
    const result = await backfillAllEventTeamIds();
    res.json({ ok: true, ...result });
  } catch (error) {
    console.error('[API] Error in /tasks/backfill-event-team-ids:', error);
    res.status(500).json({ ok: false, error: String(error) });
  }
});

// Ingest all leagues today-only (for frequent live updates)
app.get('/ingest/all/today', async (_req, res) => {
  const results = [];
  for (const cfg of LEAGUES) {
    try {
      results.push(await ingestLeagueToday(cfg));
    } catch (e) {
      results.push({ league: cfg.league, error: 'failed' });
    }
  }
  const totalEvents = results.reduce((sum, r: any) => sum + (r.eventRows || 0), 0);
  const totalTeams = results.reduce((sum, r: any) => sum + (r.teamRows || 0), 0);
  console.log(`[API] All-league today ingest complete: ${totalEvents} events, ${totalTeams} teams`);
  res.json({ ok: true, results, totalEvents, totalTeams });
});

// Smart ingest - skips leagues with no games today, logs metrics
// Protected by DB-based ingest lock to prevent overlapping jobs
app.get('/ingest/all/today-smart', async (_req, res) => {
  const owner = `lightsail:${os.hostname()}:today-smart`;

  const lock = await acquireLock(owner, 600);
  if (!lock.ok) {
    return res.status(429).json({ ok: false, error: 'INGEST_LOCKED', lock });
  }

  try {
    const results: any[] = [];

    for (const cfg of LEAGUES) {
      const started = Date.now();
      let runId: string | null = null;

      try {
        // create run row
        const { data: runRow, error: runErr } = await supabaseAdmin
          .from('sports_ingest_runs')
          .insert({
            league: cfg.league,
            sport: cfg.sport,
            mode: 'today',
            ok: true,
            events_count: 0,
            live_count: 0,
            started_at: new Date().toISOString(),
          })
          .select('id')
          .single();

        if (!runErr) runId = runRow?.id;

        const summary = await espnLeagueTodaySummary(cfg.espnPath);

        // update counts early
        if (runId) {
          await supabaseAdmin
            .from('sports_ingest_runs')
            .update({ events_count: summary.eventsCount, live_count: summary.liveCount })
            .eq('id', runId);
        }

        if (!summary.hasGames) {
          const duration = Date.now() - started;
          if (runId) {
            await supabaseAdmin
              .from('sports_ingest_runs')
              .update({
                finished_at: new Date().toISOString(),
                duration_ms: duration,
                ok: true,
              })
              .eq('id', runId);
          }

          console.log(`[Smart] ${cfg.league}: skipped (0 games today)`);
          results.push({ league: cfg.league, skipped: true, events: 0 });
          continue;
        }

        const ingest = await ingestLeagueToday(cfg, summary.events);

        const duration = Date.now() - started;
        if (runId) {
          await supabaseAdmin
            .from('sports_ingest_runs')
            .update({
              finished_at: new Date().toISOString(),
              duration_ms: duration,
              ok: true,
            })
            .eq('id', runId);
        }

        console.log(`[Smart] ${cfg.league}: ingested ${ingest.eventRows} events (${summary.liveCount} live) in ${duration}ms`);
        results.push({ ...ingest, skipped: false, liveCount: summary.liveCount });
      } catch (e: any) {
        const duration = Date.now() - started;
        if (runId) {
          await supabaseAdmin
            .from('sports_ingest_runs')
            .update({
              finished_at: new Date().toISOString(),
              duration_ms: duration,
              ok: false,
              error: e?.message || 'failed',
            })
            .eq('id', runId);
        }
        console.error(`[Smart] ${cfg.league}: failed - ${e?.message}`);
        results.push({ league: cfg.league, error: e?.message || 'failed' });
      }
    }

    const totalEvents = results.reduce((sum, r: any) => sum + (r.eventRows || 0), 0);
    const skipped = results.filter((r: any) => r.skipped).length;
    console.log(`[Smart] Complete: ${totalEvents} events, ${skipped}/${LEAGUES.length} leagues skipped`);
    return res.json({ ok: true, lock, results, totalEvents, skipped });
  } catch (e: any) {
    return res.status(500).json({ ok: false, error: e?.message || 'failed' });
  } finally {
    await releaseLock(owner);
  }
});

// Ingest all leagues at once
// Protected by DB-based ingest lock to prevent overlapping jobs
app.get('/ingest/all/range', async (req, res) => {
  const owner = `lightsail:${os.hostname()}:all-range`;

  const lock = await acquireLock(owner, 600);
  if (!lock.ok) {
    return res.status(429).json({ ok: false, error: 'INGEST_LOCKED', lock });
  }

  try {
    const back = Number(req.query.back ?? 7);
    const ahead = Number(req.query.ahead ?? 7);

    console.log(`[API] Starting all-league ingestion: back=${back}, ahead=${ahead}`);

    const results = [];
    for (const cfg of LEAGUES) {
      const r = await ingestLeagueRange(cfg, back, ahead);
      results.push(r);
    }

    const totalEvents = results.reduce((sum, r) => sum + r.eventRows, 0);
    const totalTeams = results.reduce((sum, r) => sum + r.teamRows, 0);
    console.log(`[API] All-league ingestion complete: ${totalEvents} events, ${totalTeams} teams`);

    return res.json({ ok: true, lock, results, totalEvents, totalTeams });
  } catch (error) {
    console.error('[API] Error in /ingest/all/range:', error);
    return res.status(500).json({ ok: false, error: String(error) });
  } finally {
    await releaseLock(owner);
  }
});

// Smart today-only ingestion - every 5 minutes (skips leagues with no games, logs metrics)
async function runSmartTodayIngestion() {
  console.log('[Cron] Starting smart today ingestion (all leagues)...');
  
  const owner = `lightsail:${os.hostname()}:cron-today-smart`;
  const lock = await acquireLock(owner, 600);
  if (!lock.ok) {
    console.log(`[Cron] Smart ingestion skipped - lock held by ${lock.locked_by}`);
    return;
  }

  try {
    const results: any[] = [];

    for (const cfg of LEAGUES) {
      const started = Date.now();
      let runId: string | null = null;

      try {
        // create run row
        const { data: runRow, error: runErr } = await supabaseAdmin
          .from('sports_ingest_runs')
          .insert({
            league: cfg.league,
            sport: cfg.sport,
            mode: 'today',
            ok: true,
            events_count: 0,
            live_count: 0,
            started_at: new Date().toISOString(),
          })
          .select('id')
          .single();

        if (!runErr) runId = runRow?.id;

        const summary = await espnLeagueTodaySummary(cfg.espnPath);

        // update counts early
        if (runId) {
          await supabaseAdmin
            .from('sports_ingest_runs')
            .update({ events_count: summary.eventsCount, live_count: summary.liveCount })
            .eq('id', runId);
        }

        if (!summary.hasGames) {
          const duration = Date.now() - started;
          if (runId) {
            await supabaseAdmin
              .from('sports_ingest_runs')
              .update({
                finished_at: new Date().toISOString(),
                duration_ms: duration,
                ok: true,
              })
              .eq('id', runId);
          }
          results.push({ league: cfg.league, skipped: true, events: 0 });
          continue;
        }

        const ingest = await ingestLeagueToday(cfg, summary.events);

        const duration = Date.now() - started;
        if (runId) {
          await supabaseAdmin
            .from('sports_ingest_runs')
            .update({
              finished_at: new Date().toISOString(),
              duration_ms: duration,
              ok: true,
            })
            .eq('id', runId);
        }

        results.push({ ...ingest, skipped: false, liveCount: summary.liveCount });
      } catch (e: any) {
        const duration = Date.now() - started;
        if (runId) {
          await supabaseAdmin
            .from('sports_ingest_runs')
            .update({
              finished_at: new Date().toISOString(),
              duration_ms: duration,
              ok: false,
              error: e?.message || 'failed',
            })
            .eq('id', runId);
        }
        results.push({ league: cfg.league, error: e?.message || 'failed' });
      }
    }

    const totalEvents = results.reduce((sum, r: any) => sum + (r.eventRows || 0), 0);
    const skipped = results.filter((r: any) => r.skipped).length;
    console.log(`[Cron] Smart ingestion complete: ${totalEvents} events, ${skipped}/${LEAGUES.length} leagues skipped`);
  } catch (error) {
    console.error('[Cron] Smart ingestion failed:', error);
  } finally {
    await releaseLock(owner);
  }
}

// Scheduled ingestion - small window every 2 hours (catches schedule changes)
async function runScheduledIngestion() {
  console.log('[Cron] Starting scheduled all-league ingestion (small window)...');
  
  const owner = `lightsail:${os.hostname()}:cron-scheduled`;
  const lock = await acquireLock(owner, 600);
  if (!lock.ok) {
    console.log(`[Cron] Scheduled ingestion skipped - lock held by ${lock.locked_by}`);
    return;
  }

  try {
    const results = [];
    for (const cfg of LEAGUES) {
      const r = await ingestLeagueRange(cfg, 2, 2); // Last 2 + next 2 days
      results.push(r);
    }
    const totalEvents = results.reduce((sum, r) => sum + r.eventRows, 0);
    const totalTeams = results.reduce((sum, r) => sum + r.teamRows, 0);
    console.log(`[Cron] Scheduled ingestion complete: ${totalEvents} events, ${totalTeams} teams across ${LEAGUES.length} leagues`);
  } catch (error) {
    console.error('[Cron] Scheduled ingestion failed:', error);
  } finally {
    await releaseLock(owner);
  }
}

// Nightly full backfill - all leagues, full range
async function runNightlyBackfill() {
  console.log('[Cron] Starting nightly full backfill (all leagues)...');
  
  const owner = `lightsail:${os.hostname()}:cron-nightly`;
  const lock = await acquireLock(owner, 600);
  if (!lock.ok) {
    console.log(`[Cron] Nightly backfill skipped - lock held by ${lock.locked_by}`);
    return;
  }

  try {
    const results = [];
    for (const cfg of LEAGUES) {
      const r = await ingestLeagueRange(cfg, 7, 7); // Last 7 + next 7 days
      results.push(r);
    }
    const totalEvents = results.reduce((sum, r) => sum + r.eventRows, 0);
    const totalTeams = results.reduce((sum, r) => sum + r.teamRows, 0);
    console.log(`[Cron] Nightly backfill complete: ${totalEvents} events, ${totalTeams} teams across ${LEAGUES.length} leagues`);
  } catch (error) {
    console.error('[Cron] Nightly backfill failed:', error);
  } finally {
    await releaseLock(owner);
  }
}

// Initial ingestion on startup - all leagues, full range
async function runInitialIngestion() {
  console.log('[Startup] Running initial ingestion (all leagues, full range)...');
  
  const owner = `lightsail:${os.hostname()}:startup`;
  const lock = await acquireLock(owner, 600);
  if (!lock.ok) {
    console.log(`[Startup] Initial ingestion skipped - lock held by ${lock.locked_by}`);
    return;
  }

  try {
    const results = [];
    for (const cfg of LEAGUES) {
      const r = await ingestLeagueRange(cfg, 7, 7);
      results.push(r);
    }
    const totalEvents = results.reduce((sum, r) => sum + r.eventRows, 0);
    const totalTeams = results.reduce((sum, r) => sum + r.teamRows, 0);
    console.log(`[Startup] Initial ingestion complete: ${totalEvents} events, ${totalTeams} teams across ${LEAGUES.length} leagues`);
  } catch (error) {
    console.error('[Startup] Initial ingestion failed:', error);
  } finally {
    await releaseLock(owner);
  }
}

// --- Roster ingestion endpoints ---

// Ingest all team rosters for a sport
app.get('/ingest/:sport/rosters', async (req, res) => {
  const sport = String(req.params.sport).toUpperCase();
  const validSports = LEAGUES.map(l => l.sport);
  if (!validSports.includes(sport)) {
    return res.status(400).json({ ok: false, error: `Unknown sport: ${sport}. Available: ${validSports.join(', ')}` });
  }

  const owner = `lightsail:${os.hostname()}:roster-${sport}`;
  const lock = await acquireLock(owner, 600);
  if (!lock.ok) {
    return res.status(429).json({ ok: false, error: 'INGEST_LOCKED', lock });
  }

  try {
    const result = await ingestRostersForSport(sport);
    return res.json({ ok: true, ...result });
  } catch (e: any) {
    return res.status(500).json({ ok: false, error: e?.message || 'roster ingest failed' });
  } finally {
    await releaseLock(owner);
  }
});

// Ingest roster for a single team
app.get('/ingest/:sport/rosters/team/:teamId', async (req, res) => {
  const sport = String(req.params.sport).toUpperCase();
  const teamId = req.params.teamId;

  try {
    const result = await ingestRosterForTeam(sport, teamId);
    return res.json({ ok: true, ...result });
  } catch (e: any) {
    return res.status(500).json({ ok: false, error: e?.message || 'roster ingest failed' });
  }
});

// Debug: player count per sport
app.get('/debug/:sport/players/count', async (req, res) => {
  const sport = String(req.params.sport).toUpperCase();

  try {
    const { count, error } = await supabaseAdmin
      .from('sports_players')
      .select('id', { count: 'exact', head: true })
      .eq('sport', sport);

    if (error) throw error;
    return res.json({ ok: true, sport, count: count ?? 0 });
  } catch (e: any) {
    return res.status(500).json({ ok: false, error: e?.message });
  }
});

// Debug: player count for all sports
app.get('/debug/players/count', async (_req, res) => {
  try {
    const sports = ['NBA', 'NFL', 'MLB', 'NHL'];
    const counts: Record<string, number> = {};

    for (const sport of sports) {
      const { count, error } = await supabaseAdmin
        .from('sports_players')
        .select('id', { count: 'exact', head: true })
        .eq('sport', sport);

      if (error) throw error;
      counts[sport] = count ?? 0;
    }

    return res.json({ ok: true, counts, total: Object.values(counts).reduce((a, b) => a + b, 0) });
  } catch (e: any) {
    return res.status(500).json({ ok: false, error: e?.message });
  }
});

// --- Roster cron functions ---

async function runNightlyRosterRefresh() {
  console.log('[Cron] Starting nightly roster refresh (all sports)...');

  const owner = `lightsail:${os.hostname()}:cron-roster-nightly`;
  const lock = await acquireLock(owner, 900);
  if (!lock.ok) {
    console.log(`[Cron] Roster refresh skipped - lock held by ${lock.locked_by}`);
    return;
  }

  try {
    const { results, totalPlayers } = await ingestAllRosters();
    console.log(`[Cron] Nightly roster refresh complete: ${totalPlayers} total players across ${results.length} sports`);
  } catch (error) {
    console.error('[Cron] Nightly roster refresh failed:', error);
  } finally {
    await releaseLock(owner);
  }
}

async function runHotRosterRefresh() {
  console.log('[Cron] Starting hot roster refresh (NBA + NHL)...');

  const owner = `lightsail:${os.hostname()}:cron-roster-hot`;
  const lock = await acquireLock(owner, 600);
  if (!lock.ok) {
    console.log(`[Cron] Hot roster refresh skipped - lock held by ${lock.locked_by}`);
    return;
  }

  try {
    const nba = await ingestRostersForSport('NBA');
    const nhl = await ingestRostersForSport('NHL');
    console.log(`[Cron] Hot roster refresh complete: NBA=${nba.playersUpserted}, NHL=${nhl.playersUpserted}`);
  } catch (error) {
    console.error('[Cron] Hot roster refresh failed:', error);
  } finally {
    await releaseLock(owner);
  }
}

async function main() {
  console.log('[Startup] Legacy Sports Service starting...');
  
  // Validate environment variables
  validateConfig();
  console.log('[Startup] Configuration validated');
  
  // Start Express server
  app.listen(config.port, () => {
    console.log(`[Startup] Server listening on port ${config.port}`);
    console.log(`[Startup] Health check: http://localhost:${config.port}/health`);
  });
  
  // Run initial ingestion
  await runInitialIngestion();
  
  // Schedule cron jobs
  // Every 5 minutes: smart today ingestion (skips leagues with no games, logs metrics)
  cron.schedule('*/5 * * * *', runSmartTodayIngestion);
  console.log('[Startup] Cron job scheduled: every 5 minutes (smart today, all leagues)');
  
  // Every 2 hours: small window ingestion (catches schedule changes)
  cron.schedule('0 */2 * * *', runScheduledIngestion);
  console.log('[Startup] Cron job scheduled: every 2 hours (small window, all leagues)');
  
  // Every night at 3 AM: full backfill (last 7 + next 7 days) for all leagues
  cron.schedule('0 3 * * *', runNightlyBackfill);
  console.log('[Startup] Cron job scheduled: nightly at 3 AM (full backfill, all leagues)');

  // Every night at 4 AM: roster refresh for all sports
  cron.schedule('0 4 * * *', runNightlyRosterRefresh);
  console.log('[Startup] Cron job scheduled: nightly at 4 AM (roster refresh, all sports)');

  // Every 6 hours: hot roster refresh for NBA + NHL
  cron.schedule('0 */6 * * *', runHotRosterRefresh);
  console.log('[Startup] Cron job scheduled: every 6 hours (hot roster refresh, NBA + NHL)');
  
  console.log('[Startup] Legacy Sports Service ready!');
}

main().catch((error) => {
  console.error('[Fatal] Service failed to start:', error);
  process.exit(1);
});
