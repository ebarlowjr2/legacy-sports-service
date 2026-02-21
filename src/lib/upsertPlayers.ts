import { supabaseAdmin } from './supabaseAdmin';

export interface SportsPlayerRow {
  provider: string;
  sport: string;
  provider_player_id: string;
  team_id: string | null;
  full_name: string;
  short_name: string | null;
  position: string | null;
  jersey: string | null;
  headshot_url: string | null;
  status: string | null;
  last_seen_at: string;
  updated_at: string;
}

export async function upsertSportsPlayers(rows: SportsPlayerRow[]): Promise<number> {
  if (rows.length === 0) return 0;

  const chunkSize = 250;
  let totalWritten = 0;

  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);

    const { data, error } = await supabaseAdmin
      .from('sports_players')
      .upsert(chunk, { onConflict: 'provider,sport,provider_player_id' })
      .select('id');

    if (error) {
      console.error('[Supabase] Upsert players chunk failed:', error);
      throw error;
    }

    totalWritten += data?.length ?? 0;
  }

  return totalWritten;
}

export interface RosterSnapshotRow {
  provider: string;
  sport: string;
  team_id: string;
  season_year: number | null;
  as_of_date: string;
}

export async function upsertRosterSnapshot(row: RosterSnapshotRow): Promise<string | null> {
  const { data, error } = await supabaseAdmin
    .from('sports_team_roster_snapshots')
    .upsert(row, { onConflict: 'provider,sport,team_id,as_of_date' })
    .select('id')
    .single();

  if (error) {
    console.error('[Supabase] Upsert roster snapshot failed:', error);
    return null;
  }

  return data?.id ?? null;
}

export async function upsertRosterMembers(
  snapshotId: string,
  playerIds: string[]
): Promise<number> {
  if (playerIds.length === 0) return 0;

  const rows = playerIds.map((pid, idx) => ({
    snapshot_id: snapshotId,
    player_id: pid,
    depth_order: idx + 1,
  }));

  const chunkSize = 250;
  let totalWritten = 0;

  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);

    const { data, error } = await supabaseAdmin
      .from('sports_roster_members')
      .upsert(chunk, { onConflict: 'snapshot_id,player_id' })
      .select('snapshot_id');

    if (error) {
      console.error('[Supabase] Upsert roster members chunk failed:', error);
      throw error;
    }

    totalWritten += data?.length ?? 0;
  }

  return totalWritten;
}
