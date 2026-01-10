// ESPN NBA ingestion - now uses generic league ingestor
import { ingestLeagueRange } from './espnLeagueRange';
import { LEAGUES } from '../config/leagues';

// Ingest NBA games for a date range (last N days + next N days)
export async function ingestNbaRange(back: number = 7, ahead: number = 7) {
  const nba = LEAGUES.find(l => l.league === 'NBA')!;
  return ingestLeagueRange(nba, back, ahead);
}

// Ingest NBA games for today only (for frequent updates)
export async function ingestNbaToday() {
  return ingestNbaRange(0, 0);
}

// Legacy exports for backward compatibility
export const ingestNbaScoreboardToday = async (): Promise<number> => {
  const result = await ingestNbaToday();
  return result.eventRows;
};

export const ingestNbaScoreboardRange = async (daysBack: number = 7, daysForward: number = 7): Promise<number> => {
  const result = await ingestNbaRange(daysBack, daysForward);
  return result.eventRows;
};
