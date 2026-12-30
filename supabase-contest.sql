-- =============================================================================
-- ReezOr's VS contest (Competition page) - tables, standings and the 5-minute job
--
-- How it works:
--   * An R4 posts the day's ranking screenshots in Discord #reezor-contest with a
--     line such as "Tuesday 29th eco 10m max", "Monday 28th Push" or "eco tue".
--   * Every 5 minutes pg_cron calls the Edge Function "contest-sync". It reads new or
--     edited messages with the bot "8EER Contest", reads the screenshots with Google
--     Cloud Vision and stores one score per player per day here.
--   * public.contest_standings(round) works out who is still in. The website's
--     Competition page shows it to everyone; editors can fix scores and names.
--
-- Rules (per round, editable in contest_rounds):
--   * at least min_points (7.2M) every VS day; exactly 7.2M passes
--   * eco days: at most the day's cap, or eco_cap (10M) when none is written
--   * push days: no maximum unless the message gives one ("push 15M")
--   * a day with no eco/push word counts as push (minimum only)
--   * an exception (e.g. told ReezOr about no internet) makes that day pass
--   * one broken day means out
--
-- Safe to re-run. Remove: select cron.unschedule('contest-sync'); then drop the tables.
-- =============================================================================

create extension if not exists pg_net;

create table if not exists public.contest_rounds (
  id          bigint generated always as identity primary key,
  name        text   not null,
  start_date  date   not null,
  end_date    date   not null,
  min_points  bigint not null default 7200000,
  eco_cap     bigint not null default 10000000,
  created_at  timestamptz not null default now(),
  check (end_date >= start_date)
);

create table if not exists public.contest_players (
  id        bigint generated always as identity primary key,
  round_id  bigint not null references public.contest_rounds on delete cascade,
  name      text   not null,
  unique (round_id, name)
);

-- other spellings / new names that point at a player (lower case, letters and digits only)
create table if not exists public.contest_aliases (
  round_id   bigint not null references public.contest_rounds on delete cascade,
  alias_norm text   not null,
  player_id  bigint not null references public.contest_players on delete cascade,
  primary key (round_id, alias_norm)
);

create table if not exists public.contest_days (
  round_id    bigint not null references public.contest_rounds on delete cascade,
  day         date   not null,
  mode        text   check (mode in ('eco', 'push')),
  cap         bigint,
  source      text   not null default 'discord',      -- 'discord', 'editor' (rule set on the website) or 'manual' (checked by hand)
  rows_read   int,
  ranks_seen  int,
  note        text,
  updated_at  timestamptz not null default now(),
  primary key (round_id, day)
);
-- complete: the screenshots reach past both limits; gaps: ranks that are not on the
-- pictures and could hide a broken rule (shown on the website so an R4 can add them)
alter table public.contest_days add column if not exists complete boolean not null default false;
alter table public.contest_days add column if not exists gaps text;

create table if not exists public.contest_scores (
  round_id   bigint not null references public.contest_rounds on delete cascade,
  day        date   not null,
  player_id  bigint not null references public.contest_players on delete cascade,
  rank       int,
  points     bigint not null,
  raw_name   text,
  suspect    boolean not null default false,  -- points out of order with the ranks around it
  edited     boolean not null default false,  -- set by an editor; the job never overwrites it
  updated_at timestamptz not null default now(),
  primary key (round_id, day, player_id)
);

-- rows the job read but could not match to a player
create table if not exists public.contest_unmatched (
  round_id  bigint not null references public.contest_rounds on delete cascade,
  day       date   not null,
  rank      int    not null,
  raw_name  text,
  points    bigint not null,
  primary key (round_id, day, rank)
);

create table if not exists public.contest_exceptions (
  round_id  bigint not null references public.contest_rounds on delete cascade,
  day       date   not null,
  player_id bigint not null references public.contest_players on delete cascade,
  note      text,
  primary key (round_id, day, player_id)
);

-- editor decision that wins over the scores ('out' with a day and reason, or 'in')
create table if not exists public.contest_overrides (
  round_id  bigint not null references public.contest_rounds on delete cascade,
  player_id bigint not null references public.contest_players on delete cascade,
  status    text   not null check (status in ('in', 'out')),
  out_day   date,
  note      text,
  primary key (round_id, player_id)
);

-- Discord messages the job has handled (rows = merged screenshot rows of that message)
create table if not exists public.contest_messages (
  id           text primary key,
  posted_at    timestamptz not null,
  edited_at    timestamptz,
  content      text,
  round_id     bigint references public.contest_rounds on delete set null,
  day          date,
  mode         text,
  cap          bigint,
  images       int not null default 0,
  rows         jsonb not null default '[]',
  status       text not null,          -- ok, no_day, no_round, error
  error        text,
  processed_at timestamptz not null default now()
);

create table if not exists public.contest_sync (
  id         int primary key default 1 check (id = 1),
  last_run   timestamptz,
  last_ok    timestamptz,
  last_error text
);
insert into public.contest_sync (id) values (1) on conflict do nothing;

-- ------------------------------------------------------------------ access
do $$
declare t text; p record;
begin
  foreach t in array array['contest_rounds','contest_players','contest_aliases','contest_days','contest_scores',
                           'contest_unmatched','contest_exceptions','contest_overrides','contest_messages','contest_sync'] loop
    execute format('alter table public.%I enable row level security', t);
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    -- names and scores are public (shown on the Competition page without a login)
    execute format('create policy site_read on public.%I for select to anon, authenticated using (true)', t);
    if t not in ('contest_messages', 'contest_sync') then
      execute format('create policy site_insert on public.%I for insert to authenticated with check (public.is_editor())', t);
      execute format('create policy site_update on public.%I for update to authenticated using (public.is_editor()) with check (public.is_editor())', t);
      execute format('create policy site_delete on public.%I for delete to authenticated using (public.is_editor())', t);
      execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    else
      execute format('grant select on public.%I to authenticated', t);
    end if;
    execute format('revoke insert, update, delete on public.%I from anon', t);
    execute format('grant select on public.%I to anon', t);
  end loop;
end $$;
grant usage, select on all sequences in schema public to authenticated;

-- ------------------------------------------------------------------ standings
create or replace function public.contest_standings(p_round bigint)
returns table (player_id bigint, name text, status text, out_day date, out_points bigint,
               out_limit bigint, out_reason text, days_ok int, days_missing int, missing_days date[],
               last_day date, last_points bigint, note text)
language sql stable security invoker set search_path = '' as $$
  with r as (select * from public.contest_rounds where id = p_round),
  d as (
    select cd.day, cd.mode, cd.source, cd.complete,
           case when cd.mode = 'eco' then coalesce(cd.cap, r.eco_cap) else cd.cap end as cap,
           r.min_points
    from public.contest_days cd, r
    where cd.round_id = p_round and cd.day between r.start_date and r.end_date
      and extract(dow from cd.day) <> 0
      and (cd.source = 'manual' or coalesce(cd.rows_read, 0) > 0)   -- a day counts once its pictures are read
  ),
  grid as (
    select p.id as player_id, p.name, d.day, d.source, d.complete, d.cap, d.min_points, s.points,
           exists (select 1 from public.contest_exceptions e where e.round_id = p_round and e.day = d.day and e.player_id = p.id) as excused
    from public.contest_players p cross join d
    left join public.contest_scores s on s.round_id = p_round and s.day = d.day and s.player_id = p.id
    where p.round_id = p_round
  ),
  judged as (
    select g.*,
           case when g.excused then 'ok'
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

-- Editor: a name the job could not match belongs to this player (remembered for later days)
-- p_alias: the name in the website's matching form (lower case, accents removed, letters and digits only)
drop function if exists public.contest_link_name(bigint, date, int, bigint);
create or replace function public.contest_link_name(p_round bigint, p_day date, p_rank int, p_player bigint, p_alias text)
returns void language plpgsql security definer set search_path = '' as $$
declare u public.contest_unmatched; n text := coalesce(p_alias, '');
begin
  if not public.is_editor() then raise exception 'Log in as an editor to make changes.'; end if;
  select * into u from public.contest_unmatched where round_id = p_round and day = p_day and rank = p_rank;
  if not found then raise exception 'That row is gone. Reload the page.'; end if;
  if n <> '' then
    insert into public.contest_aliases (round_id, alias_norm, player_id) values (p_round, n, p_player)
    on conflict (round_id, alias_norm) do update set player_id = excluded.player_id;
  end if;
  insert into public.contest_scores (round_id, day, player_id, rank, points, raw_name, edited)
  values (p_round, p_day, p_player, u.rank, u.points, u.raw_name, true)
  on conflict (round_id, day, player_id) do update set rank = excluded.rank, points = excluded.points,
    raw_name = excluded.raw_name, edited = true, updated_at = now();
  delete from public.contest_unmatched where round_id = p_round and day = p_day and rank = p_rank;
end $$;
revoke all on function public.contest_link_name(bigint, date, int, bigint, text) from public, anon;
grant execute on function public.contest_link_name(bigint, date, int, bigint, text) to authenticated;

-- Editor: read the Discord channel again now (the job also runs every 5 minutes)
create or replace function public.contest_sync_now() returns bigint
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_editor() then raise exception 'Log in as an editor to make changes.'; end if;
  return net.http_post(url := 'https://dznwbouaslgmdzfjglcm.supabase.co/functions/v1/contest-sync',
                       body := '{"force":true}'::jsonb,
                       headers := '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds := 120000);
end $$;
revoke all on function public.contest_sync_now() from public, anon;
grant execute on function public.contest_sync_now() to authenticated;

-- ------------------------------------------------------------------ the 5-minute job
select cron.unschedule(jobid) from cron.job where jobname = 'contest-sync';
select cron.schedule('contest-sync', '*/5 * * * *', $$
  select net.http_post(url := 'https://dznwbouaslgmdzfjglcm.supabase.co/functions/v1/contest-sync',
                       body := '{}'::jsonb, headers := '{"Content-Type": "application/json"}'::jsonb,
                       timeout_milliseconds := 120000)
$$);
