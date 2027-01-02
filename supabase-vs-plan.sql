-- The dashboard shows push or save to everyone: this week's choice and today's, nothing else.
-- public.daily_choices itself stays readable for R4s only (other reminders, plans for later days).
-- Run once in Supabase. Safe to run again. No Discord text changes.
create or replace function public.vs_plan()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('day', c.day, 'choices', jsonb_strip_nulls(jsonb_build_object(
           'vs',     case when c.day = t.monday then c.choices->'vs' end,
           'vs_day', case when c.day = t.today then c.choices->'vs_day' end)))), '[]'::jsonb)
  from (select ((now() - interval '2 hours') at time zone 'UTC')::date as today, date_trunc('week', (now() - interval '2 hours') at time zone 'UTC')::date as monday) t
  join public.daily_choices c on c.day in (t.monday, t.today);
$$;
revoke all on function public.vs_plan() from public, anon;
grant execute on function public.vs_plan() to authenticated;
select public.vs_plan() as plan;
