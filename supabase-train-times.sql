-- Train times that R4s set under Settings > Message templates, for the website and for Discord.
-- Run once in Supabase: SQL Editor > New query > paste everything > Run. Safe to run again.
-- No saved row = 13:00 and 17:00 CET every day, as before. A row counts from its week on.
-- Nothing is posted by this script. If any Discord train text would differ, everything is cancelled.
-- (If you run supabase-message-templates.sql again, run this one afterwards.)
-- NOT part of the daily backups (create_alliance_data_backup) yet.
begin;

create temp table tt_before on commit drop as
  select w.week_start as d, discord_notify.train_text(w.week_start) as txt
    from (select distinct week_start from public.train_rotation_history) w;

create table if not exists public.train_times (
  from_week  date primary key check (extract(isodow from from_week) = 1),
  weekday    text[] not null,
  weekend    text[] not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.train_times enable row level security;
revoke all on public.train_times from public, anon, authenticated;
grant select (from_week, weekday, weekend, updated_at) on public.train_times to authenticated;
drop policy if exists site_read on public.train_times;
create policy site_read on public.train_times for select to authenticated using (true);   -- visitors see the times too

create or replace function public.train_times_ok(x text[]) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(array_length(x, 1) = 2 and array_ndims(x) = 1
         and x[1] ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and x[2] ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and x[1] < x[2], false)
$$;

-- p_seen = the newest change the editor knew of (null = none). Times planned for later weeks are replaced.
create or replace function public.save_train_times(p_from date, p_weekday text[], p_weekend text[], p_seen timestamptz)
returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare v_now timestamptz; v_new timestamptz := clock_timestamp(); v_monday date := date_trunc('week', now() at time zone 'UTC')::date;
begin
  if not public.is_editor() then raise exception 'Log in as an editor to make changes.'; end if;
  if p_from is null or p_from not in (v_monday, v_monday + 7) then raise exception 'Choose this week or next week.'; end if;
  if not public.train_times_ok(p_weekday) or not public.train_times_ok(p_weekend) then raise exception 'The train times are not right.'; end if;
  lock table public.train_times in share row exclusive mode;
  select max(updated_at) into v_now from public.train_times;
  if v_now is distinct from p_seen then raise exception 'Someone else changed the train times in the meantime.'; end if;
  delete from public.train_times where from_week >= p_from;
  insert into public.train_times (from_week, weekday, weekend, updated_at, updated_by) values (p_from, p_weekday, p_weekend, v_new, auth.uid());
  return v_new;
end $$;
revoke all on function public.save_train_times(date, text[], text[], timestamptz) from public, anon;
grant execute on function public.save_train_times(date, text[], text[], timestamptz) to authenticated;
revoke all on function public.train_times_ok(text[]) from public, anon, authenticated;

-- the same rules as trainTime / trainTimesLine in app.js
create or replace function discord_notify.train_time(day_index int, train_no int, week date) returns text
language sql stable as $$
  select (coalesce((select case when day_index > 4 then t.weekend else t.weekday end from public.train_times t where t.from_week <= week order by t.from_week desc limit 1),
                   array['13:00','17:00']))[coalesce(train_no, 1)]
$$;
create or replace function discord_notify.train_times_line(week date) returns text
language plpgsql stable as $$
declare a text := discord_notify.cet_st(discord_notify.train_time(0, 1, week)) || ' and ' || discord_notify.cet_st(discord_notify.train_time(0, 2, week));
        b text := discord_notify.cet_st(discord_notify.train_time(5, 1, week)) || ' and ' || discord_notify.cet_st(discord_notify.train_time(5, 2, week));
begin
  if a = b then return '⏰ Two trains every day at ' || a || '.'; end if;
  return '⏰ Two trains every day: Monday to Friday at ' || a || ', Saturday and Sunday at ' || b || '.';
end $$;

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
      block := block || case when trains = 1 then '' else E'\n🚂 ' || discord_notify.cet_st(discord_notify.train_time(i, t, week)) end
                     || ' — Driver: ' || coalesce(c, '—') || ' | VIP: ' || coalesce(v, '—');
    end loop;
    lines := lines || block;
  end loop;
  times := case when trains = 1 then
      '⏰ The train starts daily around ' || discord_notify.cet_st('17:00') || ', except Saturday and Sunday when it starts around ' || discord_notify.cet_st('14:00') || '.'
    else discord_notify.train_times_line(week)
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

revoke all on all functions in schema discord_notify from public;
revoke all on all functions in schema discord_notify from anon, authenticated;

-- check: without saved times every text is still the same
do $$
declare n int;
begin
  if not exists (select 1 from public.train_times) then
    select count(*) into n from tt_before b where b.txt is distinct from discord_notify.train_text(b.d);
    if n > 0 then raise exception 'Cancelled: % Discord train texts would change', n; end if;
  end if;
end $$;

commit;
select 'done' as result, count(*) as saved_times from public.train_times;
