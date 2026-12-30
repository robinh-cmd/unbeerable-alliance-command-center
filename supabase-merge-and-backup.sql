-- 1. Name change: merge_members(old, new) joins a member's old and new entry
-- 2. Backups now include the train lists and the member progress history
-- (If you run this again, run supabase-message-templates.sql afterwards: it adds the email templates to the backups.)
-- Run once in Supabase: SQL Editor > New query > paste everything > Run.  Safe to run again.

begin;

-- progress points are not written while a merge or a restore copies old values around
create or replace function public.log_member_progress()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_thp   bigint;
  v_kills bigint;
begin
  if coalesce(current_setting('app.skip_progress', true), '') = '1' then return null; end if;
  v_thp   := nullif(public.roster_power_value(new.power), 0)::bigint;
  v_kills := new.kills;
  if tg_op = 'UPDATE' then
    if v_thp is not distinct from nullif(public.roster_power_value(old.power), 0)::bigint then v_thp := null; end if;
    if v_kills is not distinct from old.kills then v_kills := null; end if;
  end if;
  if v_thp is not null or v_kills is not null then
    insert into public.member_progress_history as h (member_id, day, thp, kills)
    values (new.id, (now() at time zone 'Europe/Stockholm')::date, v_thp, v_kills)
    on conflict (member_id, day) do update
      set thp = coalesce(excluded.thp, h.thp), kills = coalesce(excluded.kills, h.kills), updated_at = now();
  end if;
  return null;
end $$;
revoke all on function public.log_member_progress() from public, anon, authenticated;

-- ---------------------------------------------------------------- backup
create or replace function public.create_alliance_data_backup(p_type text default 'daily')
returns bigint
language plpgsql security definer
set search_path to 'public'
as $$
declare v_id bigint; v_roster_count integer;
begin
  select count(*) into v_roster_count from public.alliance_members;
  insert into public.alliance_data_backups(backup_type, roster_count, snapshot)
  values (
    coalesce(nullif(btrim(p_type), ''), 'daily'),
    v_roster_count,
    jsonb_build_object(
      'version', 2,
      'created_at', now(),
      'alliance_members',          coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at) from public.alliance_members t), '[]'::jsonb),
      'train_rotation_state',      coalesce((select jsonb_agg(to_jsonb(t)) from public.train_rotation_state t), '[]'::jsonb),
      'train_rotation_history',    coalesce((select jsonb_agg(to_jsonb(t)) from public.train_rotation_history t), '[]'::jsonb),
      'versus_active_tournament',  coalesce((select jsonb_agg(to_jsonb(t)) from public.versus_active_tournament t), '[]'::jsonb),
      'versus_tournament_history', coalesce((select jsonb_agg(to_jsonb(t)) from public.versus_tournament_history t), '[]'::jsonb),
      'train_list',                coalesce((select jsonb_agg(to_jsonb(t) order by t.role, t.position) from public.train_list t), '[]'::jsonb),
      'member_progress_history',   coalesce((select jsonb_agg(to_jsonb(t) order by t.day, t.member_id) from public.member_progress_history t), '[]'::jsonb)
    )
  ) returning id into v_id;
  return v_id;
end $$;

create or replace function public.restore_alliance_data_backup(p_backup_id bigint)
returns void
language plpgsql security definer
set search_path to 'public'
as $$
declare s jsonb;
begin
  select snapshot into s from public.alliance_data_backups where id = p_backup_id;
  if s is null then raise exception 'Backup % not found', p_backup_id; end if;
  -- small backups made before a merge hold only a few members: never restore those over everything
  if not s ? 'train_rotation_history' then raise exception 'Backup % holds only part of the data and cannot be restored this way.', p_backup_id; end if;
  perform public.create_alliance_data_backup('pre_restore');
  perform set_config('app.skip_progress', '1', true);

  delete from public.alliance_members;
  insert into public.alliance_members
    (id, name, created_at, power, t1, type, kills, active, game_name, game_rank, game_power, hq_level, last_online, last_seen_at, inactive_since)
  select coalesce(r.id, gen_random_uuid()), r.name, coalesce(r.created_at, now()), r.power, r.t1, r.type, r.kills,
         coalesce((x->>'active')::boolean, true), r.game_name, r.game_rank, r.game_power, r.hq_level, r.last_online, r.last_seen_at, r.inactive_since
  from jsonb_array_elements(s->'alliance_members') x,
       lateral jsonb_populate_record(null::public.alliance_members, x - 'active') r;

  delete from public.train_rotation_state;
  insert into public.train_rotation_state select * from jsonb_populate_recordset(null::public.train_rotation_state, s->'train_rotation_state');
  delete from public.train_rotation_history;
  insert into public.train_rotation_history select * from jsonb_populate_recordset(null::public.train_rotation_history, s->'train_rotation_history');
  delete from public.versus_active_tournament;
  insert into public.versus_active_tournament select * from jsonb_populate_recordset(null::public.versus_active_tournament, s->'versus_active_tournament');
  delete from public.versus_tournament_history;
  insert into public.versus_tournament_history select * from jsonb_populate_recordset(null::public.versus_tournament_history, s->'versus_tournament_history');

  -- backups made before 30 December 2026 don't have these two: then today's version is kept
  if s ? 'train_list' then
    delete from public.train_list;
    insert into public.train_list select * from jsonb_populate_recordset(null::public.train_list, s->'train_list');
  end if;
  if s ? 'member_progress_history' then
    delete from public.member_progress_history;
    insert into public.member_progress_history select * from jsonb_populate_recordset(null::public.member_progress_history, s->'member_progress_history');
  end if;
  -- old backups only know the number in the queue, not the person
  update public.train_rotation_state st set next_member_id = (
    select t.member_id from public.train_list t join public.alliance_members m on m.id = t.member_id and m.active
    where t.role = st.role and not t.paused order by t.position offset st.next_index limit 1)
  where st.next_member_id is null;
  perform set_config('app.skip_progress', '', true);
end $$;
revoke all on function public.create_alliance_data_backup(text) from public, anon, authenticated;
revoke all on function public.restore_alliance_data_backup(bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------- name change
create or replace function public.merge_members(p_old uuid, p_new uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  o public.alliance_members;
  n public.alliance_members;
  r text; old_pos integer; new_pos integer; nxt uuid; succ uuid;
  jo text; jn text;
begin
  if not public.is_editor() then raise exception 'Log in as an editor to make changes.'; end if;
  if p_old is null or p_new is null or p_old = p_new then raise exception 'Choose the old name and the new name.'; end if;
  lock table public.alliance_members, public.train_list in share row exclusive mode;
  select * into o from public.alliance_members where id = p_old;
  select * into n from public.alliance_members where id = p_new;
  if o.id is null or n.id is null then raise exception 'One of the two is no longer on the roster. Refresh and try again.'; end if;
  if o.active then raise exception '% is still in the alliance, so this cannot be a name change.', o.name; end if;
  if not n.active then raise exception '% is not in the alliance.', n.name; end if;

  perform public.create_alliance_data_backup('pre_name_change');
  perform set_config('app.skip_progress', '1', true);

  -- what the new entry is missing comes from the old one
  update public.alliance_members m set
    power = coalesce(nullif(btrim(m.power), ''), o.power), t1 = coalesce(nullif(btrim(m.t1), ''), o.t1),
    type = coalesce(nullif(btrim(m.type), ''), o.type), kills = coalesce(m.kills, o.kills),
    created_at = least(m.created_at, o.created_at)
  where m.id = p_new;

  -- progress history
  insert into public.member_progress_history as h (member_id, day, thp, kills)
    select p_new, x.day, x.thp, x.kills from public.member_progress_history x where x.member_id = p_old
  on conflict (member_id, day) do update set thp = coalesce(h.thp, excluded.thp), kills = coalesce(h.kills, excluded.kills);
  delete from public.member_progress_history where member_id = p_old;

  -- train lists: the new name takes the old place
  foreach r in array array['conductor', 'vip'] loop
    select position into old_pos from public.train_list where role = r and member_id = p_old;
    if old_pos is null then continue; end if;
    select position into new_pos from public.train_list where role = r and member_id = p_new;
    select next_member_id into nxt from public.train_rotation_state where role = r;
    if new_pos is not null then
      if nxt = p_new then
        select member_id into succ from public.train_list where role = r and position > new_pos order by position limit 1;
        if succ is null then
          select member_id into succ from public.train_list where role = r and member_id <> p_new order by position limit 1;
          update public.train_rotation_state set cycle = cycle + 1 where role = r;
        end if;
        nxt := succ;
      end if;
      delete from public.train_list where role = r and member_id = p_new;
    end if;
    if nxt = p_old then nxt := p_new; end if;
    update public.train_list set member_id = p_new, name = n.name, updated_at = now() where role = r and member_id = p_old;
    update public.train_list t set position = u.rn from
      (select member_id, row_number() over (order by position) rn from public.train_list where role = r) u
      where t.role = r and t.member_id = u.member_id and t.position <> u.rn;
    update public.train_rotation_state set next_member_id = nxt, updated_at = now() where role = r and next_member_id is distinct from nxt;
  end loop;

  -- this week's and coming trains show the new name; older weeks keep the name of that time
  update public.train_rotation_history set member_name = n.name
    where lower(member_name) = lower(o.name) and week_start >= date_trunc('week', now() at time zone 'utc')::date;

  -- Desert Storm / Canyon Storm teams and the skipped list
  jo := to_jsonb(o.name)::text; jn := to_jsonb(n.name)::text;
  update public.desert_storm_roster t set roster_data = replace(t.roster_data::text, jo, jn)::jsonb, updated_at = now()
    where position(jo in t.roster_data::text) > 0 and position(jn in t.roster_data::text) = 0;
  update public.canyon_storm_roster t set roster_data = replace(t.roster_data::text, jo, jn)::jsonb, updated_at = now()
    where position(jo in t.roster_data::text) > 0 and position(jn in t.roster_data::text) = 0;
  update public.desert_storm_skip_history t set skipped_members = replace(t.skipped_members::text, jo, jn)::jsonb
    where position(jo in t.skipped_members::text) > 0 and position(jn in t.skipped_members::text) = 0;

  delete from public.alliance_members where id = p_old;
  perform set_config('app.skip_progress', '', true);
end $$;
revoke all on function public.merge_members(uuid, uuid) from public, anon;
grant execute on function public.merge_members(uuid, uuid) to authenticated;

commit;
