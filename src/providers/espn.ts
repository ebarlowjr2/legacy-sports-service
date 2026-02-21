import { config } from '../config';
import { RosterProvider, RosterResult, RosterPlayer } from './types';

const SPORT_PATH: Record<string, string> = {
  NBA: 'basketball/nba',
  NFL: 'football/nfl',
  MLB: 'baseball/mlb',
  NHL: 'hockey/nhl',
};

function extractPlayersFromResponse(json: any, sport: string): RosterPlayer[] {
  const athletes = json?.athletes;
  if (!Array.isArray(athletes)) return [];

  const players: RosterPlayer[] = [];

  for (const entry of athletes) {
    if (Array.isArray(entry?.items)) {
      for (const a of entry.items) {
        const p = mapAthlete(a);
        if (p) players.push(p);
      }
    } else if (entry?.id) {
      const p = mapAthlete(entry);
      if (p) players.push(p);
    }
  }

  return players;
}

function mapAthlete(a: any): RosterPlayer | null {
  if (!a?.id) return null;

  return {
    provider_player_id: String(a.id),
    full_name: a.fullName || a.displayName || `${a.firstName ?? ''} ${a.lastName ?? ''}`.trim(),
    short_name: a.shortName || null,
    position: a.position?.displayName || a.position?.name || null,
    position_abbreviation: a.position?.abbreviation || null,
    jersey: a.jersey != null ? String(a.jersey) : null,
    headshot_url: a.headshot?.href || null,
    status: a.status?.type || a.status?.name || null,
  };
}

export const espnRosterProvider: RosterProvider = {
  async listTeams(sport: string) {
    const path = SPORT_PATH[sport.toUpperCase()];
    if (!path) throw new Error(`Unsupported sport for ESPN roster: ${sport}`);

    const url = `${config.espnBase}/sports/${path}/teams`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`ESPN teams fetch failed ${res.status}`);

    const json: any = await res.json();
    const teams: { provider_team_id: string; display_name: string }[] = [];

    const sportEntries = json?.sports?.[0]?.leagues?.[0]?.teams || [];
    for (const entry of sportEntries) {
      const t = entry?.team;
      if (t?.id) {
        teams.push({
          provider_team_id: String(t.id),
          display_name: t.displayName || t.name || '',
        });
      }
    }

    return teams;
  },

  async getTeamRoster(sport: string, providerTeamId: string) {
    const path = SPORT_PATH[sport.toUpperCase()];
    if (!path) throw new Error(`Unsupported sport for ESPN roster: ${sport}`);

    const url = `${config.espnBase}/sports/${path}/teams/${providerTeamId}/roster`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`ESPN roster fetch failed ${res.status} for team ${providerTeamId}`);

    const json: any = await res.json();
    const players = extractPlayersFromResponse(json, sport);

    return {
      provider_team_id: providerTeamId,
      sport: sport.toUpperCase(),
      players,
    } satisfies RosterResult;
  },
};
