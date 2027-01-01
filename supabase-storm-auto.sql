-- Desert Storm: each team's strategy goes to the Strategy channel by itself, 3 hours before its battle, without tags.
-- The text is the template "Desert Storm · Discord" on Settings. Run once in Supabase, safe to run again.
-- Needs supabase-storm-posts.sql, supabase-event-reminders.sql and supabase-schedule-days.sql.
-- If supabase-message-templates.sql, supabase-discord-posts.sql or the first schedule script is run again, run this one after it.
-- This script posts nothing. The squads follow the same rules as app.js (dsSquads, dsBalanceSquads, dsMailPlan): keep them equal.
begin;

alter table discord_notify.settings add column if not exists storm_on boolean not null default true;
alter table discord_notify.settings add column if not exists storm_hours int not null default 3 check (storm_hours between 1 and 12);

-- ---------------------------------------------------------------- one more template
alter table public.message_templates drop constraint if exists message_templates_key_check;
alter table public.message_templates add constraint message_templates_key_check
  check (key in ('train', 'train_discord', 'daily', 'daily_discord', 'ds_mail', 'ds_discord'));

create or replace function public.save_message_template(p_key text, p_body text, p_seen timestamptz)
returns timestamptz
language plpgsql security definer
set search_path = ''
as $$
declare v_now timestamptz; v_new timestamptz := clock_timestamp();
begin
  if not public.is_editor() then raise exception 'Log in as an editor to make changes.'; end if;
  if p_key is null or p_key not in ('train', 'train_discord', 'daily', 'daily_discord', 'ds_mail', 'ds_discord') then raise exception 'Unknown template.'; end if;
  if p_body is not null and btrim(p_body, E' \n\t\r') = '' then raise exception 'The text is empty.'; end if;
  if char_length(p_body) > 8000 then raise exception 'The text is too long.'; end if;
  lock table public.message_templates in share row exclusive mode;
  select updated_at into v_now from public.message_templates where key = p_key;
  if v_now is distinct from p_seen then raise exception 'Someone else changed this text in the meantime.'; end if;
  if p_body is null then
    delete from public.message_templates where key = p_key;
    return null;
  end if;
  insert into public.message_templates as t (key, body, updated_at, updated_by) values (p_key, p_body, v_new, auth.uid())
    on conflict (key) do update set body = excluded.body, updated_at = excluded.updated_at, updated_by = excluded.updated_by;
  return v_new;
end $$;

-- ---------------------------------------------------------------- the squads
-- app.js parseTHP
create or replace function discord_notify.thp(v text) returns numeric
language plpgsql immutable as $$
declare n numeric;
begin
  begin n := nullif(regexp_replace(coalesce(v, ''), '[^0-9.+-]', '', 'g'), '')::numeric; exception when others then return 0; end;
  return case when n is null then 0 when n < 1000000 then n * 1000000 else n end;
end $$;

-- starters of a team with their squad (0-4) and their place in it
create or replace function discord_notify.storm_squads(r jsonb, team text)
returns table (squad int, place int, name text, thp numeric)
language plpgsql volatile as $$
declare
  names text[]; t numeric[]; own jsonb; sq int[]; n int; median numeric; k int;
  cap int[]; cnt int[] := array[0,0,0,0,0]; tot numeric[] := array[0,0,0,0,0]; best int; i int; j int; a int; b int; d numeric; better boolean; pass int := 0;
  la int[]; lb int[]; x int; late int[] := '{}';
begin
  select array_agg(s.nm order by s.v desc, s.nm collate "und-x-icu"), array_agg(s.v order by s.v desc, s.nm collate "und-x-icu")
    into names, t
    from (select p.nm, coalesce(nullif(discord_notify.thp(r->team->'thp'->>p.nm), 0),
                 (select discord_notify.thp(m.power::text) from public.alliance_members m where lower(m.name) = lower(p.nm) limit 1), 0) as v
            from jsonb_array_elements_text(r->team->'starters') p(nm) where p.nm <> '') s;
  n := coalesce(array_length(names, 1), 0);
  if n = 0 then return; end if;
  select (array_agg(u order by u))[(count(*) / 2)::int + 1] into median from unnest(t) u where u > 0;
  for i in 1 .. n loop if t[i] = 0 then t[i] := coalesce(median, 0); end if; end loop;
  -- with the unknown ones filled in, the order is made again
  select array_agg(z.nm order by z.v desc, z.nm collate "und-x-icu"), array_agg(z.v order by z.v desc, z.nm collate "und-x-icu")
    into names, t from unnest(names, t) z(nm, v);
  sq := array_fill(null::int, array[n]);
  own := r->'plan'->team;

  if jsonb_typeof(own) = 'object' and exists (select 1 from unnest(names) q(nm) where own->>q.nm ~ '^[0-4]$') then
    -- the squads an R4 made; who came later goes to the smallest and then the weakest squad
    for i in 1 .. n loop
      if own->>names[i] ~ '^[0-4]$' then
        k := (own->>names[i])::int + 1; sq[i] := k; cnt[k] := cnt[k] + 1; tot[k] := tot[k] + t[i];
      else late := late || i; end if;
    end loop;
    foreach i in array late loop
      best := 1;
      for k in 2 .. 5 loop if (cnt[k], tot[k]) < (cnt[best], tot[best]) then best := k; end if; end loop;
      sq[i] := best; cnt[best] := cnt[best] + 1; tot[best] := tot[best] + t[i];
    end loop;
  else
    cap := array(select n / 5 + case when g < n % 5 then 1 else 0 end from generate_series(0, 4) g);
    for i in 1 .. n loop
      best := 0;
      for k in 1 .. 5 loop if cnt[k] < cap[k] and (best = 0 or tot[k] < tot[best]) then best := k; end if; end loop;
      sq[i] := best; cnt[best] := cnt[best] + 1; tot[best] := tot[best] + t[i];
    end loop;
    -- swap two players as long as that makes two squads more equal; la and lb keep the order of app.js
    create temp table if not exists storm_order (k int, pos int, i int) on commit drop;
    delete from storm_order;
    insert into storm_order select sq[g], row_number() over (partition by sq[g] order by g), g from generate_series(1, n) g;
    better := true;
    while better and pass < 100 loop
      better := false; pass := pass + 1;
      for a in 1 .. 4 loop for b in a + 1 .. 5 loop
        la := array(select o.i from storm_order o where o.k = a order by o.pos); lb := array(select o.i from storm_order o where o.k = b order by o.pos);
        for i in 1 .. coalesce(array_length(la, 1), 0) loop for j in 1 .. coalesce(array_length(lb, 1), 0) loop
          d := t[la[i]] - t[lb[j]];
          if d <> 0 and abs(tot[a] - tot[b] - 2 * d) < abs(tot[a] - tot[b]) - 1 then
            x := la[i]; la[i] := lb[j]; lb[j] := x; tot[a] := tot[a] - d; tot[b] := tot[b] + d; better := true;
          end if;
        end loop; end loop;
        update storm_order o set i = la[o.pos] where o.k = a; update storm_order o set i = lb[o.pos] where o.k = b;
      end loop; end loop;
    end loop;
    for k, i in select o.k, o.i from storm_order o loop sq[i] := k; end loop;
  end if;
  return query select sq[g] - 1, (row_number() over (partition by sq[g] order by g))::int, names[g], t[g] from generate_series(1, n) g;
end $$;

-- the finished text, or null when the team has no starters
create or replace function discord_notify.storm_text(r jsonb, team text) returns text
language plpgsql volatile as $$
declare f jsonb := '{}'; body text; k text; subs text[]; part text; i int;
begin
  create temp table if not exists storm_plan (squad int, place int, name text, thp numeric) on commit drop;
  delete from storm_plan;
  insert into storm_plan select * from discord_notify.storm_squads(r, team);
  if not exists (select 1 from storm_plan) then return null; end if;
  for i in 0 .. 4 loop
    select string_agg(regexp_replace(p.name, '([\\_~`|*])', '\\\1', 'g'), ' • ' order by p.place) into part from storm_plan p where p.squad = i;
    f := f || jsonb_build_object('squad_' || (i + 1), part);
  end loop;
  for i in 1 .. 2 loop
    select string_agg(regexp_replace(p.name, '([\\_~`|*])', '\\\1', 'g'), ' • ' order by p.place) into part
      from storm_plan p where p.squad = 1 and ((p.place - 1) % 4 in (0, 3)) = (i = 1);
    f := f || jsonb_build_object('hospital_' || i, part);
  end loop;
  select array_agg(regexp_replace(s.nm, '([\\_~`|*])', '\\\1', 'g') order by s.o) into subs from jsonb_array_elements_text(r->team->'subs') with ordinality s(nm, o) where s.nm <> '';
  f := f || jsonb_build_object('team', 'TEAM ' || upper(team), 'substitutes', coalesce(array_to_string(subs, ' • '), '—'), 'substitute_count', coalesce(array_length(subs, 1), 0)::text);
  body := discord_notify.template_body('ds_discord', $tpl$🔥 **WEEKLY BATTLE PLAN – {team}**

🔴 **SQUAD 1 – SUPPORT & NUCLEAR SILO**
{squad_1}
* Support teammates against stronger opponents.
* Capture the Nuclear Silo when it opens.
* Reinforce contested buildings.
* Prioritize urgent backup requests.

🏥 **SQUAD 2 – HOSPITALS**
Hospital 1: {hospital_1}
Hospital 2: {hospital_2}
* Secure and defend assigned hospitals.
* Capture Hospitals 3 and 4 when available.
* Request reinforcements immediately if attacked.

🔬 **SQUAD 3.1 – SCIENCE HUB**
{squad_3}
* Secure the Science Hub early.
* Maintain control throughout the battle.
* Call for support when attacked.
* Never leave the building undefended.

🛢️ **SQUAD 3.2 – REFINERIES**
{squad_4}
* Capture Refineries 1 and 2.
* Always maintain control of at least ONE refinery.
* Coordinate defense and reinforcements.

🏭 **SQUAD 3.3 – BUFFS & SUPPORT**
{squad_5}
* START: Capture Info Center.
* NEXT: Support teammates at contested buildings.
* LATER: Secure Arsenal and Mercenary Factory buffs.
* Prevent enemies from holding valuable buffs.

🟡 **SUBSTITUTES ({substitute_count})**
{substitutes}

Substitute instructions:

1. Check alliance chat before teleporting.
2. Replace unavailable starters when requested.
3. Reinforce squads needing backup.
4. Help defend or capture contested buildings.
5. Capture empty buildings when support is not needed.

📢 **IMPORTANT BATTLE RULES**

COMMUNICATE – Request backup early.

FOCUS ON POINTS – Buildings win battles, not unnecessary fights.

STAY FLEXIBLE – Help other squads when needed.

FINAL 5 MINUTES – If many points are stacked, EVERYONE teleport in and fight for control!

🔥 **{team} – LET’S WIN THIS DS!** ⚔️$tpl$);
  for k in select e.key from jsonb_each(f) e where e.value = 'null'::jsonb loop      -- nobody there: the whole line goes
    body := regexp_replace(body, '^[^\n]*\{' || k || '\}[^\n]*(\n\n?|$)', '', 'gn');
  end loop;
  return discord_notify.fill_template(body, f);
end $$;

-- ---------------------------------------------------------------- when
-- start of a team's battle on a day: the schedule of that day, edited or automatic (Friday 12h and 21h CET). Null = no battle.
create or replace function discord_notify.storm_time(d date, team text) returns text
language plpgsql stable as $$
declare saved jsonb;
begin
  select s.events into saved from public.schedule_days s where s.day = d;
  if saved is not null then return (select min(e->>'time') from jsonb_array_elements(saved) e where e->>'kind' = 'desert_' || team); end if;
  return case when extract(isodow from d) = 5 then case team when 'a' then '12:00' else '21:00' end end;
end $$;

-- called every 5 minutes by tick(). Posts a team once. A team that is not ready yet is tried again until its battle starts.
create or replace function discord_notify.storm_auto(p_now timestamptz default now()) returns text
language plpgsql as $$
declare s discord_notify.settings; r jsonb; d date; team text; tm text; at timestamptz; k text; txt text; url text; req bigint; done text[] := '{}'; old record; tries int;
begin
  select * into s from discord_notify.settings where id = 1;
  if not s.storm_on then return ''; end if;
  select roster_data into r from public.desert_storm_roster where slot = 'current';
  for d, team in select (p_now at time zone 'UTC')::date + g, x from generate_series(0, 1) g, unnest(array['a', 'b']) x order by 1, 2 loop
    tm := discord_notify.storm_time(d, team);
    if tm is null then continue; end if;
    at := d::timestamp at time zone 'UTC' + tm::time - interval '1 hour';             -- "CET" here is always UTC+1
    if p_now < at - make_interval(hours => s.storm_hours) or p_now >= at then continue; end if;
    if r->>'event' is distinct from d::text or coalesce((r->>'draft')::boolean, false) then continue; end if;
    k := 'storm:ds:' || d || ':' || team; tries := 0;
    select l.info, l.request_id, h.status_code into old from discord_notify.sent_log l left join net._http_response h on h.id = l.request_id where l.key = k;
    if found then
      -- posted already, by itself or with the button. Only when Discord clearly said no: again, at most 3 times.
      if old.info not like 'auto %' or old.status_code is null or old.status_code between 200 and 299 then continue; end if;
      tries := substr(old.info, 6)::int; if tries >= 3 then continue; end if;
    end if;
    txt := discord_notify.storm_text(r, team);
    if txt is null then continue; end if;
    select decrypted_secret into url from vault.decrypted_secrets where name = 'discord_strategy_webhook' limit 1;
    if url is null or url not like 'https://discord%.com/api/webhooks/%' then return ''; end if;
    -- the row comes first: two runs at the same time can never both send
    if tries = 0 then
      insert into discord_notify.sent_log (key, info) values (k, 'auto 1') on conflict do nothing;
      if not found then continue; end if;
    else
      update discord_notify.sent_log set info = 'auto ' || (tries + 1), request_id = null where key = k and request_id = old.request_id;
      if not found then continue; end if;
    end if;
    req := net.http_post(url := url, headers := '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds := 10000, body := jsonb_build_object(
      'content', '🌪️ **Desert Storm · Team ' || upper(team) || '** · ' || to_char(d, 'Dy FMDD Mon') || ', ' || discord_notify.event_times(tm),
      'allowed_mentions', '{"parse": []}'::jsonb,
      'embeds', jsonb_build_array(jsonb_build_object('description', left(txt, 4096), 'color', 15105570))));
    update discord_notify.sent_log set request_id = req, sent_at = now() where key = k;
    done := done || k;
  end loop;
  return array_to_string(done, ', ');
end $$;

-- tick(): one step more, the rest stays exactly as it is. A problem in this step never stops the other posts.
do $$
declare src text; b int;
begin
  select p.prosrc into src from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'discord_notify' and p.proname = 'tick';
  if strpos(src, 'storm_auto') = 0 then
    b := strpos(src, '  -- weekly train rotation');
    if b = 0 then raise exception 'Cancelled: tick() looks different than expected'; end if;
    src := left(src, b - 1) || $new$  -- Desert Storm strategy, some hours before each battle (storm_auto)
  begin
    k := discord_notify.storm_auto(p_now);
    if k <> '' then done := done || k; end if;
  exception when others then raise warning 'storm_auto: %', sqlerrm;
  end;

$new$ || substr(src, b);
    execute 'create or replace function discord_notify.tick(p_now timestamptz default now()) returns text language plpgsql as ' || quote_literal(src);
  end if;
end $$;

-- ---------------------------------------------------------------- Settings: on or off, and when
create or replace function public.discord_posts() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s discord_notify.settings;
begin
  if not public.is_editor() then raise exception 'Log in as an editor to see this.'; end if;
  select * into s from discord_notify.settings where id = 1;
  return jsonb_build_object(
    'enabled', s.enabled,
    'ping', btrim(s.ping),
    'daily', jsonb_build_object('on', s.daily_on, 'time_utc', to_char(s.daily_post_utc, 'HH24:MI'),
             'last', (select max(l.sent_at) from discord_notify.sent_log l where l.key like 'daily:%' and l.request_id is not null)),
    'reminders', jsonb_build_object('on', s.events_on, 'minutes', s.reminder_minutes,
             'last', (select max(r.sent_at) from discord_notify.event_reminders r where r.request_id is not null)),
    'train', jsonb_build_object('on', s.train_week_on,
             'last', (select max(l.sent_at) from discord_notify.sent_log l where l.key like 'train:%' and l.request_id is not null)),
    'storm', jsonb_build_object('on', s.storm_on, 'hours', s.storm_hours,
             'last', (select max(l.sent_at) from discord_notify.sent_log l where l.key like 'storm:ds:%' and l.request_id is not null)));
end $$;

create or replace function public.set_discord_post(p_key text, p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  a discord_notify.settings; b discord_notify.settings; skipped text[] := '{}';
  today date := (now() at time zone 'UTC')::date; now_t time := (now() at time zone 'UTC')::time;
  wk date := date_trunc('week', (now() at time zone 'UTC')::date)::date + 7; n int; h text;
begin
  if not public.is_editor() then raise exception 'Log in as an editor to make changes.'; end if;
  if p_on is null or p_key is null or p_key not in ('all', 'daily', 'reminders', 'train', 'storm') then raise exception 'Unknown post.'; end if;
  select * into a from discord_notify.settings where id = 1 for update;
  update discord_notify.settings set
    enabled       = case when p_key = 'all'       then p_on else enabled end,
    daily_on      = case when p_key = 'daily'     then p_on else daily_on end,
    events_on     = case when p_key = 'reminders' then p_on else events_on end,
    train_week_on = case when p_key = 'train'     then p_on else train_week_on end,
    storm_on      = case when p_key = 'storm'     then p_on else storm_on end
  where id = 1 returning * into b;

  -- the daily post just became active and its time has already started today: begin tomorrow
  if b.enabled and b.daily_on and not (a.enabled and a.daily_on)
     and now_t >= b.daily_post_utc and now_t < b.daily_post_utc + interval '4 hours'
     and not exists (select 1 from discord_notify.sent_log where key = 'daily:' || today) then
    insert into discord_notify.sent_log (key, info) values ('daily:' || today, 'skipped: turned on after the time') on conflict do nothing;
    skipped := skipped || 'daily'::text;
  end if;

  -- the train post just became active and next week is already made: remember it as seen (same hash as tick)
  if b.enabled and b.train_week_on and not (a.enabled and a.train_week_on) then
    select count(*), md5(string_agg(day_index || '/' || coalesce(train_no, 1) || '/' || role || '/' || member_name, ';' order by day_index, train_no, role))
      into n, h from public.train_rotation_history where week_start = wk;
    if n >= 14 and not exists (select 1 from discord_notify.sent_log where key = 'train:' || wk and info = h) then
      insert into discord_notify.sent_log (key, info) values ('train:' || wk, h) on conflict (key) do update set info = excluded.info;
      skipped := skipped || 'train'::text;
    end if;
  end if;
  return public.discord_posts() || jsonb_build_object('skipped', to_jsonb(skipped));
end $$;

-- the Desert Storm page also knows if the teams go out by themselves
create or replace function public.storm_posts() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_editor() then raise exception 'Log in as an editor to see this.'; end if;
  return jsonb_build_object(
    'ready', exists (select 1 from vault.decrypted_secrets where name = 'discord_strategy_webhook' and decrypted_secret like 'https://discord%.com/api/webhooks/%'),
    'on', coalesce((select s.enabled from discord_notify.settings s where s.id = 1), false),
    'auto', (select case when s.storm_on then s.storm_hours end from discord_notify.settings s where s.id = 1),
    'last', coalesce((select jsonb_object_agg(substr(l.key, 7), l.sent_at) from discord_notify.sent_log l where l.key like 'storm:%' and l.request_id is not null), '{}'::jsonb));
end $$;

revoke all on all functions in schema discord_notify from public;
revoke all on all functions in schema discord_notify from anon, authenticated;
commit;
select 'done' as result, (select prosrc like '%storm_auto%' and prosrc like '%remind_events%' and prosrc like '%post_train_week%' and prosrc like '%post_daily%'
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'discord_notify' and p.proname = 'tick') as tick_ok,
  (select storm_on from discord_notify.settings) as storm_on;
