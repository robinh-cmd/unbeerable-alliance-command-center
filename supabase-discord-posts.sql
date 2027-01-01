-- Discord Posts page: R4s see and turn on/off what Discord gets by itself.
-- Run once in Supabase: SQL Editor > New query > paste everything > Run. Safe to run again.
-- Nothing is posted and no setting is changed by this script.
-- Turning a post on never sends something old: a daily post whose time has started today is skipped,
-- and a train list that is already made is not posted by itself.
begin;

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
             'last', (select max(l.sent_at) from discord_notify.sent_log l where l.key like 'train:%' and l.request_id is not null)));
end $$;

create or replace function public.set_discord_post(p_key text, p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  a discord_notify.settings; b discord_notify.settings; skipped text[] := '{}';
  today date := (now() at time zone 'UTC')::date; now_t time := (now() at time zone 'UTC')::time;
  wk date := date_trunc('week', (now() at time zone 'UTC')::date)::date + 7; n int; h text;
begin
  if not public.is_editor() then raise exception 'Log in as an editor to make changes.'; end if;
  if p_on is null or p_key is null or p_key not in ('all', 'daily', 'reminders', 'train') then raise exception 'Unknown post.'; end if;
  select * into a from discord_notify.settings where id = 1 for update;
  update discord_notify.settings set
    enabled       = case when p_key = 'all'       then p_on else enabled end,
    daily_on      = case when p_key = 'daily'     then p_on else daily_on end,
    events_on     = case when p_key = 'reminders' then p_on else events_on end,
    train_week_on = case when p_key = 'train'     then p_on else train_week_on end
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

revoke all on function public.discord_posts() from public, anon;
revoke all on function public.set_discord_post(text, boolean) from public, anon;
grant execute on function public.discord_posts() to authenticated;
grant execute on function public.set_discord_post(text, boolean) to authenticated;
commit;
select 'done' as result, enabled, daily_on, events_on, train_week_on from discord_notify.settings;
