// Extract team metadata from ESPN events

export interface SportsTeamRow {
  sport: string;
  league: string;
  provider: string;
  provider_team_id: string;
  name: string | null;
  display_name: string | null;
  abbreviation: string | null;
  short_name: string | null;
  logo_url: string | null;
  color: string | null;
  alt_color: string | null;
  raw: object;
  last_synced_at: string;
}

export function extractTeamsFromEspnEvent(
  ev: any,
  meta: { sport: string; league: string; provider: string }
): SportsTeamRow[] {
  const competitors = ev?.competitions?.[0]?.competitors || [];
  const teams: SportsTeamRow[] = [];

  for (const c of competitors) {
    const t = c?.team;
    if (!t?.id) continue;

    teams.push({
      sport: meta.sport,
      league: meta.league,
      provider: meta.provider,
      provider_team_id: String(t.id),

      name: t.name || null,
      display_name: t.displayName || null,
      abbreviation: t.abbreviation || null,
      short_name: t.shortDisplayName || null,

      logo_url: t.logos?.[0]?.href || null,
      color: t.color || null,
      alt_color: t.alternateColor || null,

      raw: t,
      last_synced_at: new Date().toISOString(),
    });
  }

  return teams;
}
