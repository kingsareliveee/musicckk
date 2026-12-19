-- ==============================================================================
-- 001_init.sql — Spotify-Style Music Streaming & Recommendation Schema
-- Supports both Email/Password and Anonymous Supabase Auth users with RLS.
-- ==============================================================================

create extension if not exists pgcrypto;

-- 1. USER SEED ARTISTS
create table if not exists public.user_seed_artists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  artist_name text not null,
  artist_image text,
  created_at timestamptz not null default now()
);

create index if not exists user_seed_artists_user_idx
  on public.user_seed_artists (user_id);

create unique index if not exists user_seed_artists_user_artist_unique
  on public.user_seed_artists (user_id, artist_name);

-- 2. USER BEHAVIORAL EVENTS
create table if not exists public.user_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  track_key text not null,
  track_name text,
  artist_name text,
  event_type text not null check (
    event_type in (
      'seed_selected',
      'track_liked',
      'added_to_playlist',
      'play_completed',
      'skip_early',
      'track_hidden'
    )
  ),
  weight integer not null,
  created_at timestamptz not null default now()
);

create index if not exists user_events_user_created_idx
  on public.user_events (user_id, created_at desc);

create index if not exists user_events_user_type_idx
  on public.user_events (user_id, event_type);

-- 3. PLAYLISTS (compatible with both `title` and legacy `name`)
create table if not exists public.playlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text,
  name text,
  description text,
  cover_url text,
  is_public boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.playlists add column if not exists title text;
alter table public.playlists add column if not exists name text;

create index if not exists playlists_user_created_idx
  on public.playlists (user_id, created_at desc);

-- Keep title and name synchronized on insert/update
create or replace function public.sync_playlist_title_name()
returns trigger as $$
begin
  new.title := coalesce(nullif(new.title, ''), new.name, 'Untitled Playlist');
  new.name := coalesce(nullif(new.name, ''), new.title, 'Untitled Playlist');
  return new;
end;
$$ language plpgsql;

drop trigger if exists trg_sync_playlist_title_name on public.playlists;
create trigger trg_sync_playlist_title_name
  before insert or update on public.playlists
  for each row execute function public.sync_playlist_title_name();

-- 4. PLAYLIST TRACKS
create table if not exists public.playlist_tracks (
  id uuid primary key default gen_random_uuid(),
  playlist_id uuid not null references public.playlists(id) on delete cascade,
  track_name text not null,
  artist_name text not null,
  album_art text,
  preview_url text,
  added_at timestamptz not null default now()
);

create index if not exists playlist_tracks_playlist_added_idx
  on public.playlist_tracks (playlist_id, added_at desc);

-- 5. API CACHE (Edge Function 24-hour response cache via service_role)
create table if not exists public.api_cache (
  cache_key text primary key,
  payload jsonb not null,
  expires_at timestamptz not null
);

create index if not exists api_cache_expires_idx
  on public.api_cache (expires_at);

-- ==============================================================================
-- ROW LEVEL SECURITY (RLS)
-- ==============================================================================

alter table public.user_seed_artists enable row level security;
alter table public.user_events enable row level security;
alter table public.playlists enable row level security;
alter table public.playlist_tracks enable row level security;
alter table public.api_cache enable row level security;

-- USER SEED ARTISTS
drop policy if exists "Users can manage own seed artists" on public.user_seed_artists;
create policy "Users can manage own seed artists"
  on public.user_seed_artists
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- USER EVENTS
drop policy if exists "Users can manage own events" on public.user_events;
create policy "Users can manage own events"
  on public.user_events
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- PLAYLISTS
drop policy if exists "Users can view own or public playlists" on public.playlists;
create policy "Users can view own or public playlists"
  on public.playlists
  for select
  using (is_public = true or auth.uid() = user_id);

drop policy if exists "Users can insert own playlists" on public.playlists;
create policy "Users can insert own playlists"
  on public.playlists
  for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own playlists" on public.playlists;
create policy "Users can update own playlists"
  on public.playlists
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own playlists" on public.playlists;
create policy "Users can delete own playlists"
  on public.playlists
  for delete
  using (auth.uid() = user_id);

-- PLAYLIST TRACKS
drop policy if exists "Users can view playlist tracks" on public.playlist_tracks;
create policy "Users can view playlist tracks"
  on public.playlist_tracks
  for select
  using (
    exists (
      select 1 from public.playlists p
      where p.id = playlist_tracks.playlist_id
        and (p.is_public = true or p.user_id = auth.uid())
    )
  );

drop policy if exists "Users can insert into own playlist tracks" on public.playlist_tracks;
create policy "Users can insert into own playlist tracks"
  on public.playlist_tracks
  for insert
  with check (
    exists (
      select 1 from public.playlists p
      where p.id = playlist_tracks.playlist_id
        and p.user_id = auth.uid()
    )
  );

drop policy if exists "Users can update own playlist tracks" on public.playlist_tracks;
create policy "Users can update own playlist tracks"
  on public.playlist_tracks
  for update
  using (
    exists (
      select 1 from public.playlists p
      where p.id = playlist_tracks.playlist_id
        and p.user_id = auth.uid()
    )
  );

drop policy if exists "Users can delete own playlist tracks" on public.playlist_tracks;
create policy "Users can delete own playlist tracks"
  on public.playlist_tracks
  for delete
  using (
    exists (
      select 1 from public.playlists p
      where p.id = playlist_tracks.playlist_id
        and p.user_id = auth.uid()
    )
  );

-- API CACHE: Service role only (Edge Function bypasses RLS with service_role key)
drop policy if exists "Service role manages api_cache" on public.api_cache;
create policy "Service role manages api_cache"
  on public.api_cache
  for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');
