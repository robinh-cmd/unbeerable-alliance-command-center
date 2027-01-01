-- Squads of the members, read from alliance rallies (Robin, 1 Jan 2027).
-- The collector on the PC (lw_sync/rally_reader.py --write) calls lastwar.save_squads. Only full squads come in:
-- auto-rally squads march with about 5 soldiers and are left out by the collector.
-- Rule: the squad with the gorilla is the member's T1, and its troop type the member's type.
-- Run once in Supabase: SQL Editor > New query > paste everything > Run. Changes no members. Safe to run again.
begin;

create table if not exists lastwar.member_squads (
  game_uid text not null, squad_no int not null check (squad_no between 1 and 4), power bigint not null check (power > 0),
  gorilla boolean not null default false, heroes int[] not null default '{}', seen_at timestamptz not null,
  primary key (game_uid, squad_no));
alter table lastwar.member_squads enable row level security;

-- Troop type from the game's hero numbers: at least 3 heroes of one type. Otherwise 'mixed'.
-- Found by comparing squads with the types on the website (1 Jan 2027). Change it here only.
create or replace function lastwar.squad_type(p_heroes int[])
returns text
language sql immutable
set search_path = ''
as $$
  select coalesce((select x.t from (
    select case when h between 50006 and 50010 then 'tank' when h between 50017 and 50021 then 'air'
                when h between 50013 and 50016 or h = 50022 then 'missile' end as t
    from unnest(p_heroes) h) x where x.t is not null group by x.t having count(*) >= 3), 'mixed');
$$;

-- p_rows: [{uid, squad, power, gorilla, heroes, at}]. Returns the T1 changes on the website.
create or replace function lastwar.save_squads(p_rows jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare uids text[]; n int; out jsonb;
begin
  with r as (
    select distinct on (x.uid, x.squad) x.* from jsonb_to_recordset(p_rows) as x(uid text, squad int, power bigint, gorilla boolean, heroes int[], at timestamptz)
    join lastwar.member_links l on l.game_uid = x.uid
    where x.squad between 1 and 4 and x.power >= 1000000
    order by x.uid, x.squad, x.at desc),
  s as (
    insert into lastwar.member_squads as t (game_uid, squad_no, power, gorilla, heroes, seen_at)
    select r.uid, r.squad, r.power, coalesce(r.gorilla, false), coalesce(r.heroes, '{}'), r.at from r
    on conflict (game_uid, squad_no) do update set power = excluded.power, gorilla = excluded.gorilla, heroes = excluded.heroes, seen_at = excluded.seen_at
      where excluded.seen_at > t.seen_at
    returning t.game_uid)
  select count(*), array_agg(distinct s.game_uid) into n, uids from s;

  -- there is one gorilla: it is where it was seen last
  update lastwar.member_squads o set gorilla = false
  where o.game_uid = any(uids) and o.gorilla and exists (select 1 from lastwar.member_squads g where g.game_uid = o.game_uid and g.gorilla
    and (g.seen_at, g.squad_no) > (o.seen_at, o.squad_no));

  with g as (
    select l.member_id, to_char(s.power / 1000000.0, 'FM999990.00') || ' m' as t1, lastwar.squad_type(s.heroes) as type
    from lastwar.member_squads s join lastwar.member_links l using (game_uid) where s.gorilla and s.game_uid = any(uids)),
  old as (select m.id, m.name, m.t1, m.type from public.alliance_members m join g on g.member_id = m.id),
  u as (
    update public.alliance_members m set t1 = g.t1, type = case when g.type = 'mixed' then m.type else g.type end
    from g where m.id = g.member_id and (m.t1, m.type) is distinct from (g.t1, case when g.type = 'mixed' then m.type else g.type end)
    returning m.id, m.t1, m.type)
  select coalesce(jsonb_agg(jsonb_build_object('name', old.name, 'from', concat_ws(' ', old.t1, old.type), 'to', concat_ws(' ', u.t1, u.type))), '[]'::jsonb)
  into out from u join old using (id);
  return jsonb_build_object('saved', n, 't1', out);
end $$;

-- For the profile on the website. R4s only: it shows who to hit, and with what.
create or replace function public.member_squads(p_member uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.is_editor() then raise exception 'Only R4s can see squads' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('no', s.squad_no, 'power', s.power, 'type', lastwar.squad_type(s.heroes),
                                                       'gorilla', s.gorilla, 'at', s.seen_at) order by s.power desc), '[]'::jsonb)
          from lastwar.member_squads s join lastwar.member_links l using (game_uid) where l.member_id = p_member);
end $$;

revoke all on function lastwar.squad_type(int[]) from public, anon, authenticated;
revoke all on function lastwar.save_squads(jsonb) from public, anon, authenticated;
revoke all on function public.member_squads(uuid) from public, anon;
grant execute on function public.member_squads(uuid) to authenticated;
commit;
select 'done' as result, (select count(*) from lastwar.member_squads) as squads;
