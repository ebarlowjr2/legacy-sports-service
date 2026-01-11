// Generic ESPN league ingestion - works for any sport using ESPN scoreboard API
import { dateRangeDays } from '../lib/dates';
import { fetchEspnScoreboard, normalizeEspnEventToSportsEvent, SportsEventRow } from '../lib/normalizeEspn';
import { upsertSportsEvents } from '../lib/upsert';
import { extractTeamsFromEspnEvent, SportsTeamRow } from '../lib/normalizeEspnTeams';
import { upsertSportsTeams } from '../lib/upsertTeams';
import { LeagueConfig } from '../config/leagues';
import { supabaseAdmin } from '../lib/supabaseAdmin';

// Dedupe teams by provider + provider_team_id
function dedupeTeams(rows: SportsTeamRow[]): SportsTeamRow[] {
  const map = new Map<string, SportsTeamRow>();
  for (const r of rows) {
    const key = `${r.provider}:${r.provider_team_id}`;
    if (!map.has(key)) map.set(key, r);
  }
  return Array.from(map.values());
}

export async function ingestLeagueRange(
  leagueCfg: LeagueConfig,
  back: number = 7,
  ahead: number = 7
): Promise<{ league: string; datesProcessed: number; teamRows: number; eventRows: number }> {
  const dates = dateRangeDays(back, ahead);
  const allEventRows: SportsEventRow[] = [];
  const allTeamRows: SportsTeamRow[] = [];

  console.log(`[ESPN ${leagueCfg.league}] Starting range ingestion: ${dates.length} dates (${back} back, ${ahead} forward)`);

  for (const dt of dates) {
    try {
      const json = await fetchEspnScoreboard(leagueCfg.espnPath, dt);
      const events = json?.events || [];

      for (const ev of events) {
        const meta = { sport: leagueCfg.sport, league: leagueCfg.league, provider: 'espn' };

        // Extract + accumulate teams
        const teams = extractTeamsFromEspnEvent(ev, meta);
        allTeamRows.push(...teams);

        // Normalize event
        const row = normalizeEspnEventToSportsEvent(ev, meta);
        if (row) allEventRows.push(row);
      }

      console.log(`[ESPN ${leagueCfg.league}] Processed ${events.length} events for ${dt}`);

      // Small delay to avoid rate limiting
      await new Promise(resolve => setTimeout(resolve, 300));
    } catch (err) {
      console.error(`[ESPN ${leagueCfg.league}] Ingest failed for date ${dt}:`, err);
      // Continue with other dates even if one fails
    }
  }

  // Upsert teams first (so we can link later)
  const dedupedTeams = dedupeTeams(allTeamRows);
  if (dedupedTeams.length > 0) {
    await upsertSportsTeams(dedupedTeams);
  }

  // Upsert events
  if (allEventRows.length > 0) {
    await upsertSportsEvents(allEventRows);
  }

  // Link events to teams via SQL function
  if (allEventRows.length > 0 && dedupedTeams.length > 0) {
    try {
      await supabaseAdmin.rpc('link_event_teams');
      console.log(`[ESPN ${leagueCfg.league}] Linked events to teams`);
    } catch (err) {
      console.error(`[ESPN ${leagueCfg.league}] Failed to link events to teams:`, err);
      // Don't throw - linking is non-critical
    }
  }

  console.log(`[ESPN ${leagueCfg.league}] Range ingestion complete: ${allEventRows.length} events, ${dedupedTeams.length} teams from ${dates.length} dates`);

  return {
    league: leagueCfg.league,
    datesProcessed: dates.length,
    teamRows: dedupedTeams.length,
    eventRows: allEventRows.length,
  };
}
