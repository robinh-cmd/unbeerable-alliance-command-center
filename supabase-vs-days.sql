-- VS: push or save for a single day, with an optional max in millions (on top of the choice for the week).
-- Run once in Supabase, after supabase-daily-choices.sql (and again whenever that one is run again).
-- Safe to run again. Nothing is posted. If a daily text would change, everything is cancelled.
begin;

create temp table vsd_before on commit drop as
  select x::date as d, discord_notify.daily_text(x::date) as txt from generate_series(current_date - 30, current_date + 90, interval '1 day') x;

-- p_value null = back to automatic
create or replace function public.set_daily_choice(p_day date, p_key text, p_value jsonb)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare m numeric;
begin
  if not public.is_editor() then raise exception 'Log in as an editor to make changes.'; end if;
  if p_day is null or p_key is null or p_key not in ('ds', 'canyon', 'wanted', 'rampage', 'vs', 'vs_day') then raise exception 'Unknown reminder.'; end if;
  if p_key = 'vs' and extract(isodow from p_day) <> 1 then raise exception 'The VS strategy belongs to a Monday.'; end if;
  if p_key = 'vs_day' and extract(isodow from p_day) = 7 then raise exception 'There is no VS on Sunday.'; end if;
  if p_value is null or p_value = 'null'::jsonb then
    update public.daily_choices set choices = choices - p_key, updated_at = now(), updated_by = auth.uid() where day = p_day;
    delete from public.daily_choices where day = p_day and choices = '{}'::jsonb;
    return;
  end if;
  if p_key = 'vs_day' then
    if jsonb_typeof(p_value) <> 'object' or coalesce(p_value->>'mode', '') not in ('push', 'save') then raise exception 'Unknown choice.'; end if;
    if coalesce(jsonb_typeof(p_value->'max'), 'null') not in ('null', 'number') then raise exception 'The max must be a number in millions.'; end if;
    m := (p_value->>'max')::numeric;
    if m is not null and (m <= 0 or m > 1000) then raise exception 'The max must be between 0 and 1000 million.'; end if;
    p_value := jsonb_build_object('mode', p_value->>'mode', 'max', trim_scale(round(m, 2)));
  elsif (p_key = 'vs' and p_value not in ('"push"'::jsonb, '"save"'::jsonb))
     or (p_key <> 'vs' and jsonb_typeof(p_value) <> 'boolean') then raise exception 'Unknown choice.'; end if;
  insert into public.daily_choices as t (day, choices, updated_by) values (p_day, jsonb_build_object(p_key, p_value), auth.uid())
    on conflict (day) do update set choices = t.choices || excluded.choices, updated_at = now(), updated_by = excluded.updated_by;
end $$;
revoke all on function public.set_daily_choice(date, text, jsonb) from public, anon;
grant execute on function public.set_daily_choice(date, text, jsonb) to authenticated;

-- daily_text(): replace only the two VS lines, the rest stays exactly as it is (app.js vsLine has the same rule)
do $$
declare src text; a int; b int;
begin
  select p.prosrc into src from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'discord_notify' and p.proname = 'daily_text';
  if strpos(src, 'vs_day') = 0 then
    a := strpos(src, '  if vs = ''save'' then reminders'); b := strpos(src, '  if (ch->>''wanted'')::boolean');
    if a = 0 or b < a then raise exception 'Cancelled: daily_text() looks different than expected'; end if;
    src := left(src, a - 1) || $new$  if dow <> 0 and ch->'vs_day'->>'mode' in ('push', 'save') then   -- this day differs from the week
    reminders := reminders || (case ch->'vs_day'->>'mode' when 'push' then '* Push day in VS' else '* Eco / Save day in VS' end
                               || coalesce(', max ' || (ch->'vs_day'->>'max') || 'M', ''));
  else
    if vs = 'save' then reminders := reminders || '* Eco / Save week in VS'::text; end if;
    if vs = 'push' then reminders := reminders || '* Push week in VS'::text; end if;
  end if;
$new$ || substr(src, b);
    execute 'create or replace function discord_notify.daily_text(d date) returns text language plpgsql stable as ' || quote_literal(src);
  end if;
end $$;
revoke all on all functions in schema discord_notify from public;
revoke all on all functions in schema discord_notify from anon, authenticated;

do $$
declare n int;
begin
  select count(*) into n from vsd_before b where b.txt is distinct from discord_notify.daily_text(b.d);
  if n > 0 then raise exception 'Cancelled: % daily texts would change', n; end if;
end $$;
commit;
select 'done' as result, (select prosrc like '%vs_day%' from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'discord_notify' and p.proname = 'daily_text') as text_ok;
