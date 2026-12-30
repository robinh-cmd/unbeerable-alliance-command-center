-- Today's Schedule: R4s turn reminders on or off for a day and choose the VS strategy of a week
-- Run once in Supabase: SQL Editor > New query > paste everything > Run.  Safe to run again.
--
-- choices: ds, canyon, wanted, rampage = true / false for that day; vs = push / save / none, stored on
-- the Monday of the week. A choice that is not there follows the automatic rules (app.js REMINDERS).
-- Nothing is posted by this script. If a daily text without choices would change, everything is cancelled.

begin;

create table if not exists public.daily_choices (
  day        date primary key,
  choices    jsonb not null default '{}' check (jsonb_typeof(choices) = 'object'),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.daily_choices enable row level security;
revoke all on public.daily_choices from public, anon, authenticated;
grant select (day, choices) on public.daily_choices to authenticated;
drop policy if exists editors_read on public.daily_choices;
create policy editors_read on public.daily_choices for select to authenticated using (public.is_editor());

create temp table daily_before on commit drop as
  select x::date as d, discord_notify.daily_text(x::date) as txt from generate_series(current_date - 30, current_date + 90, interval '1 day') x;

-- p_value null = back to automatic
create or replace function public.set_daily_choice(p_day date, p_key text, p_value jsonb)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.is_editor() then raise exception 'Log in as an editor to make changes.'; end if;
  if p_day is null or p_key is null or p_key not in ('ds', 'canyon', 'wanted', 'rampage', 'vs') then raise exception 'Unknown reminder.'; end if;
  if p_key = 'vs' and extract(isodow from p_day) <> 1 then raise exception 'The VS strategy belongs to a Monday.'; end if;
  if p_value is null or p_value = 'null'::jsonb then
    update public.daily_choices set choices = choices - p_key, updated_at = now(), updated_by = auth.uid() where day = p_day;
    delete from public.daily_choices where day = p_day and choices = '{}'::jsonb;
    return;
  end if;
  if (p_key = 'vs' and p_value not in ('"push"'::jsonb, '"save"'::jsonb, '"none"'::jsonb))
     or (p_key <> 'vs' and jsonb_typeof(p_value) <> 'boolean') then raise exception 'Unknown choice.'; end if;
  insert into public.daily_choices as t (day, choices, updated_by) values (p_day, jsonb_build_object(p_key, p_value), auth.uid())
    on conflict (day) do update set choices = t.choices || excluded.choices, updated_at = now(), updated_by = excluded.updated_by;
end $$;
revoke all on function public.set_daily_choice(date, text, jsonb) from public, anon;
grant execute on function public.set_daily_choice(date, text, jsonb) to authenticated;

-- ---------------------------------------------------------------- backups include the choices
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
      'schedule_days',             coalesce((select jsonb_agg(to_jsonb(t) order by t.day) from public.schedule_days t), '[]'::jsonb),
      'daily_choices',             coalesce((select jsonb_agg(to_jsonb(t) order by t.day) from public.daily_choices t), '[]'::jsonb)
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
  if s ? 'daily_choices' then
    delete from public.daily_choices;
    insert into public.daily_choices select * from jsonb_populate_recordset(null::public.daily_choices, s->'daily_choices');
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


-- ---------------------------------------------------------------- Discord daily text
create or replace function discord_notify.daily_text(d date) returns text
language plpgsql stable as $$
declare
  ch jsonb; vs_choice text;
  dow int := extract(dow from d)::int;
  events text; reminders text[] := '{}'; vs text; grp text; shiny text;
  canyon_paused boolean := coalesce((select s.canyon_paused from discord_notify.settings s where s.id = 1), true);
begin
  select string_agg(l.line, E'\n' order by coalesce(substring(l.line from '^.{2}([0-9]+)')::int, 0), e.pos, l.n) into events
    from discord_notify.events_for(d) e
    cross join lateral regexp_split_to_table(e.email_line, E'\n') with ordinality l(line, n)
   where e.email_line is not null;
  select c.choices into ch from public.daily_choices c where c.day = d;
  select c.choices->>'vs' into vs_choice from public.daily_choices c where c.day = date_trunc('week', d)::date;
  if coalesce((ch->>'ds')::boolean, dow in (1, 2, 3)) then reminders := reminders || '* Register to DS'::text; end if;
  if coalesce((ch->>'canyon')::boolean, dow in (6, 0, 1, 2) and not canyon_paused) then reminders := reminders || '* Register to Canyon Storm'::text; end if;
  vs := coalesce(vs_choice, discord_notify.vs_strategy());
  if vs = 'save' then reminders := reminders || '* Eco / Save week in VS'::text; end if;
  if vs = 'push' then reminders := reminders || '* Push week in VS'::text; end if;
  if (ch->>'wanted')::boolean then reminders := reminders || '* Attack Wanted Code'::text; end if;
  if (ch->>'rampage')::boolean then reminders := reminders || '* Attack Rampage Bosses'::text; end if;
  grp := discord_notify.shiny_group(d);
  select string_agg('#' || (s #>> '{}'), ' ' order by n) into shiny
    from jsonb_array_elements(discord_notify.shiny_servers()->grp) with ordinality o(s, n);
  return discord_notify.fill_template(
    discord_notify.template_body('daily_discord', $tpl$Hey 8EER,

On todays schedule we will have:

{events}

The timing for targets may change throughout the day, and some events might be decided spontaneously - please watch out for announcement

REMINDER :
{reminders}

Shiny secret tasks today :
{shiny_servers}

If you have any questions regarding the planning, please message me directly$tpl$),
    jsonb_build_object(
      'events', events,
      'reminders', coalesce(nullif(array_to_string(reminders, E'\n'), ''), '* No active reminders'),
      'shiny_servers', coalesce(shiny, 'Group ' || grp || ' secret-task servers'),
      'weekday', to_char(d, 'FMDay'),
      'date', to_char(d, 'FMDD FMMonth')));
end $$;
revoke all on all functions in schema discord_notify from public;
revoke all on all functions in schema discord_notify from anon, authenticated;

-- ---------------------------------------------------------------- check: days without choices are still the same
do $$
declare n int;
begin
  select count(*) into n from daily_before b
   where b.txt is distinct from discord_notify.daily_text(b.d)
     and not exists (select 1 from public.daily_choices c where c.day in (b.d, date_trunc('week', b.d)::date));
  if n > 0 then raise exception 'Cancelled: % daily texts would change', n; end if;
end $$;

commit;

select 'done' as result, count(*) as days_with_choices from public.daily_choices;
