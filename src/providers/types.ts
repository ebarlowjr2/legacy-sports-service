export interface RosterPlayer {
  provider_player_id: string;
  full_name: string;
  short_name: string | null;
  position: string | null;
  position_abbreviation: string | null;
  jersey: string | null;
  headshot_url: string | null;
  status: string | null;
}

export interface RosterResult {
  provider_team_id: string;
  sport: string;
  players: RosterPlayer[];
}

export interface RosterProvider {
  listTeams(sport: string): Promise<{ provider_team_id: string; display_name: string }[]>;
  getTeamRoster(sport: string, providerTeamId: string): Promise<RosterResult>;
}
