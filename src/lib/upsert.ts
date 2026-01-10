// Batch-safe upsert helper for sports_events
import { supabaseAdmin } from './supabaseAdmin';
import { SportsEventRow } from './normalizeEspn';

export async function upsertSportsEvents(rows: SportsEventRow[]): Promise<void> {
  if (rows.length === 0) {
    console.log('[Supabase] No events to upsert');
    return;
  }

  console.log(`[Supabase] Upserting ${rows.length} events...`);

  // ESPN can return duplicates across dates (rare), so upsert is required.
  // Process in chunks to avoid hitting Supabase limits
  const chunkSize = 250;
  
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);

    const { error } = await supabaseAdmin
      .from('sports_events')
      .upsert(chunk, { onConflict: 'provider,provider_event_id' });

    if (error) {
      console.error('[Supabase] Upsert chunk failed:', error);
      throw error;
    }
  }

  console.log(`[Supabase] Successfully upserted ${rows.length} events`);
}
