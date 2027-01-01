-- Contest: new players who are not in this round. An R4 picks "New player, not in this round" on the Competition page.
-- Run once in Supabase: SQL Editor > New query > paste everything > Run. Safe to run again.
-- Only hides the name from the R4s' "could not match" list. Nobody's points or in/out status change.
begin;
create table if not exists public.contest_ignored (
  round_id   bigint not null references public.contest_rounds on delete cascade,
  name_norm  text   not null check (name_norm <> ''),
  raw_name   text   not null check (char_length(raw_name) <= 80),
  created_at timestamptz not null default now(),
  primary key (round_id, name_norm)
);
alter table public.contest_ignored enable row level security;
revoke all on public.contest_ignored from public, anon, authenticated;
grant select, insert, update, delete on public.contest_ignored to authenticated;
drop policy if exists editors_all on public.contest_ignored;
create policy editors_all on public.contest_ignored for all to authenticated using (public.is_editor()) with check (public.is_editor());
commit;
