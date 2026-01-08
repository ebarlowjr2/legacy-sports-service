import { config } from '../config';
import { supabaseAdmin } from '../lib/supabaseAdmin';
import { normalizeEspnNbaEvents, SportsEventRow } from '../lib/normalize';

export async function fetchEspnNbaScoreboard(dateYYYYMMDD: string): Promise<any> {
  const url = `${config.espnBase}/sports/basketball/nba/scoreboard?dates=${dateYYYYMMDD}`;
  
  console.log(`[ESPN NBA] Fetching scoreboard for ${dateYYYYMMDD}...`);
  
  const res = await fetch(url);
  
  if (!res.ok) {
    throw new Error(`ESPN fetch failed: ${res.status} ${res.statusText}`);
  }
  
  return await res.json();
}

export async function upsertSportsEvents(rows: SportsEventRow[]): Promise<void> {
  if (rows.length === 0) {
    console.log('[Supabase] No events to upsert');
    return;
  }
  
  console.log(`[Supabase] Upserting ${rows.length} events...`);
  
  const { error } = await supabaseAdmin
    .from('sports_events')
    .upsert(rows, { onConflict: 'provider,provider_event_id' });
  
  if (error) {
    console.error('[Supabase] Upsert error:', error);
    throw error;
  }
  
  console.log(`[Supabase] Successfully upserted ${rows.length} events`);
}

function formatDateYYYYMMDD(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}

export async function ingestNbaScoreboardForDate(date: Date): Promise<number> {
  const dateStr = formatDateYYYYMMDD(date);
  
  try {
    const espnData = await fetchEspnNbaScoreboard(dateStr);
    const normalizedEvents = normalizeEspnNbaEvents(espnData);
    
    if (normalizedEvents.length > 0) {
      await upsertSportsEvents(normalizedEvents);
    }
    
    console.log(`[ESPN NBA] Processed ${normalizedEvents.length} events for ${dateStr}`);
    return normalizedEvents.length;
  } catch (error) {
    console.error(`[ESPN NBA] Error ingesting ${dateStr}:`, error);
    throw error;
  }
}

export async function ingestNbaScoreboardToday(): Promise<number> {
  return ingestNbaScoreboardForDate(new Date());
}

export async function ingestNbaScoreboardRange(daysBack: number = 7, daysForward: number = 7): Promise<number> {
  const today = new Date();
  let totalEvents = 0;
  
  for (let i = -daysBack; i <= daysForward; i++) {
    const date = new Date(today);
    date.setDate(date.getDate() + i);
    
    try {
      const count = await ingestNbaScoreboardForDate(date);
      totalEvents += count;
      
      // Small delay to avoid rate limiting
      await new Promise(resolve => setTimeout(resolve, 500));
    } catch (error) {
      console.error(`[ESPN NBA] Failed to ingest date ${formatDateYYYYMMDD(date)}:`, error);
      // Continue with other dates even if one fails
    }
  }
  
  return totalEvents;
}
