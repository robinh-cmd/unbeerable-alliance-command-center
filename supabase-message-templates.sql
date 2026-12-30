-- Email templates that R4s edit on the Settings page, for the website and for Discord
-- (If you run this again, run supabase-schedule-days.sql afterwards: it adds the edited days to the backups.)
-- (If you run this again, run supabase-daily-choices.sql afterwards.)
-- Run once in Supabase: SQL Editor > New query > paste everything > Run.  Safe to run again.
--
-- No saved row = the original text is used. The original texts are in app.js (TEMPLATE_ORIGINALS)
-- and, for Discord, in the two functions below; keep them equal.
-- Nothing is posted by this script. If any Discord text would differ, everything is cancelled.

begin;

-- what Discord would say before the change
create temp table tpl_before on commit drop as
  select 'train' as kind, w.week_start as d, regexp_replace(discord_notify.train_text(w.week_start), '^# [^\n]*\n\n', '') as txt
    from (select distinct week_start from public.train_rotation_history) w
  union all
  select 'daily', x::date, discord_notify.daily_text(x::date)
    from generate_series(current_date - 30, current_date + 60, interval '1 day') x;

create table if not exists public.message_templates (
  key        text primary key check (key in ('train', 'train_discord', 'daily', 'daily_discord', 'ds_mail')),
  body       text not null check (btrim(body) <> '' and char_length(body) <= 8000),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.message_templates enable row level security;
revoke all on public.message_templates from public, anon, authenticated;
grant select on public.message_templates to authenticated;
drop policy if exists editors_read on public.message_templates;
create policy editors_read on public.message_templates for select to authenticated using (public.is_editor());

-- p_body null = back to the original. p_seen = the version the editor was looking at (null = original).
create or replace function public.save_message_template(p_key text, p_body text, p_seen timestamptz)
returns timestamptz
language plpgsql security definer
set search_path = ''
as $$
declare v_now timestamptz; v_new timestamptz := clock_timestamp();
begin
  if not public.is_editor() then raise exception 'Log in as an editor to make changes.'; end if;
  if p_key is null or p_key not in ('train', 'train_discord', 'daily', 'daily_discord', 'ds_mail') then raise exception 'Unknown template.'; end if;
  if p_body is not null and btrim(p_body, E' \n\t\r') = '' then raise exception 'The text is empty.'; end if;
  if char_length(p_body) > 8000 then raise exception 'The text is too long.'; end if;
  lock table public.message_templates in share row exclusive mode;
  select updated_at into v_now from public.message_templates where key = p_key;
  if v_now is distinct from p_seen then raise exception 'Someone else changed this text in the meantime.'; end if;
  if p_body is null then
    delete from public.message_templates where key = p_key;
    return null;
  end if;
  insert into public.message_templates as t (key, body, updated_at, updated_by) values (p_key, p_body, v_new, auth.uid())
    on conflict (key) do update set body = excluded.body, updated_at = excluded.updated_at, updated_by = excluded.updated_by;
  return v_new;
end $$;
revoke all on function public.save_message_template(text, text, timestamptz) from public, anon;
grant execute on function public.save_message_template(text, text, timestamptz) to authenticated;

-- ---------------------------------------------------------------- backups include the templates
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
      'message_templates',         coalesce((select jsonb_agg(to_jsonb(t) order by t.key) from public.message_templates t), '[]'::jsonb)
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
-- replaces every {field} once; unknown fields stay as they are
create or replace function discord_notify.fill_template(p_body text, p_fields jsonb) returns text
language plpgsql immutable as $$
declare
  parts text[] := regexp_split_to_array(p_body, '\{[a-z0-9_]+\}');
  names text[] := array(select x.m[1] from regexp_matches(p_body, '\{([a-z0-9_]+)\}', 'g') with ordinality x(m, n) order by x.n);
  res text := parts[1];
begin
  for i in 1 .. coalesce(array_length(names, 1), 0) loop
    res := res || coalesce(p_fields->>names[i], '{' || names[i] || '}') || parts[i + 1];
  end loop;
  return res;
end $$;

create or replace function discord_notify.template_body(p_key text, p_original text) returns text
language sql stable as $$
  select coalesce((select t.body from public.message_templates t where t.key = p_key), p_original)
$$;

create or replace function discord_notify.daily_text(d date) returns text
language plpgsql stable as $$
declare
  dow int := extract(dow from d)::int;
  events text; reminders text[] := '{}'; vs text; grp text; shiny text;
  canyon_paused boolean := coalesce((select s.canyon_paused from discord_notify.settings s where s.id = 1), true);
begin
  select string_agg(l.line, E'\n' order by coalesce(substring(l.line from '^.{2}([0-9]+)')::int, 0), e.pos, l.n) into events
    from discord_notify.events_for(d) e
    cross join lateral regexp_split_to_table(e.email_line, E'\n') with ordinality l(line, n)
   where e.email_line is not null;
  if dow in (1, 2, 3) then reminders := reminders || '* Register to DS'::text; end if;
  if dow in (6, 0, 1, 2) and not canyon_paused then reminders := reminders || '* Register to Canyon Storm'::text; end if;
  vs := discord_notify.vs_strategy();
  if vs = 'save' then reminders := reminders || '* Eco / Save week in VS'::text; end if;
  if vs = 'push' then reminders := reminders || '* Push week in VS'::text; end if;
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

-- the title ("Train rotation for next week") is added by post_train_week
create or replace function discord_notify.train_text(week date) returns text
language plpgsql stable as $$
declare
  days text[] := array['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
  trains int; i int; t int; c text; v text; lines text[] := '{}'; block text; times text;
begin
  select coalesce(max(coalesce(train_no, 1)), 0) into trains from public.train_rotation_history where week_start = week;
  if trains = 0 then return null; end if;
  for i in 0 .. 6 loop
    block := days[i + 1];
    for t in 1 .. least(trains, 2) loop
      c := null; v := null;
      select member_name into c from public.train_rotation_history where week_start = week and day_index = i and role = 'conductor' and coalesce(train_no, 1) = t limit 1;
      select member_name into v from public.train_rotation_history where week_start = week and day_index = i and role = 'vip' and coalesce(train_no, 1) = t limit 1;
      block := block || case when trains = 1 then '' else E'\n🚂 ' || discord_notify.cet_st(discord_notify.train_time(i, t)) end
                     || ' — Driver: ' || coalesce(c, '—') || ' | VIP: ' || coalesce(v, '—');
    end loop;
    lines := lines || block;
  end loop;
  times := case when trains = 1 then
      '⏰ The train starts daily around ' || discord_notify.cet_st('17:00') || ', except Saturday and Sunday when it starts around ' || discord_notify.cet_st('14:00') || '.'
    else
      '⏰ Two trains every day at ' || discord_notify.cet_st('13:00') || ' and ' || discord_notify.cet_st('17:00') || '.'
    end;
  return discord_notify.fill_template(
    discord_notify.template_body('train_discord', $tpl$Dear all,

Thank you for your participation this week 🏆

Next week’s train drivers and vips are assigned according to the list (which can be found on discord). 🚂✨

📅 Train rotation:
{train_list}

General instructions:
{times}
🚂 Drivers have 4h to turn the train golden & choose the VIP.
⭐ VIPs have 1h to accept after nomination.
🎁 Please include at least one deco chest / deco components in the train.
✉️ If your day/time doesn’t work or if you have questions, contact me.
⚠️ Drivers & VIPs are responsible for being available on their assigned day and time, so please check your schedule carefully.

🔥 The train drivers and vips will be assigned according to the list (which can be found on discord).

Have a great week! 🌟🍻$tpl$),
    jsonb_build_object(
      'train_list', array_to_string(lines, case when trains = 1 then E'\n' else E'\n\n' end),
      'times', times,
      'week', to_char(week, 'FMDD Mon') || ' – ' || to_char(week + 6, 'FMDD Mon')));
end $$;

create or replace function discord_notify.post_train_week(week date, updated boolean default false) returns bigint
language plpgsql as $$
declare txt text;
begin
  txt := discord_notify.train_text(week);
  if txt is null then raise exception 'no train rotation for week %', week; end if;
  return discord_notify.post(discord_notify.ping_prefix() || '🚂 **' || case when updated then 'Updated train rotation' else 'Train rotation' end
                             || '** for the week of ' || to_char(week, 'FMDD Mon') || ' – ' || to_char(week + 6, 'FMDD Mon'),
                             'Train rotation for next week', txt, 16096779);
end $$;

revoke all on all functions in schema discord_notify from public;
revoke all on all functions in schema discord_notify from anon, authenticated;

-- ---------------------------------------------------------------- check: every text is still the same
do $$
declare n int;
begin
  select count(*) into n from tpl_before b
   where b.txt is distinct from case b.kind when 'train' then discord_notify.train_text(b.d) else discord_notify.daily_text(b.d) end;
  if n > 0 then raise exception 'Cancelled: % Discord texts would change', n; end if;
end $$;

commit;

select 'done' as result, count(*) as saved_templates from public.message_templates;
