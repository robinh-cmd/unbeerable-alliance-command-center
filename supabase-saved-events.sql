-- Today's Schedule: R4s rename, change and remove the saved events ("Other event") under "Add an event".
-- Run once in Supabase: SQL Editor > New query > paste everything > Run. Safe to run again.
-- The saved events themselves come from public.schedule_days. This table only holds the R4s' changes to them.
-- Days that are already in the calendar never change. Nothing is posted by this script.
-- NOT part of the daily backups (create_alliance_data_backup) yet.
begin;
create table if not exists public.schedule_saved_events (
  name_key   text primary key check (btrim(name_key) <> '' and char_length(name_key) <= 120),
  title      text not null check (btrim(title) <> '' and char_length(title) <= 60),
  time       text check (time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  remind     boolean,
  hidden     boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.schedule_saved_events enable row level security;
revoke all on public.schedule_saved_events from public, anon, authenticated;
grant select, insert, update on public.schedule_saved_events to authenticated;
drop policy if exists editors_read on public.schedule_saved_events;
drop policy if exists editors_insert on public.schedule_saved_events;
drop policy if exists editors_update on public.schedule_saved_events;
create policy editors_read   on public.schedule_saved_events for select to authenticated using (public.is_editor());
create policy editors_insert on public.schedule_saved_events for insert to authenticated with check (public.is_editor());
create policy editors_update on public.schedule_saved_events for update to authenticated using (public.is_editor()) with check (public.is_editor());
commit;
