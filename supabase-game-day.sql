-- The website's day changes at 03:00 CET (02:00 UTC) like in the game, was 01:00 CET (Robin, 2 Jan 2027; allianceNow in app.js).
-- The same in the database: push/save on the dashboard, and which week the train list and train times belong to.
-- Reminders and the daily post go by exact times and stay as they are. Run once in Supabase, safe to run again. Posts nothing.
begin;
do $$
declare x record; f oid; src text; n int;
begin
  for x in select * from (values
    ('public', 'vs_plan', '(now() at time zone ''UTC'')::date as today', '((now() - interval ''2 hours'') at time zone ''UTC'')::date as today'),
    ('public', 'vs_plan', 'date_trunc(''week'', now() at time zone ''UTC'')', 'date_trunc(''week'', (now() - interval ''2 hours'') at time zone ''UTC'')'),
    ('public', 'save_train_times', 'date_trunc(''week'', now() at time zone ''UTC'')', 'date_trunc(''week'', (now() - interval ''2 hours'') at time zone ''UTC'')'),
    ('public', 'set_discord_post', 'date_trunc(''week'', (now() at time zone ''UTC'')::date)', 'date_trunc(''week'', (now() - interval ''2 hours'') at time zone ''UTC'')'),
    ('discord_notify', 'tick', 'date_trunc(''week'', today)', 'date_trunc(''week'', (p_now - interval ''2 hours'') at time zone ''UTC'')')) v(sch, fn, old, new) loop
    select count(*), max(p.oid) into n, f from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = x.sch and p.proname = x.fn;
    if n <> 1 then raise exception 'Cancelled: % found % times', x.fn, n; end if;
    src := pg_get_functiondef(f);
    if strpos(src, x.new) > 0 then continue; end if;
    if (length(src) - length(replace(src, x.old, ''))) / length(x.old) <> 1 then raise exception 'Cancelled: % looks different than expected', x.fn; end if;
    execute replace(src, x.old, x.new);
  end loop;
end $$;
commit;
select 'done' as result, count(*) as functions_ok, public.vs_plan() as plan from pg_proc
 where proname in ('vs_plan', 'save_train_times', 'set_discord_post', 'tick') and prosrc like '%interval ''2 hours''%';
