// Today-only ingest for faster live game updates
import { formatYYYYMMDD } from '../lib/dates';
import { fetchEspnScoreboard, normalizeEspnEventToSportsEvent } from '../lib/normalizeEspn';
import { extractTeamsFromEspnEvent } from '../lib/normalizeEspnTeams';
import { upsertSportsTeams } from '../lib/upsertTeams';
import { upsertSportsEvents } from '../lib/upsert';
import { supabaseAdmin } from '../lib/supabaseAdmin';
import type { LeagueConfig } from '../config/leagues';

function dedupeTeams(rows: any[]) {
  const map = new Map<string, any>();
  for (const r of rows) {
    const key = `${r.provider}:${r.sport}:${r.provider_team_id}`;
    if (!map.has(key)) map.set(key, r);
  }
  return Array.from(map.values());
}

export async function ingestLeagueToday(cfg: LeagueConfig, prefetchedEvents?: any[]) {
  const dt = formatYYYYMMDD(new Date());
  // Use prefetched events if provided, otherwise fetch from ESPN
  const events = prefetchedEvents ?? (await fetchEspnScoreboard(cfg.espnPath, dt))?.events ?? [];

  const teamRows: any[] = [];
  const eventRows: any[] = [];

  for (const ev of events) {
    const meta = { sport: cfg.sport, league: cfg.league, provider: 'espn' };

    teamRows.push(...extractTeamsFromEspnEvent(ev, meta));

    const row = normalizeEspnEventToSportsEvent(ev, meta);
    if (row) eventRows.push(row);
  }

  if (teamRows.length) await upsertSportsTeams(dedupeTeams(teamRows));
  if (eventRows.length) await upsertSportsEvents(eventRows);

  // keep links updated
  await supabaseAdmin.rpc('link_event_teams');

  console.log(`[ESPN ${cfg.league}] Today ingest complete: ${eventRows.length} events, ${teamRows.length} teams for ${dt}`);

  return { league: cfg.league, date: dt, teamRows: teamRows.length, eventRows: eventRows.length };
}
