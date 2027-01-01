-- Transfer Planning: one shared list for all R4s (was saved only in each R4's own browser).
-- Run it BEFORE the R4 pages draft goes live.
-- Run once in Supabase: SQL Editor > New query > paste everything > Run. Safe to run again.
-- Only editors can read or change it, because it holds names and comments about applicants.
-- NOT part of the daily backups (create_alliance_data_backup) yet.
begin;
create table if not exists public.transfer_planning (
  slot       text primary key check (slot = 'current'),
  plan       jsonb not null default '{}' check (jsonb_typeof(plan) = 'object'),
  updated_at timestamptz not null default now()
);
alter table public.transfer_planning enable row level security;
revoke all on public.transfer_planning from public, anon, authenticated;
grant select, update on public.transfer_planning to authenticated;
drop policy if exists editors_read on public.transfer_planning;
drop policy if exists editors_update on public.transfer_planning;
create policy editors_read   on public.transfer_planning for select to authenticated using (public.is_editor());
create policy editors_update on public.transfer_planning for update to authenticated using (public.is_editor()) with check (public.is_editor());
insert into public.transfer_planning (slot) values ('current') on conflict do nothing;
commit;
