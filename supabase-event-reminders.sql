-- Discord event reminders: only for events an R4 has ticked and saved, once per event and day
-- Run once in Supabase, after supabase-schedule-days.sql (and again whenever that one is run again).
-- Safe to run again. Nothing is posted by this script.
--
-- There are no automatic reminders any more, not for Desert Storm either.
-- No duplicates: a sent reminder is remembered per event. Changing the time or the name, ticking off
-- and on, "Back to automatic", or removing the event and adding it again within 2 hours of the same
-- time does not send a second one.

begin;

-- p_events null = back to automatic. p_seen = the version the editor was looking at (null = automatic).
create or replace function public.save_schedule_day(p_day date, p_events jsonb, p_seen timestamptz)
returns timestamptz
language plpgsql security definer
set search_path = ''
as $$
declare v_now timestamptz; v_new timestamptz := clock_timestamp(); e jsonb; res jsonb := '[]'; ttl text; used text[] := '{}'; ids text[] := '{}'; v_id text;
begin
  if not public.is_editor() then raise exception 'Log in as an editor to make changes.'; end if;
  if p_day is null then raise exception 'Choose a day.'; end if;
  if p_events is not null then
    if jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 12 then raise exception 'A day can have at most 12 events.'; end if;
    for e in select * from jsonb_array_elements(p_events) loop
      if coalesce(e->>'kind', '') not in ('zombie', 'exercise', 'canyon', 'desert_a', 'desert_b', 'glacieradon', 'season_war', 'svs_war', 'capitol', 'capture', 'custom') then raise exception 'Unknown event.'; end if;
      if coalesce(e->>'time', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Every event needs a time.'; end if;
      v_id := e->>'id';
      if e->>'kind' in ('glacieradon', 'season_war', 'svs_war', 'capitol', 'capture', 'custom') then
        if coalesce(v_id, '') !~ '^[a-z0-9]{6,12}$' or v_id = any(ids) then v_id := substr(md5(random()::text || clock_timestamp()::text), 1, 10); end if;
        ids := ids || v_id;
      else
        v_id := null;                       -- at most one a day: the kind itself is the id
      end if;
      if e->>'kind' = 'custom' then
        ttl := btrim(regexp_replace(coalesce(e->>'title', ''), '\s+', ' ', 'g'));
        if ttl = '' or char_length(ttl) > 60 then raise exception 'An event name must be 1 to 60 characters.'; end if;
        res := res || jsonb_build_object('kind', 'custom', 'id', v_id, 'title', ttl, 'time', e->>'time', 'remind', coalesce(e->'remind' = 'true'::jsonb, false));
      else
        if e->>'kind' = any(used) and e->>'kind' in ('zombie', 'exercise', 'canyon', 'desert_a', 'desert_b') then raise exception 'The same event is on this day twice.'; end if;
        used := used || (e->>'kind');
        res := res || jsonb_strip_nulls(jsonb_build_object('kind', e->>'kind', 'id', v_id, 'time', e->>'time', 'remind', coalesce(e->'remind' = 'true'::jsonb, false)));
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

-- ---------------------------------------------------------------- what has been sent
create table if not exists discord_notify.event_reminders (
  day        date not null,
  event_id   text not null,
  name       text not null,
  starts_at  timestamptz not null,
  sent_at    timestamptz not null default now(),
  request_id bigint,                         -- null = held back as a duplicate
  primary key (day, event_id)
);
revoke all on discord_notify.event_reminders from public, anon, authenticated;

create or replace function discord_notify.remind_events(p_now timestamptz default now()) returns text
language plpgsql as $$
declare
  s discord_notify.settings; e record; req bigint; done text[] := '{}'; dup boolean;
begin
  select * into s from discord_notify.settings where id = 1;
  for e in
    select x.day, x.event_id, x.icon || ' ' || x.title as name, discord_notify.event_times(x.t) as times, x.starts_at, x.ids
      from (select d.day, m.icon, v.e->>'time' as t,
                   case when v.e->>'kind' = 'custom' then v.e->>'title' else m.title end as title,
                   coalesce(v.e->>'id', v.e->>'kind') as event_id,
                   d.day::timestamp at time zone 'UTC' + (v.e->>'time')::time - interval '1 hour' as starts_at,
                   (select array_agg(coalesce(o->>'id', o->>'kind')) from jsonb_array_elements(d.events) o) as ids
              from public.schedule_days d
              cross join lateral jsonb_array_elements(d.events) v(e)
              join (values ('zombie', '🧟', 'Zombie Siege'), ('exercise', '🪖', 'Alliance Exercise'), ('canyon', '🏜️', 'Canyon Storm'),
                           ('desert_a', '🌪️', 'Desert Storm Team A'), ('desert_b', '🌪️', 'Desert Storm Team B'),
                           ('glacieradon', '🧊', 'Glacieradon'), ('season_war', '⚔️', 'Season War'), ('svs_war', '🛡️', 'SvS War'),
                           ('capitol', '👑', 'Capitol Conquest'), ('capture', '🏰', 'Capture'), ('custom', '📌', '')) m(k, icon, title)
                on m.k = v.e->>'kind'
             where d.day between (p_now at time zone 'UTC')::date and (p_now at time zone 'UTC')::date + 1
               and v.e->'remind' = 'true'::jsonb) x
     where p_now >= x.starts_at - make_interval(mins => s.reminder_minutes) and p_now < x.starts_at - interval '2 minutes'
     order by x.starts_at, x.event_id
  loop
    -- the same event entered twice, or removed after its reminder and added again
    dup := exists (select 1 from discord_notify.event_reminders r
                    where r.day = e.day and r.name = e.name and r.event_id <> e.event_id
                      and (r.starts_at = e.starts_at
                           or (r.event_id <> all (e.ids) and abs(extract(epoch from r.starts_at - e.starts_at)) <= 7200)));
    -- the row comes first: two runs at the same time can never both send
    insert into discord_notify.event_reminders (day, event_id, name, starts_at) values (e.day, e.event_id, e.name, e.starts_at)
      on conflict do nothing;
    if not found or dup then continue; end if;
    req := discord_notify.post(discord_notify.ping_prefix() || '⏰ **' || e.name || '** starts in '
                               || ceil(extract(epoch from e.starts_at - p_now) / 60)::int || ' minutes · ' || e.times);
    if req is null then
      delete from discord_notify.event_reminders where day = e.day and event_id = e.event_id;   -- no webhook: try again
    else
      update discord_notify.event_reminders set request_id = req where day = e.day and event_id = e.event_id;
      done := done || ('event:' || e.day || ':' || e.event_id);
    end if;
  end loop;
  return array_to_string(done, ', ');
end $$;

-- tick(): replace only the part with the event reminders, the rest stays exactly as it is
do $$
declare src text; a int; b int;
begin
  select p.prosrc into src from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'discord_notify' and p.proname = 'tick';
  a := strpos(src, '  -- event reminders'); b := strpos(src, '  -- weekly train rotation');
  if a = 0 or b < a then raise exception 'Cancelled: tick() looks different than expected'; end if;
  src := left(src, a - 1) || $new$  -- event reminders: only events an R4 has ticked and saved, once each (remind_events)
  if s.events_on then
    k := discord_notify.remind_events(p_now);
    if k <> '' then done := done || k; end if;
  end if;

$new$ || substr(src, b);
  execute 'create or replace function discord_notify.tick(p_now timestamptz default now()) returns text language plpgsql as ' || quote_literal(src);
end $$;

revoke all on all functions in schema discord_notify from public;
revoke all on all functions in schema discord_notify from anon, authenticated;

commit;

select 'done' as result, (select count(*) from public.schedule_days) as edited_days,
       (select prosrc like '%remind_events%' and prosrc like '%post_train_week%' and prosrc like '%post_daily%' and prosrc not like '%muted_events%'
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'discord_notify' and p.proname = 'tick') as tick_ok;
