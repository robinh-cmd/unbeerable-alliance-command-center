-- The website shows members under their name in the game (Robin, 1 Jan 2027).
-- lastwar.use_game_names() is called by the fast sync (lw_sync/net_sync.py) after every save. It only looks at members
-- linked to a game id, because only that sync reads the names exactly. The website itself can't call it.
-- A new name goes everywhere the old one stood: train lists and weeks, Desert Storm and Canyon Storm teams, skipped
-- members and saved THP. Discord is told that the train list is still the same, so nothing is posted again.
-- Run once in Supabase: SQL Editor > New query > paste everything > Run. Changes no names by itself. Safe to run again.
begin;

-- the same sum as discord_notify.tick() and public.set_discord_post()
create or replace function lastwar.train_week_hash(p_week date) returns text
language sql stable set search_path = '' as $$
  select md5(string_agg(day_index || '/' || coalesce(train_no, 1) || '/' || role || '/' || member_name, ';' order by day_index, train_no, role))
  from public.train_rotation_history where week_start = p_week
$$;

create or replace function lastwar.use_game_names() returns jsonb
language plpgsql set search_path = '' as $$
declare
  x record; changed jsonb := '[]'; posted text[]; jo text; jn text; found_one boolean := true; saved boolean := false;
begin
  lock table public.alliance_members, public.train_list in share row exclusive mode;
  -- train weeks that Discord has exactly as they are now
  select coalesce(array_agg(l.key), '{}') into posted from discord_notify.sent_log l
    where l.key ~ '^train:\d{4}-\d\d-\d\d$' and l.info = lastwar.train_week_hash(substr(l.key, 7)::date);

  while found_one loop          -- again, because one change can free a name for someone else
    found_one := false;
    for x in select m.id, m.name as old, btrim(regexp_replace(m.game_name, '\s+', ' ', 'g')) as new
             from public.alliance_members m join lastwar.member_links l on l.member_id = m.id
             where m.active and m.game_name is not null order by m.name loop
      if x.new = x.old or x.new = '' or length(x.new) > 40 or strpos(x.new, chr(65533)) > 0
         or exists (select 1 from public.alliance_members o where o.id <> x.id and lower(o.name) = lower(x.new)) then continue; end if;
      if not saved then perform public.create_alliance_data_backup('pre_game_names'); saved := true; end if;

      update public.alliance_members set name = x.new where id = x.id;
      update public.train_list set name = x.new where member_id = x.id;
      update public.train_rotation_history set member_name = x.new where lower(member_name) = lower(x.old);
      jo := to_jsonb(x.old)::text; jn := to_jsonb(x.new)::text;
      update public.desert_storm_roster t set roster_data = replace(t.roster_data::text, jo, jn)::jsonb, updated_at = now()
        where position(jo in t.roster_data::text) > 0 and position(jn in t.roster_data::text) = 0;
      update public.canyon_storm_roster t set roster_data = replace(t.roster_data::text, jo, jn)::jsonb, updated_at = now()
        where position(jo in t.roster_data::text) > 0 and position(jn in t.roster_data::text) = 0;
      update public.desert_storm_skip_history t set skipped_members = replace(t.skipped_members::text, jo, jn)::jsonb
        where position(jo in t.skipped_members::text) > 0 and position(jn in t.skipped_members::text) = 0;
      update public.desert_storm_thp_observations t set member_name = x.new where t.member_name = x.old
        and not exists (select 1 from public.desert_storm_thp_observations o where o.event_date = t.event_date and o.member_name = x.new);
      update public.canyon_storm_thp_observations t set member_name = x.new where t.member_name = x.old
        and not exists (select 1 from public.canyon_storm_thp_observations o where o.event_date = t.event_date and o.member_name = x.new);
      changed := changed || jsonb_build_object('old', x.old, 'new', x.new);
      found_one := true;
    end loop;
  end loop;

  update discord_notify.sent_log l set info = lastwar.train_week_hash(substr(l.key, 7)::date) where l.key = any(posted);
  return changed;
end $$;

revoke all on function lastwar.train_week_hash(date) from public;
revoke all on function lastwar.use_game_names() from public;
commit;
