-- Dashboard: how many members have tank, air, missile or mixed as second (T2) and third (T3) squad (Robin, 2 Jan 2027).
-- Only numbers, no names, so visitors can see it too, like the troop types of T1. Needs supabase-squads.sql.
-- T1 = the squad with the gorilla. The others keep the order of their squad number, which follows the power.
-- Run once in Supabase, safe to run again. Changes no data.
create or replace function public.squad_type_counts()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  with s as (
    select q.game_uid, lastwar.squad_type(q.heroes) as type,
           case when q.squad_no < g.squad_no then q.squad_no + 1 else q.squad_no end as t
    from lastwar.member_squads q join lastwar.member_links l using (game_uid)
    join public.alliance_members m on m.id = l.member_id and m.active
    left join lastwar.member_squads g on g.game_uid = q.game_uid and g.gorilla
    where not q.gorilla),
  c as (select t, type, count(distinct game_uid) as n from s where t in (2, 3) group by 1, 2)
  select coalesce(jsonb_object_agg(t, types), '{}'::jsonb) from (select t, jsonb_object_agg(type, n) as types from c group by t) x;
$$;
revoke all on function public.squad_type_counts() from public, anon;
grant execute on function public.squad_type_counts() to authenticated;
notify pgrst, 'reload schema';
select public.squad_type_counts() as counts;
