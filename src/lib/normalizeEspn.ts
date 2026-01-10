// Generic ESPN scoreboard fetch and normalization helpers
import { config } from '../config';

export interface SportsEventRow {
  sport: string;
  league: string;
  provider: string;
  provider_event_id: string;
  start_time: string | null;
  status: 'scheduled' | 'live' | 'final';
  home_team: string | null;
  away_team: string | null;
  home_score: number | null;
  away_score: number | null;
  home_team_abbr: string | null;
  away_team_abbr: string | null;
  home_provider_team_id: string | null;
  away_provider_team_id: string | null;
  venue: string | null;
  display_name: string | null;
  raw: object;
  last_synced_at: string;
}

// Generic ESPN scoreboard fetch helper
export async function fetchEspnScoreboard(path: string, dateYYYYMMDD: string): Promise<any> {
  const base = config.espnBase;
  const url = `${base}/sports/${path}/scoreboard?dates=${dateYYYYMMDD}`;

  console.log(`[ESPN] Fetching ${path} scoreboard for ${dateYYYYMMDD}...`);

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`ESPN fetch failed ${res.status} ${res.statusText}`);
  }
  return await res.json();
}

// Map ESPN status to our normalized status
// ESPN uses: state = "pre" | "in" | "post" and completed = true/false
function mapEspnStatus(ev: any): 'scheduled' | 'live' | 'final' {
  const state = ev?.status?.type?.state; // "pre" | "in" | "post"
  const completed = ev?.status?.type?.completed;

  if (completed || state === 'post') return 'final';
  if (state === 'in') return 'live';
  return 'scheduled';
}

// Normalize ESPN event to sports_events row
export function normalizeEspnEventToSportsEvent(
  ev: any,
  meta: { sport: string; league: string; provider: string }
): SportsEventRow | null {
  const eventId = ev?.id;
  if (!eventId) return null;

  const competitors = ev?.competitions?.[0]?.competitors || [];
  const home = competitors.find((c: any) => c.homeAway === 'home');
  const away = competitors.find((c: any) => c.homeAway === 'away');

  const homeTeam = home?.team?.displayName || null;
  const awayTeam = away?.team?.displayName || null;

  const homeAbbr = home?.team?.abbreviation || null;
  const awayAbbr = away?.team?.abbreviation || null;

  const homeProviderTeamId = home?.team?.id ? String(home.team.id) : null;
  const awayProviderTeamId = away?.team?.id ? String(away.team.id) : null;

  const homeScore = home?.score != null ? Number(home.score) : null;
  const awayScore = away?.score != null ? Number(away.score) : null;

  const startTime = ev?.date || null; // ISO string from ESPN
  const status = mapEspnStatus(ev);

  const venue = ev?.competitions?.[0]?.venue?.fullName || null;
  const displayName = ev?.name || (homeTeam && awayTeam ? `${awayTeam} @ ${homeTeam}` : null);

  return {
    sport: meta.sport,
    league: meta.league,
    provider: meta.provider,
    provider_event_id: String(eventId),

    start_time: startTime,
    status,

    home_team: homeTeam,
    away_team: awayTeam,
    home_score: homeScore,
    away_score: awayScore,

    home_team_abbr: homeAbbr,
    away_team_abbr: awayAbbr,

    home_provider_team_id: homeProviderTeamId,
    away_provider_team_id: awayProviderTeamId,

    venue,
    display_name: displayName,

    raw: ev, // keep raw payload
    last_synced_at: new Date().toISOString(),
  };
}
