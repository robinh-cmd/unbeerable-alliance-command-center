-- Desert Storm: what the game says about sign-ups, chosen times and teams, one row per event (Friday).
-- Written by the game sync (net_sync.py). R4s can read it, members can't. Run once in Supabase, safe to run again.
create table if not exists public.desert_storm_game (
  event_date date primary key,
  players    jsonb not null check (jsonb_typeof(players) = 'array'),   -- id, name, thp, apply, times [1 = Team A, 2 = Team B], team a/b, role starter/sub
  seen_at    timestamptz not null default now()
);
alter table public.desert_storm_game enable row level security;
revoke all on public.desert_storm_game from public, anon, authenticated;
grant select on public.desert_storm_game to authenticated;
drop policy if exists editors_read on public.desert_storm_game;
create policy editors_read on public.desert_storm_game for select to authenticated using (public.is_editor());
