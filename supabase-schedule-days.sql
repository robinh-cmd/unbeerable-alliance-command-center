-- Today's Schedule: R4s add, change and remove events per day; Discord follows
-- (If you run this again, run supabase-daily-choices.sql and supabase-event-reminders.sql afterwards.)
-- Run once in Supabase: SQL Editor > New query > paste everything > Run.  Safe to run again.
--
-- One row = a day an R4 has edited, with its complete list of events. No row = the automatic rules
-- (app.js automaticEvents and the "automatic" half of discord_notify.events_for; keep them equal).
-- Nothing is posted by this script. If an automatic day would change, everything is cancelled.

begin;

create table if not exists public.schedule_days (
  day        date primary key,
  events     jsonb not null check (jsonb_typeof(events) = 'array'),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.schedule_days enable row level security;
revoke all on public.schedule_days from public, anon, authenticated;
grant select (day, events, updated_at) on public.schedule_days to authenticated;
drop policy if exists site_read on public.schedule_days;
create policy site_read on public.schedule_days for select to authenticated using (true);

create temp table sched_before on commit drop as
  select x::date as d, e.* from generate_series(current_date - 60, current_date + 200, interval '1 day') x,
         lateral discord_notify.events_for(x::date) e
   where not exists (select 1 from public.schedule_days s where s.day = x::date);

-- p_events null = back to automatic. p_seen = the version the editor was looking at (null = automatic).
create or replace function public.save_schedule_day(p_day date, p_events jsonb, p_seen timestamptz)
returns timestamptz
language plpgsql security definer
set search_path = ''
as $$
declare v_now timestamptz; v_new timestamptz := clock_timestamp(); e jsonb; res jsonb := '[]'; ttl text; used text[] := '{}';
begin
  if not public.is_editor() then raise exception 'Log in as an editor to make changes.'; end if;
  if p_day is null then raise exception 'Choose a day.'; end if;
  if p_events is not null then
    if jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 12 then raise exception 'A day can have at most 12 events.'; end if;
    for e in select * from jsonb_array_elements(p_events) loop
      if coalesce(e->>'kind', '') not in ('zombie', 'exercise', 'canyon', 'desert_a', 'desert_b', 'glacieradon', 'season_war', 'svs_war', 'capitol', 'capture', 'custom') then raise exception 'Unknown event.'; end if;
      if coalesce(e->>'time', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Every event needs a time.'; end if;
      if e->>'kind' = 'custom' then
        ttl := btrim(regexp_replace(coalesce(e->>'title', ''), '\s+', ' ', 'g'));
        if ttl = '' or char_length(ttl) > 60 then raise exception 'An event name must be 1 to 60 characters.'; end if;
        res := res || jsonb_build_object('kind', 'custom', 'title', ttl, 'time', e->>'time', 'remind', coalesce(e->'remind' = 'true'::jsonb, false));
      else
        if e->>'kind' = any(used) and e->>'kind' in ('zombie', 'exercise', 'canyon', 'desert_a', 'desert_b') then raise exception 'The same event is on this day twice.'; end if;
        used := used || (e->>'kind');
        res := res || (jsonb_build_object('kind', e->>'kind', 'time', e->>'time')
                       || case when e ? 'remind' then jsonb_build_object('remind', e->'remind' = 'true'::jsonb) else '{}'::jsonb end);
      end if;
    end loop;
  end if;
  lock table public.schedule_days in share row exclusive mode;
  select updated_at into v_now from public.schedule_days where day = p_day;
  if v_now is distinct from p_seen then raise exception 'Someone else changed this day in the meantime.'; end if;
  if p_events is null then
    delete from public.schedule_days where day = p_day;
    return null;
  end if;
  insert into public.schedule_days as t (day, events, updated_at, updated_by) values (p_day, res, v_new, auth.uid())
    on conflict (day) do update set events = excluded.events, updated_at = excluded.updated_at, updated_by = excluded.updated_by;
  return v_new;
end $$;
revoke all on function public.save_schedule_day(date, jsonb, timestamptz) from public, anon;
grant execute on function public.save_schedule_day(date, jsonb, timestamptz) to authenticated;

-- ---------------------------------------------------------------- backups include the edited days
create or replace function public.create_alliance_data_backup(p_type text default 'daily')
returns bigint
language plpgsql security definer
set search_path to 'public'
as $$
declare v_id bigint; v_roster_count integer;
begin
  select count(*) into v_roster_count from public.alliance_members;
  insert into public.alliance_data_backups(backup_type, roster_count, snapshot)
  values (
    coalesce(nullif(btrim(p_type), ''), 'daily'),
    v_roster_count,
    jsonb_build_object(
      'version', 2,
      'created_at', now(),
      'alliance_members',          coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at) from public.alliance_members t), '[]'::jsonb),
      'train_rotation_state',      coalesce((select jsonb_agg(to_jsonb(t)) from public.train_rotation_state t), '[]'::jsonb),
      'train_rotation_history',    coalesce((select jsonb_agg(to_jsonb(t)) from public.train_rotation_history t), '[]'::jsonb),
      'versus_active_tournament',  coalesce((select jsonb_agg(to_jsonb(t)) from public.versus_active_tournament t), '[]'::jsonb),
      'versus_tournament_history', coalesce((select jsonb_agg(to_jsonb(t)) from public.versus_tournament_history t), '[]'::jsonb),
      'train_list',                coalesce((select jsonb_agg(to_jsonb(t) order by t.role, t.position) from public.train_list t), '[]'::jsonb),
      'member_progress_history',   coalesce((select jsonb_agg(to_jsonb(t) order by t.day, t.member_id) from public.member_progress_history t), '[]'::jsonb),
      'message_templates',         coalesce((select jsonb_agg(to_jsonb(t) order by t.key) from public.message_templates t), '[]'::jsonb),
      'schedule_days',             coalesce((select jsonb_agg(to_jsonb(t) order by t.day) from public.schedule_days t), '[]'::jsonb)
    )
  ) returning id into v_id;
  return v_id;
end $$;

create or replace function public.restore_alliance_data_backup(p_backup_id bigint)
returns void
language plpgsql security definer
set search_path to 'public'
as $$
declare s jsonb;
begin
  select snapshot into s from public.alliance_data_backups where id = p_backup_id;
  if s is null then raise exception 'Backup % not found', p_backup_id; end if;
  -- small backups made before a merge hold only a few members: never restore those over everything
  if not s ? 'train_rotation_history' then raise exception 'Backup % holds only part of the data and cannot be restored this way.', p_backup_id; end if;
  perform public.create_alliance_data_backup('pre_restore');
  perform set_config('app.skip_progress', '1', true);

  delete from public.alliance_members;
  insert into public.alliance_members
    (id, name, created_at, power, t1, type, kills, active, game_name, game_rank, game_power, hq_level, last_online, last_seen_at, inactive_since)
  select coalesce(r.id, gen_random_uuid()), r.name, coalesce(r.created_at, now()), r.power, r.t1, r.type, r.kills,
         coalesce((x->>'active')::boolean, true), r.game_name, r.game_rank, r.game_power, r.hq_level, r.last_online, r.last_seen_at, r.inactive_since
  from jsonb_array_elements(s->'alliance_members') x,
       lateral jsonb_populate_record(null::public.alliance_members, x - 'active') r;

  delete from public.train_rotation_state;
  insert into public.train_rotation_state select * from jsonb_populate_recordset(null::public.train_rotation_state, s->'train_rotation_state');
  delete from public.train_rotation_history;
  insert into public.train_rotation_history select * from jsonb_populate_recordset(null::public.train_rotation_history, s->'train_rotation_history');
  delete from public.versus_active_tournament;
  insert into public.versus_active_tournament select * from jsonb_populate_recordset(null::public.versus_active_tournament, s->'versus_active_tournament');
  delete from public.versus_tournament_history;
  insert into public.versus_tournament_history select * from jsonb_populate_recordset(null::public.versus_tournament_history, s->'versus_tournament_history');

  -- backups made before 30 December 2026 don't have these two: then today's version is kept
  if s ? 'train_list' then
    delete from public.train_list;
    insert into public.train_list select * from jsonb_populate_recordset(null::public.train_list, s->'train_list');
  end if;
  if s ? 'member_progress_history' then
    delete from public.member_progress_history;
    insert into public.member_progress_history select * from jsonb_populate_recordset(null::public.member_progress_history, s->'member_progress_history');
  end if;
  if s ? 'message_templates' then
    delete from public.message_templates;
    insert into public.message_templates select * from jsonb_populate_recordset(null::public.message_templates, s->'message_templates');
  end if;
  if s ? 'schedule_days' then
    delete from public.schedule_days;
    insert into public.schedule_days select * from jsonb_populate_recordset(null::public.schedule_days, s->'schedule_days');
  end if;
  -- old backups only know the number in the queue, not the person
  update public.train_rotation_state st set next_member_id = (
    select t.member_id from public.train_list t join public.alliance_members m on m.id = t.member_id and m.active
    where t.role = st.role and not t.paused order by t.position offset st.next_index limit 1)
  where st.next_member_id is null;
  perform set_config('app.skip_progress', '', true);
end $$;
revoke all on function public.create_alliance_data_backup(text) from public, anon, authenticated;
revoke all on function public.restore_alliance_data_backup(bigint) from public, anon, authenticated;


-- ---------------------------------------------------------------- Discord
-- '20:30' -> '20h30 CET / 17h30 ST' (app.js eventTimes)
create or replace function discord_notify.event_times(t text) returns text
language sql immutable as $$
  select h || 'h' || m || ' CET / ' || (h + 21) % 24 || 'h' || m || ' ST'
    from (select split_part(t, ':', 1)::int as h, case when split_part(t, ':', 2) = '00' then '' else split_part(t, ':', 2) end as m) x
$$;

-- An edited day: its saved list. Reminders in discord_notify.tick():
--   no "remind" = an event that is automatic on that day: reminded or muted as usual
--   remind true = always reminded (kind gets another name, so the mute list does not apply)
--   remind false = never (no start time)
create or replace function discord_notify.events_for(d date)
returns table (pos int, kind text, label text, email_line text, starts_at timestamptz)
language plpgsql stable as $$
declare
  sn int := d - date '2026-09-28' - case when d >= date '2026-12-16' then 1 else 0 end;
  dow int := extract(dow from d)::int;                    -- 0 = Sunday ... 6 = Saturday
  alliance_exercise boolean := (((sn - 1) % 3) + 3) % 3 = 0;
  zombie_due boolean := (((sn - 2) % 3) + 3) % 3 = 0;
  zombie_allowed boolean := dow <> 5 and dow <> 6 and not alliance_exercise;
  n int := 0;
  base timestamptz := d::timestamp at time zone 'UTC';
  saved jsonb;
begin
  select s.events into saved from public.schedule_days s where s.day = d;
  if saved is not null then
    if jsonb_array_length(saved) = 0 then
      return query select 1, 'free', '🆓 Free time', '* Free time', null::timestamptz;
      return;
    end if;
    return query
      select (row_number() over (order by x.t, x.ord, x.i))::int,
             case when x.r is null then x.k when x.k = 'custom' then 'custom_' || substr(md5(x.title), 1, 8) else 'added_' || x.k end,
             x.icon || ' ' || replace(x.title, '·', '-') || ' · ' || discord_notify.event_times(x.t),
             '* ' || discord_notify.event_times(x.t) || ' : ' || x.title,
             case when x.r = 'false' or (x.r is null and x.ord > 5) then null else base + x.t::time - interval '1 hour' end
        from (select v.e->>'kind' as k, v.e->>'time' as t, v.e->>'remind' as r, v.i,
                     case when v.e->>'kind' = 'custom' then v.e->>'title' else m.title end as title, m.icon, m.ord
                from jsonb_array_elements(saved) with ordinality v(e, i)
                join (values ('zombie', '🧟', 'Zombie Siege', 1), ('exercise', '🪖', 'Alliance Exercise', 2), ('canyon', '🏜️', 'Canyon Storm', 3),
                             ('desert_a', '🌪️', 'Desert Storm Team A', 4), ('desert_b', '🌪️', 'Desert Storm Team B', 5),
                             ('glacieradon', '🧊', 'Glacieradon', 6), ('season_war', '⚔️', 'Season War', 7), ('svs_war', '🛡️', 'SvS War', 8),
                             ('capitol', '👑', 'Capitol Conquest', 9), ('capture', '🏰', 'Capture', 10), ('custom', '📌', '', 11)) m(k, icon, title, ord)
                  on m.k = v.e->>'kind') x;
    return;
  end if;

  -- automatic
  if zombie_due and zombie_allowed then
    n := n + 1; return query select n, 'zombie', '🧟 Zombie Siege · 20h CET / 17h ST',
      '* 20h CET / 17h ST : Zombie Siege', base + interval '19 hours';
  end if;
  if alliance_exercise then
    n := n + 1; return query select n, 'exercise', '🪖 Alliance Exercise · 21h CET / 18h ST',
      '* 21h CET / 18h ST : Alliance Exercise', base + interval '20 hours';
  end if;
  if dow = 4 and not coalesce((select canyon_paused from discord_notify.settings where id = 1), true) then
    n := n + 1; return query select n, 'canyon', '🏜️ Canyon Storm · 15h CET / 12h ST',
      '* 15h CET / 12h ST : Canyon Storm', base + interval '14 hours';
  end if;
  if dow = 5 then
    -- one line on the website, two reminders here (Team A and Team B)
    n := n + 1; return query select n, 'desert_a', '🌪️ Desert Storm Team A · 12h CET / 9h ST',
      E'* 12h CET / 9h ST : Desert Storm Team A\n* 21h CET / 18h ST : Desert Storm Team B',
      base + interval '11 hours';
    n := n + 1; return query select n, 'desert_b', '🌪️ Desert Storm Team B · 21h CET / 18h ST',
      null::text, base + interval '20 hours';
  end if;
  if n = 0 then
    return query select 1, 'free', '🆓 Free time', '* Free time', null::timestamptz;
  end if;
end $$;
revoke all on all functions in schema discord_notify from public;
revoke all on all functions in schema discord_notify from anon, authenticated;

-- ---------------------------------------------------------------- check: automatic days are still the same
do $$
declare n int;
begin
  select count(*) into n from (
    (select * from sched_before except select x.d, e.* from (select distinct d from sched_before) x, lateral discord_notify.events_for(x.d) e)
    union all
    (select x.d, e.* from (select distinct d from sched_before) x, lateral discord_notify.events_for(x.d) e except select * from sched_before)) q;
  if n > 0 then raise exception 'Cancelled: % automatic events would change', n; end if;
end $$;

commit;

select 'done' as result, count(*) as edited_days from public.schedule_days;
