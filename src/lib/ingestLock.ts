import { supabaseAdmin } from './supabaseAdmin';

const LOCK_ID = 'global';

// Acquire lock with TTL (e.g., 10 minutes)
export async function acquireLock(owner: string, ttlSeconds = 600) {
  const now = new Date();
  const expires = new Date(now.getTime() + ttlSeconds * 1000);

  // Read current lock row
  const { data, error } = await supabaseAdmin
    .from('sports_ingest_lock')
    .select('*')
    .eq('id', LOCK_ID)
    .single();

  if (error) throw error;

  const locked = data.locked;
  const expiresAt = data.expires_at ? new Date(data.expires_at) : null;

  // If locked but expired, allow takeover
  const isExpired = locked && expiresAt && expiresAt.getTime() < now.getTime();

  if (locked && !isExpired) {
    return { ok: false, reason: 'locked', locked_by: data.locked_by, expires_at: data.expires_at };
  }

  // Update lock row
  const { error: upErr } = await supabaseAdmin
    .from('sports_ingest_lock')
    .update({
      locked: true,
      locked_at: now.toISOString(),
      locked_by: owner,
      expires_at: expires.toISOString(),
    })
    .eq('id', LOCK_ID);

  if (upErr) throw upErr;

  return { ok: true, owner, expires_at: expires.toISOString() };
}

export async function releaseLock(owner: string) {
  // Only release if we are the owner (safety)
  const { data, error } = await supabaseAdmin
    .from('sports_ingest_lock')
    .select('*')
    .eq('id', LOCK_ID)
    .single();

  if (error) throw error;

  if (data.locked_by !== owner) {
    // Don't release someone else's lock
    return { ok: false, reason: 'not_owner', locked_by: data.locked_by };
  }

  const { error: upErr } = await supabaseAdmin
    .from('sports_ingest_lock')
    .update({
      locked: false,
      locked_at: null,
      locked_by: null,
      expires_at: null,
    })
    .eq('id', LOCK_ID);

  if (upErr) throw upErr;

  return { ok: true };
}
