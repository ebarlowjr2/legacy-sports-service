-- Sports Events Table Setup for Legacy Battle
-- Run this in your Supabase SQL Editor

-- Create the sports_events table
create table if not exists public.sports_events (
  id uuid primary key default gen_random_uuid(),

  sport text not null,          -- "NBA", "NFL", etc
  league text not null,         -- "NBA"
  provider text not null,       -- "espn", "thesportsdb"
  provider_event_id text not null,

  start_time timestamptz,
  status text not null default 'scheduled',  -- scheduled | live | final

  home_team text,
  away_team text,
  home_score integer,
  away_score integer,

  home_team_abbr text,
  away_team_abbr text,

  venue text,
  display_name text,            -- e.g. "LAL vs BOS"

  raw jsonb,                    -- store provider payload for debugging
  last_synced_at timestamptz not null default now(),

  unique(provider, provider_event_id)
);

-- Create indexes for efficient queries
create index if not exists idx_sports_events_sport_time
on public.sports_events (sport, start_time desc);

create index if not exists idx_sports_events_status_time
on public.sports_events (status, start_time desc);

-- Enable Row Level Security
alter table public.sports_events enable row level security;

-- Drop existing policy if it exists (for re-running)
drop policy if exists "read sports events" on public.sports_events;

-- Create read-only policy for authenticated users
create policy "read sports events"
on public.sports_events
for select
using (auth.role() = 'authenticated');

-- Note: Writes are done by the microservice using the service role key,
-- so no insert/update policies are needed for clients.
