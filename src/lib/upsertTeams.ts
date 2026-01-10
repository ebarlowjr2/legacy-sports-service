// Batch-safe upsert helper for sports_teams
import { supabaseAdmin } from './supabaseAdmin';
import { SportsTeamRow } from './normalizeEspnTeams';

export async function upsertSportsTeams(rows: SportsTeamRow[]): Promise<void> {
  if (rows.length === 0) {
    console.log('[Supabase] No teams to upsert');
    return;
  }

  console.log(`[Supabase] Upserting ${rows.length} teams...`);

  // Process in chunks to avoid hitting Supabase limits
  const chunkSize = 250;

  let totalWritten = 0;

  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);

    // Log sample of what we're trying to insert
    if (i === 0 && chunk.length > 0) {
      const sample = chunk[0];
      console.log(`[Supabase] Teams upsert sample: sport=${sample.sport}, league=${sample.league}, provider=${sample.provider}, provider_team_id=${sample.provider_team_id}, display_name=${sample.display_name}`);
    }

    const { data, error } = await supabaseAdmin
      .from('sports_teams')
      .upsert(chunk, { onConflict: 'provider,sport,provider_team_id' })
      .select('sport, league, provider, provider_team_id, display_name');

    if (error) {
      console.error('[Supabase] Upsert teams failed:', error);
      throw error;
    }

    const written = data?.length ?? 0;
    totalWritten += written;
    console.log(`[Supabase] Teams chunk result: attempted=${chunk.length}, written=${written}`);
  }

  console.log(`[Supabase] Teams upsert complete: attempted=${rows.length}, totalWritten=${totalWritten}`);
}
