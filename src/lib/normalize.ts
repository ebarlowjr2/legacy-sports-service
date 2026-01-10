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
  venue: string | null;
  display_name: string | null;
  raw: object;
  last_synced_at: string;
}

function mapEspnStatus(espnStatus: string): 'scheduled' | 'live' | 'final' {
  const statusLower = espnStatus.toLowerCase();
  
  if (statusLower === 'final' || statusLower.includes('final')) {
    return 'final';
  }
  if (statusLower === 'in progress' || statusLower === 'halftime' || statusLower.includes('quarter') || statusLower.includes('half')) {
    return 'live';
  }
  return 'scheduled';
}

export function normalizeEspnNbaEvent(event: any): SportsEventRow {
  const competitions = event.competitions?.[0];
  const competitors = competitions?.competitors || [];
  
  const homeTeam = competitors.find((c: any) => c.homeAway === 'home');
  const awayTeam = competitors.find((c: any) => c.homeAway === 'away');
  
  const venue = competitions?.venue;
  const status = competitions?.status?.type?.name || event.status?.type?.name || 'scheduled';
  
  const homeName = homeTeam?.team?.displayName || homeTeam?.team?.name || null;
  const awayName = awayTeam?.team?.displayName || awayTeam?.team?.name || null;
  
  return {
    sport: 'NBA',
    league: 'NBA',
    provider: 'espn',
    provider_event_id: String(event.id),
    start_time: event.date || null,
    status: mapEspnStatus(status),
    home_team: homeName,
    away_team: awayName,
    home_score: homeTeam?.score ? parseInt(homeTeam.score, 10) : null,
    away_score: awayTeam?.score ? parseInt(awayTeam.score, 10) : null,
    home_team_abbr: homeTeam?.team?.abbreviation || null,
    away_team_abbr: awayTeam?.team?.abbreviation || null,
    venue: venue?.fullName || venue?.name || null,
    display_name: `${awayTeam?.team?.abbreviation || 'TBD'} @ ${homeTeam?.team?.abbreviation || 'TBD'}`,
    raw: event,
    last_synced_at: new Date().toISOString(),
  };
}

export function normalizeEspnNbaEvents(espnResponse: any): SportsEventRow[] {
  const events = espnResponse?.events || [];
  return events.map(normalizeEspnNbaEvent);
}
