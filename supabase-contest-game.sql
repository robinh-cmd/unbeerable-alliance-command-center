-- The contest takes its scores from the game sync instead of Discord screenshots (Robin, 2 Jan 2027).
-- No Google Vision any more, so nothing that can cost money. Run once in Supabase, safe to run again.
-- After running supabase-contest.sql again, run this one after it.
--   * lastwar.vs_day_scores (net_sync.py) has the exact points of everyone in the alliance per VS day. A day counts
--     once it was read at most 15 minutes before its end (02:00 UTC); the sync runs 5 minutes before it, and the
--     next run reads the final points again.
--   * push or eco: a rule saved on the Competition page wins, then the line in Discord #reezor-contest (text only, read
--     by the Edge Function contest-sync), then the day's choice in Today's Schedule. No rule yet = only the minimum counts.
--   * Friday and Saturday are neutral: no push or eco and no maximum, whatever is written, only the minimum.
--   * Players are followed by their game id, so a changed name follows too.
begin;
-- a copy of how it was, in case we want to go back
create table if not exists lastwar.contest_before_game as
  select now() as saved_at, (select jsonb_agg(x) from public.contest_players x) as players, (select jsonb_agg(x) from public.contest_days x) as days,
         (select jsonb_agg(x) from public.contest_scores x) as scores, (select jsonb_agg(x) from public.contest_unmatched x) as unmatched;
alter table lastwar.contest_before_game enable row level security;
alter table public.contest_players add column if not exists game_uid text;
create unique index if not exists contest_players_uid on public.contest_players (round_id, game_uid);
alter table public.contest_days add column if not exists from_game boolean not null default false;

create or replace function public.contest_standings(p_round bigint)
returns table (player_id bigint, name text, status text, out_day date, out_points bigint,
               out_limit bigint, out_reason text, days_ok int, days_missing int, missing_days date[],
               last_day date, last_points bigint, note text)
language sql stable security invoker set search_path = '' as $$
  with r as (select * from public.contest_rounds where id = p_round),
  d as (
    select cd.day, cd.mode, cd.source, cd.complete, cd.from_game,
           -- Friday and Saturday are neutral: never a maximum, only the minimum (Robin, 2 Jan 2027)
           case when extract(dow from cd.day) in (5, 6) then null
                when cd.mode = 'eco' then coalesce(cd.cap, r.eco_cap) else cd.cap end as cap,
           r.min_points
    from public.contest_days cd, r
    where cd.round_id = p_round and cd.day between r.start_date and r.end_date
      and extract(dow from cd.day) <> 0
      and (cd.source = 'manual' or coalesce(cd.rows_read, 0) > 0)   -- a day counts once its pictures are read
  ),
  grid as (
    select p.id as player_id, p.name, d.day, d.source, d.complete, d.from_game, d.cap, d.min_points, s.points,
           exists (select 1 from public.contest_exceptions e where e.round_id = p_round and e.day = d.day and e.player_id = p.id) as excused
    from public.contest_players p cross join d
    left join public.contest_scores s on s.round_id = p_round and s.day = d.day and s.player_id = p.id
    where p.round_id = p_round
  ),
  judged as (
    select g.*,
           case when g.excused then 'ok'
                -- the game's list has everyone in the alliance: not on it = probably left, an R4 decides
                when g.points is null and g.from_game then 'missing'
                -- not on the pictures: the R4 only posts the top and the bottom of the list,
                -- so the player scored between the limits (days checked by hand: outs are overrides).
                -- contest_days.gaps lists ranks the pictures do not show.
                when g.points is null then 'ok'
                when g.points < g.min_points then 'low'
                when g.cap is not null and g.points > g.cap then 'high'
                else 'ok' end as verdict
    from grid g
  ),
  firstfail as (
    select distinct on (j.player_id) j.player_id, j.day, j.points, j.verdict, j.cap, j.min_points
    from judged j where j.verdict in ('low', 'high')
    order by j.player_id, j.day
  ),
  per as (
    select p.id as player_id, p.name,
           o.status as o_status, o.out_day as o_day, o.note as o_note,
           f.day as f_day, f.points as f_points, f.verdict as f_verdict, f.cap as f_cap, f.min_points as f_min,
           (select count(*) from judged j where j.player_id = p.id and j.verdict = 'ok'
              and j.day < coalesce(case when o.status = 'out' then o.out_day end, f.day, 'infinity'))::int as days_ok,
           array(select j.day from judged j where j.player_id = p.id and j.verdict = 'missing'
                   and j.day < coalesce(case when o.status = 'out' then o.out_day end, f.day, 'infinity') order by j.day) as missing,
           (select s.day from public.contest_scores s where s.round_id = p_round and s.player_id = p.id order by s.day desc limit 1) as last_day,
           (select s.points from public.contest_scores s where s.round_id = p_round and s.player_id = p.id order by s.day desc limit 1) as last_points
    from public.contest_players p
    left join public.contest_overrides o on o.round_id = p_round and o.player_id = p.id
    left join firstfail f on f.player_id = p.id
    where p.round_id = p_round
  )
  select player_id, name,
         case when o_status = 'out' then 'out'
              when o_status = 'in' then 'in'
              when f_day is not null then 'out'
              when cardinality(missing) > 0 then 'check'
              else 'in' end,
         case when o_status = 'out' then o_day when o_status = 'in' then null else f_day end,
         case when o_status is null then f_points end,
         case when o_status is null then case f_verdict when 'high' then f_cap when 'low' then f_min end end,
         case when o_status = 'out' then coalesce(o_note, 'Out')
              when o_status is null and f_verdict = 'high' then 'over'
              when o_status is null and f_verdict = 'low' then 'under' end,
         days_ok, cardinality(missing), missing, last_day, last_points,
         case when o_status = 'in' then o_note end
  from per
  order by (case when o_status = 'out' or (o_status is null and f_day is not null) then 1 else 0 end),
           (case when o_status = 'out' then o_day when o_status = 'in' then null else f_day end) desc nulls first,
           lower(name);
$$;
grant execute on function public.contest_standings(bigint) to anon, authenticated;

create or replace function public.contest_from_game()
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare r public.contest_rounds; d record; e public.contest_days; g record; c jsonb; v_mode text; v_cap bigint; v_source text; n int; v_seen timestamptz; days jsonb := '[]';
begin
  perform pg_advisory_xact_lock(7203);
  for r in select * from public.contest_rounds where end_date >= (now() at time zone 'UTC')::date - 14 loop
    -- a new round: everyone in the alliance on the first day takes part
    if not exists (select 1 from public.contest_players where round_id = r.id) then
      insert into public.contest_players (round_id, name, game_uid)
      select distinct on (m.name) r.id, m.name, v.game_uid from lastwar.vs_day_scores v join lastwar.member_links l using (game_uid)
      join public.alliance_members m on m.id = l.member_id
      where v.vs_date = r.start_date and v.seen_at >= (v.vs_date + 1 + time '01:45') at time zone 'UTC'
      on conflict do nothing;
    end if;
    update public.contest_players p set game_uid = l.game_uid
    from public.alliance_members m join lastwar.member_links l on l.member_id = m.id
    where p.round_id = r.id and p.game_uid is null and lower(m.name) = lower(p.name)
      and not exists (select 1 from public.contest_players o where o.round_id = r.id and o.game_uid = l.game_uid);
    -- shown under the name in the game
    update public.contest_players p set name = m.name
    from lastwar.member_links l join public.alliance_members m on m.id = l.member_id
    where p.round_id = r.id and p.game_uid = l.game_uid and p.name <> m.name
      and not exists (select 1 from public.contest_players o where o.round_id = r.id and o.name = m.name);

    for d in select v.vs_date as day, count(*)::int as n, max(v.seen_at) as seen from lastwar.vs_day_scores v join lastwar.member_links l using (game_uid)
             where v.vs_date between r.start_date and r.end_date and extract(dow from v.vs_date) <> 0
               and v.seen_at >= (v.vs_date + 1 + time '01:45') at time zone 'UTC'
             group by 1 having count(*) >= 50 order by 1 loop
      select * into e from public.contest_days where round_id = r.id and day = d.day;
      -- days checked by hand or read from Discord stay as they were (set from_game = true on such a day to take the game's scores)
      if found and (e.source = 'manual' or (e.source = 'discord' and not e.from_game)) then continue; end if;
      select x.choices -> 'vs_day' into c from public.daily_choices x where x.day = d.day;
      select m.mode, m.cap into g from public.contest_messages m where m.round_id = r.id and m.day = d.day and m.status = 'ok' and (m.mode is not null or m.cap is not null)
        order by m.posted_at desc limit 1;
      if e.source = 'editor' then v_mode := e.mode; v_cap := e.cap; v_source := 'editor';
      elsif g.mode is not null or g.cap is not null then v_mode := g.mode; v_cap := g.cap; v_source := 'game';
      elsif c ->> 'mode' in ('push', 'save') then
        v_mode := case c ->> 'mode' when 'save' then 'eco' else 'push' end; v_cap := round((c ->> 'max')::numeric * 1000000)::bigint; v_source := 'game';
      elsif e.source = 'discord' then v_mode := e.mode; v_cap := e.cap; v_source := 'discord';
      else v_mode := null; v_cap := null; v_source := 'game'; end if;
      insert into public.contest_days as t (round_id, day, mode, cap, source, rows_read, ranks_seen, complete, gaps, from_game)
      values (r.id, d.day, v_mode, v_cap, v_source, d.n, d.n, true, null, true)
      on conflict (round_id, day) do update set mode = excluded.mode, cap = excluded.cap, source = excluded.source, rows_read = excluded.rows_read,
        ranks_seen = excluded.ranks_seen, complete = true, gaps = null, from_game = true, updated_at = now()
      where (t.mode, t.cap, t.source, t.rows_read, t.from_game) is distinct from (excluded.mode, excluded.cap, excluded.source, excluded.rows_read, true);

      with s as (select v.game_uid, v.name, v.points, rank() over (order by v.points desc)::int as rank
                 from lastwar.vs_day_scores v join lastwar.member_links l using (game_uid) where v.vs_date = d.day
                   and v.seen_at >= (v.vs_date + 1 + time '01:45') at time zone 'UTC'),
      gone as (delete from public.contest_scores t where t.round_id = r.id and t.day = d.day and not t.edited
                 and not exists (select 1 from s join public.contest_players p on p.round_id = r.id and p.game_uid = s.game_uid where p.id = t.player_id)),
      put as (insert into public.contest_scores as t (round_id, day, player_id, rank, points, raw_name, suspect)
              select r.id, d.day, p.id, s.rank, s.points, s.name, false from s join public.contest_players p on p.round_id = r.id and p.game_uid = s.game_uid
              on conflict (round_id, day, player_id) do update set rank = excluded.rank, points = excluded.points, raw_name = excluded.raw_name, suspect = false, updated_at = now()
              where not t.edited and (t.rank, t.points, t.suspect) is distinct from (excluded.rank, excluded.points, false) returning 1)
      select count(*) into n from put;
      delete from public.contest_unmatched where round_id = r.id and day = d.day;
      if n > 0 then days := days || jsonb_build_object('day', d.day, 'changed', n); end if;
      v_seen := greatest(v_seen, d.seen);
    end loop;
  end loop;
  update public.contest_sync set last_ok = v_seen where id = 1 and v_seen is not null and last_ok is distinct from v_seen;
  return jsonb_build_object('changed', days);
end $$;
revoke all on function public.contest_from_game() from public, anon, authenticated;

-- the button on the page
drop function if exists public.contest_sync_now();
create function public.contest_sync_now() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_editor() then raise exception 'Log in as an editor to make changes.'; end if;
  return public.contest_from_game();
end $$;
revoke all on function public.contest_sync_now() from public, anon;
grant execute on function public.contest_sync_now() to authenticated;

-- players whose name in the contest is written differently than in the game (found by equal points, 1 Jan 2027)
update public.contest_players p set game_uid = l.game_uid
from (values ('Dråks', 'Drâks'), ('Manu', 'Mαɳυ'), ('DONKA', 'ᗪOᑎKᗩ'), ('Whales', 'ᏇʜαƖɛꞩ'), ('DE∽TROYER', 'ᗪEᔕTᖇOYᗴᖇ'), ('Joñto', 'Joṅto'),
             ('LuluButt', 'LuluNala'), ('Maria CL', 'Maria CL ʚїɞ'), ('ElPatron', 'ᗢ ElPatron ᗢ'), ('Fǎb', 'Făɓ'), ('Miltfeli', 'Tohottohandle'),
             ('AsTr0', 'AsTrO'), ('Pøsεįðøŋ', 'Pøşɛįðøŋ'), ('TheGreatBroly', 'ThęGręãtBrøly')) x(old, new)
join public.alliance_members m on m.name = x.new join lastwar.member_links l on l.member_id = m.id
where p.round_id = 1 and p.name = x.old and p.game_uid is null;

-- every 5 minutes: our own database, and a minute before it the text in Discord
select cron.unschedule(jobid) from cron.job where jobname in ('contest-sync', 'contest-from-game', 'contest-discord-text');
select cron.schedule('contest-discord-text', '4-59/5 * * * *', $$
  select net.http_post(url := 'https://dznwbouaslgmdzfjglcm.supabase.co/functions/v1/contest-sync',
                       body := '{}'::jsonb, headers := '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds := 30000)
$$);
select cron.schedule('contest-from-game', '*/5 * * * *', 'select public.contest_from_game()');
select public.contest_from_game();
notify pgrst, 'reload schema';
commit;
