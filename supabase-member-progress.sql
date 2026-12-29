-- Member progress: THP and kills per member over time
-- Run once in Supabase: SQL Editor > New query > paste everything > Run.  Safe to run again.
--
--   * member_progress_history gets one point per member and day, saved automatically
--     whenever THP or kills change (game sync or an edit on the website).
--   * The website can only read it. Nobody can write to it from the website.

begin;

create table if not exists public.member_progress_history (
  member_id   uuid not null,
  day         date not null,
  thp         bigint,          -- only filled when a THP value was measured that day
  kills       bigint,          -- same for kills
  updated_at  timestamptz not null default now(),
  primary key (member_id, day)
);
alter table public.member_progress_history enable row level security;
drop policy if exists site_read on public.member_progress_history;
create policy site_read on public.member_progress_history for select to authenticated using (true);
revoke all on public.member_progress_history from anon, authenticated;
grant select on public.member_progress_history to authenticated;

-- save a point when THP or kills change
create or replace function public.log_member_progress()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_thp   bigint;
  v_kills bigint;
begin
  v_thp   := nullif(public.roster_power_value(new.power), 0)::bigint;
  v_kills := new.kills;
  if tg_op = 'UPDATE' then
    if v_thp is not distinct from nullif(public.roster_power_value(old.power), 0)::bigint then v_thp := null; end if;
    if v_kills is not distinct from old.kills then v_kills := null; end if;
  end if;
  if v_thp is not null or v_kills is not null then
    insert into public.member_progress_history as h (member_id, day, thp, kills)
    values (new.id, (now() at time zone 'Europe/Stockholm')::date, v_thp, v_kills)
    on conflict (member_id, day) do update
      set thp = coalesce(excluded.thp, h.thp), kills = coalesce(excluded.kills, h.kills), updated_at = now();
  end if;
  return null;
end $$;
revoke all on function public.log_member_progress() from public, anon, authenticated;

drop trigger if exists member_progress_log on public.alliance_members;
create trigger member_progress_log
  after insert or update of power, kills on public.alliance_members
  for each row execute function public.log_member_progress();

-- gain per active member in a period (null = all time), for the dashboard list
create or replace function public.member_progress(p_days integer default null)
returns table (member_id uuid, name text, metric text, start_day date, start_value bigint,
               end_day date, end_value bigint)
language sql stable security invoker
set search_path = ''
as $$
  with v as (
    select h.member_id, m.name, x.metric, h.day, x.value
    from public.member_progress_history h
    join public.alliance_members m on m.id = h.member_id and m.active
    cross join lateral (values ('thp', h.thp), ('kills', h.kills)) as x(metric, value)
    where x.value > 0
  ), last_point as (
    select distinct on (v.member_id, v.metric) v.* from v order by v.member_id, v.metric, v.day desc
  ), first_point as (
    -- the last value before the period started, or the first one ever if the member is newer
    select distinct on (v.member_id, v.metric) v.* from v
    order by v.member_id, v.metric,
             (p_days is not null and v.day <= (now() at time zone 'Europe/Stockholm')::date - p_days) desc,
             case when p_days is not null and v.day <= (now() at time zone 'Europe/Stockholm')::date - p_days then v.day end desc,
             v.day asc
  )
  select l.member_id, l.name, l.metric, f.day, f.value, l.day, l.value
  from last_point l join first_point f using (member_id, metric)
  where f.day < l.day
$$;
revoke all on function public.member_progress(integer) from public, anon;
grant execute on function public.member_progress(integer) to authenticated;

-- starting history from the backups: only the first time, while the table is empty
do $$
begin
  if not exists (select 1 from public.member_progress_history) then
    insert into public.member_progress_history (member_id, day, thp, kills)
    select m.id, date '2026-11-08', nullif(public.roster_power_value(b->>'power'), 0)::bigint, nullif(b->>'kills', '')::bigint
    from public.alliance_data_backups k, jsonb_array_elements(k.snapshot->'alliance_members') b
    join public.alliance_members m on m.id = (b->>'id')::uuid or (b->>'name' = 'Lulubutt' and m.name = 'LuluNala')
    where k.id = 42
    on conflict do nothing;

    insert into public.member_progress_history (member_id, day, kills)      -- kills sync of 26 November
    select m.id, date '2026-11-26', nullif(b->>'kills', '')::bigint
    from public.alliance_data_backups k, jsonb_array_elements(k.snapshot->'alliance_members') b
    join public.alliance_members m on m.id = (b->>'id')::uuid or (b->>'name' = 'Lulubutt' and m.name = 'LuluNala')
    where k.id = 65 and m.active and nullif(b->>'kills', '') is not null
    on conflict do nothing;

    insert into public.member_progress_history (member_id, day, thp, kills)  -- full sync of 29 December
    select id, date '2026-12-29', nullif(public.roster_power_value(power), 0)::bigint, kills
    from public.alliance_members where active
    on conflict do nothing;
  end if;
end $$;

commit;
