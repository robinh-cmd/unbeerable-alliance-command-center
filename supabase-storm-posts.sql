-- Desert Storm and Canyon Storm: an R4 posts a team with a button, to its own Discord channel (Strategy).
-- Run once in Supabase, safe to run again. Nothing is posted by this script, and nothing is ever posted by itself.
-- The webhook of the channel is NOT in this file. Store it once in the Vault:
--   select vault.create_secret('https://discord.com/api/webhooks/...', 'discord_strategy_webhook', 'Strategy channel');
-- Other channel later: select vault.update_secret((select id from vault.secrets where name = 'discord_strategy_webhook'), 'new address');
begin;

-- is the channel connected, and when was each team posted last
create or replace function public.storm_posts() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_editor() then raise exception 'Log in as an editor to see this.'; end if;
  return jsonb_build_object(
    'ready', exists (select 1 from vault.decrypted_secrets where name = 'discord_strategy_webhook' and decrypted_secret like 'https://discord%.com/api/webhooks/%'),
    'on', coalesce((select s.enabled from discord_notify.settings s where s.id = 1), false),
    'last', coalesce((select jsonb_object_agg(substr(l.key, 7), l.sent_at) from discord_notify.sent_log l where l.key like 'storm:%'), '{}'::jsonb));
end $$;

create or replace function public.post_storm(p_storm text, p_team text, p_day date, p_title text, p_text text, p_ping boolean default false) returns bigint
language plpgsql security definer set search_path = '' as $$
declare url text; req bigint; k text;
begin
  if not public.is_editor() then raise exception 'Log in as an editor to post.'; end if;
  if p_storm is null or p_storm not in ('ds', 'cs') or p_team is null or p_team not in ('a', 'b') or p_day is null then raise exception 'Unknown team.'; end if;
  if length(btrim(coalesce(p_text, ''))) = 0 then raise exception 'The message is empty.'; end if;
  if length(p_text) > 4096 then raise exception 'The message is too long for Discord: % of at most 4096 characters.', length(p_text); end if;
  if not coalesce((select s.enabled from discord_notify.settings s where s.id = 1), false) then raise exception 'Discord posts are turned off in Settings.'; end if;
  select decrypted_secret into url from vault.decrypted_secrets where name = 'discord_strategy_webhook' limit 1;
  if url is null or url not like 'https://discord%.com/api/webhooks/%' then raise exception 'The Strategy channel is not connected yet.'; end if;
  k := 'storm:' || p_storm || ':' || p_day || ':' || p_team;
  perform pg_advisory_xact_lock(hashtext(k));
  if exists (select 1 from discord_notify.sent_log where key = k and sent_at > now() - interval '30 seconds') then raise exception 'This team was posted a moment ago.'; end if;
  req := net.http_post(url := url, headers := '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds := 10000, body := jsonb_build_object(
    'content', left(case when p_ping then '@everyone ' else '' end || coalesce(p_title, ''), 2000),
    'allowed_mentions', jsonb_build_object('parse', case when p_ping then '["everyone"]'::jsonb else '[]'::jsonb end),
    'embeds', jsonb_build_array(jsonb_build_object('description', p_text, 'color', case p_storm when 'ds' then 15105570 else 3899126 end))));
  insert into discord_notify.sent_log (key, info, request_id, sent_at) values (k, auth.uid()::text, req, now())
    on conflict (key) do update set info = excluded.info, request_id = excluded.request_id, sent_at = excluded.sent_at;
  return req;
end $$;

-- did Discord take it: null = no answer yet
create or replace function public.storm_post_result(p_request bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if not public.is_editor() then raise exception 'Log in as an editor to see this.'; end if;
  if not exists (select 1 from discord_notify.sent_log where request_id = p_request and key like 'storm:%') then raise exception 'Unknown post.'; end if;
  select status_code, coalesce(timed_out, false) as timed_out, error_msg into r from net._http_response where id = p_request;
  if not found then return null; end if;
  if r.status_code between 200 and 299 then return '{"ok": true}'::jsonb; end if;
  delete from discord_notify.sent_log where request_id = p_request and key like 'storm:%';   -- not posted, so don't say it was
  return jsonb_build_object('ok', false, 'why', case when r.status_code in (401, 403, 404) then 'The connection to the channel does not work any more.' when r.status_code = 429 then 'Discord is busy. Try again in a minute.' when r.timed_out then 'Discord did not answer.' else 'Discord said no (' || coalesce(r.status_code::text, 'no answer') || ').' end);
end $$;

revoke all on function public.storm_posts() from public, anon;
revoke all on function public.post_storm(text, text, date, text, text, boolean) from public, anon;
revoke all on function public.storm_post_result(bigint) from public, anon;
grant execute on function public.storm_posts() to authenticated;
grant execute on function public.post_storm(text, text, date, text, text, boolean) to authenticated;
grant execute on function public.storm_post_result(bigint) to authenticated;
commit;
select 'done' as result, exists (select 1 from vault.decrypted_secrets where name = 'discord_strategy_webhook') as channel_connected;
