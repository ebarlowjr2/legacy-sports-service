// League configurations for ESPN scoreboard ingestion

export type LeagueConfig = {
  sport: string;      // canonical value in sports_events (NBA/NFL/MLB/NHL)
  league: string;     // display/label value
  espnPath: string;   // ESPN path segment after /sports/
};

export const LEAGUES: LeagueConfig[] = [
  { sport: 'NBA', league: 'NBA', espnPath: 'basketball/nba' },
  { sport: 'NFL', league: 'NFL', espnPath: 'football/nfl' },
  { sport: 'MLB', league: 'MLB', espnPath: 'baseball/mlb' },
  { sport: 'NHL', league: 'NHL', espnPath: 'hockey/nhl' },
];
