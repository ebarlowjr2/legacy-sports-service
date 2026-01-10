// Backfill existing events with provider team IDs from raw JSON
import { supabaseAdmin } from '../lib/supabaseAdmin';

function extractTeamIdsFromRaw(raw: any) {
  const competitors = raw?.competitions?.[0]?.competitors || [];
  const home = competitors.find((c: any) => c.homeAway === 'home');
  const away = competitors.find((c: any) => c.homeAway === 'away');
  return {
    home_provider_team_id: home?.team?.id ? String(home.team.id) : null,
    away_provider_team_id: away?.team?.id ? String(away.team.id) : null,
  };
}

export async function backfillEventTeamIds(limit = 500): Promise<{ updated: number }> {
  console.log(`[Backfill] Starting backfill of event team IDs (limit: ${limit})...`);

  const { data: events, error } = await supabaseAdmin
    .from('sports_events')
    .select('id, raw')
    .or('home_provider_team_id.is.null,away_provider_team_id.is.null')
    .limit(limit);

  if (error) {
    console.error('[Backfill] Failed to fetch events:', error);
    throw error;
  }

  if (!events?.length) {
    console.log('[Backfill] No events need backfilling');
    return { updated: 0 };
  }

  console.log(`[Backfill] Found ${events.length} events to backfill`);

  const updates = events.map((e: any) => ({
    id: e.id,
    ...extractTeamIdsFromRaw(e.raw),
  }));

  const { error: upsertErr } = await supabaseAdmin
    .from('sports_events')
    .upsert(updates, { onConflict: 'id' });

  if (upsertErr) {
    console.error('[Backfill] Failed to update events:', upsertErr);
    throw upsertErr;
  }

  console.log(`[Backfill] Successfully backfilled ${updates.length} events`);
  return { updated: updates.length };
}

// Run backfill in batches until all events are processed
export async function backfillAllEventTeamIds(batchSize = 500): Promise<{ totalUpdated: number }> {
  let totalUpdated = 0;
  let batchUpdated = 0;

  do {
    const result = await backfillEventTeamIds(batchSize);
    batchUpdated = result.updated;
    totalUpdated += batchUpdated;

    if (batchUpdated > 0) {
      console.log(`[Backfill] Batch complete: ${batchUpdated} events. Total: ${totalUpdated}`);
    }
  } while (batchUpdated > 0);

  console.log(`[Backfill] All batches complete. Total events backfilled: ${totalUpdated}`);
  return { totalUpdated };
}
