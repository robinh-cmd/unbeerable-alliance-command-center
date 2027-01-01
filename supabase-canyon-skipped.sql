-- Canyon Storm: who signed up but got no place, one row per event, like desert_storm_skip_history.
-- R4s only. Also: a changed name follows here too. Run once in Supabase, safe to run again.
-- Run it again if supabase-game-names.sql or supabase-merge-and-backup.sql is run again.
begin;
create table if not exists public.canyon_storm_skip_history (
  event_date date primary key,
  skipped_members jsonb not null default '[]' check (jsonb_typeof(skipped_members) = 'array'),
  updated_at timestamptz not null default now());
alter table public.canyon_storm_skip_history enable row level security;
revoke all on public.canyon_storm_skip_history from public, anon, authenticated;
grant select, insert, update, delete on public.canyon_storm_skip_history to authenticated;
drop policy if exists editors_all on public.canyon_storm_skip_history;
create policy editors_all on public.canyon_storm_skip_history for all to authenticated using (public.is_editor()) with check (public.is_editor());

-- the two functions that follow a changed name: repeat their step for Desert Storm for this table
do $$
declare f regprocedure; src text; step text; n int := 0;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace s on s.oid = p.pronamespace
           where (s.nspname, p.proname) in (('lastwar', 'use_game_names'), ('public', 'merge_members')) loop
    src := pg_get_functiondef(f);
    if position('canyon_storm_skip_history' in src) = 0 then
      step := substring(src from 'update public\.desert_storm_skip_history[^;]*;');
      if step is null then raise exception '% looks different than expected, nothing changed', f; end if;
      execute replace(src, step, step || E'\n  ' || replace(step, 'desert_storm_skip_history', 'canyon_storm_skip_history'));
    end if;
    n := n + 1;
  end loop;
  if n <> 2 then raise exception 'Expected 2 functions, found %: nothing changed', n; end if;
end $$;
notify pgrst, 'reload schema';
commit;
select 'done' as result, (select count(*) from pg_proc where prosrc like '%canyon_storm_skip_history%') as functions_ok;
