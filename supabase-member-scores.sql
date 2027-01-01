-- Donations and VS scores on the website, open to every visitor (Robin, 1 Jan 2027).
-- The fast sync (lw_sync/net_sync.py) fills lastwar.donations and lastwar.vs_day_scores; the website can't read
-- that schema. These two functions are the only way in: read only, and only our own members.
-- Run once in Supabase: SQL Editor > New query > paste everything > Run. Changes no data. Safe to run again.
begin;

-- One week for all active members. p_week = the Monday, null = the newest week with scores.
create or replace function public.member_scores(p_week date default null)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare w date; all_weeks jsonb;
begin
  select coalesce(jsonb_agg(x.m order by x.m desc), '[]'::jsonb), coalesce(p_week, max(x.m)) into all_weeks, w from (
    select date_trunc('week', d.game_day)::date as m from lastwar.donations d
    union select date_trunc('week', v.vs_date)::date from lastwar.vs_day_scores v) x;
  w := date_trunc('week', w)::date;
  return jsonb_build_object('weeks', all_weeks, 'week', w,
    'updated', greatest((select max(d.updated_at) from lastwar.donations d where d.game_day between w and w + 6),
                        (select max(v.seen_at) from lastwar.vs_day_scores v where v.vs_date between w and w + 6)),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'don', d.total, 'don_days', coalesce(d.days, '{}'::jsonb),
                                                          'vs', v.total, 'vs_days', coalesce(v.days, '{}'::jsonb))), '[]'::jsonb)
      from public.alliance_members m
      join lastwar.member_links l on l.member_id = m.id
      left join lateral (select max(x.week_points) as total, jsonb_object_agg(x.game_day, x.points) as days
                         from lastwar.donations x where x.game_uid = l.game_uid and x.game_day between w and w + 6) d on true
      left join lateral (select sum(x.points) as total, jsonb_object_agg(x.vs_date, x.points) as days
                         from lastwar.vs_day_scores x where x.game_uid = l.game_uid and x.vs_date between w and w + 6) v on true
      where m.active));
end $$;

-- One member, the latest 12 weeks: totals and places among the members who are active now.
create or replace function public.member_score_weeks(p_member uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  return (
    with who as (select l.game_uid, m.id from lastwar.member_links l join public.alliance_members m on m.id = l.member_id where m.active or m.id = p_member),
    don as (select w.id, date_trunc('week', d.game_day)::date as week, max(d.week_points)::bigint as n
            from lastwar.donations d join who w using (game_uid) where d.game_day >= current_date - 90 group by 1, 2),
    vs as (select w.id, date_trunc('week', v.vs_date)::date as week, sum(v.points)::bigint as n
           from lastwar.vs_day_scores v join who w using (game_uid) where v.vs_date >= current_date - 90 group by 1, 2),
    ranked as (select 'don' as what, id, week, n, rank() over (partition by week order by n desc) as place, count(*) over (partition by week) as of from don
               union all select 'vs', id, week, n, rank() over (partition by week order by n desc), count(*) over (partition by week) from vs)
    select coalesce(jsonb_agg(jsonb_build_object('what', r.what, 'week', r.week, 'n', r.n, 'place', r.place, 'of', r.of) order by r.week desc), '[]'::jsonb)
    from ranked r where r.id = p_member);
end $$;

revoke all on function public.member_scores(date) from public, anon;
revoke all on function public.member_score_weeks(uuid) from public, anon;
grant execute on function public.member_scores(date) to authenticated;
grant execute on function public.member_score_weeks(uuid) to authenticated;
commit;
