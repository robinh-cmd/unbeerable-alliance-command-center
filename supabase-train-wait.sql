-- The train list for next week goes to Discord 30 minutes after it was made (was 5), so there is time for changes (Robin, 2 Jan 2027).
-- Undo and generate again = the 30 minutes start over. Run once in Supabase, safe to run again. Posts nothing itself.
do $$
declare src text; old text := 'newest < p_now - interval ''5 minutes'''; new text := 'newest < p_now - interval ''30 minutes''';
begin
  select p.prosrc into src from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'discord_notify' and p.proname = 'tick';
  if strpos(src, new) > 0 then return; end if;
  if (length(src) - length(replace(src, old, ''))) / length(old) <> 1 then raise exception 'Cancelled: tick() looks different than expected'; end if;
  src := replace(replace(src, old, new), 'nothing changed for 5 minutes', 'nothing changed for 30 minutes');
  execute 'create or replace function discord_notify.tick(p_now timestamptz default now()) returns text language plpgsql as ' || quote_literal(src);
end $$;
revoke all on all functions in schema discord_notify from public, anon, authenticated;
select 'done' as result, prosrc like '%newest < p_now - interval ''30 minutes''%' as waits_30,
       prosrc like '%storm_auto%' and prosrc like '%remind_events%' and prosrc like '%post_daily%' as rest_ok
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'discord_notify' and p.proname = 'tick';
