-- Player pictures on the website (table made by lw_sync/pictures.py).
-- 30 Dec 2026, Robin: visitors without a login may see them too. A picture with hidden = true
-- can only be read by editors. Nobody can change pictures through the website. Safe to run again.
begin;
create table if not exists public.member_pictures (
  member_id   uuid primary key,
  jpeg_base64 text not null,
  size_px     int not null,
  source      text not null,
  hidden      boolean not null default false,
  updated_at  timestamptz not null default now()
);
alter table public.member_pictures enable row level security;
revoke all on public.member_pictures from public, anon, authenticated;
grant select on public.member_pictures to authenticated;
drop policy if exists editors_read on public.member_pictures;
drop policy if exists visitors_read on public.member_pictures;
create policy visitors_read on public.member_pictures for select to authenticated using (not hidden or public.is_editor());
commit;
