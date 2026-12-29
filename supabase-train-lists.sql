-- Train lists (Conductor and VIP) in the database, editable on the website
-- Run once in Supabase: SQL Editor > New query > paste everything > Run.  Safe to run again.
--
--   * train_list: one row per person and list. People are linked by member id.
--   * train_rotation_state.next_member_id: whose turn is next (a person, not a number, so
--     adding, removing or moving others never changes whose turn it is).
--   * train_list_edit(): the only way to change the lists. Editors only.

begin;

create table if not exists public.train_list (
  role        text not null check (role in ('conductor', 'vip')),
  member_id   uuid not null,
  name        text not null,             -- shown only if the member is no longer on the roster
  position    integer not null,
  paused      boolean not null default false,
  updated_at  timestamptz not null default now(),
  primary key (role, member_id)
);
alter table public.train_list enable row level security;
drop policy if exists site_read on public.train_list;
create policy site_read on public.train_list for select to authenticated using (true);
revoke all on public.train_list from anon, authenticated;
grant select on public.train_list to authenticated;

alter table public.train_rotation_state add column if not exists next_member_id uuid;

create or replace function public.train_list_edit(
  p_roles text[], p_action text, p_member uuid, p_to integer default null, p_new uuid default null)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  r        text;
  ids      uuid[];
  n        integer;
  i        integer;            -- where the person is now
  k        integer;            -- where the "next" person is
  nxt      uuid;
  target   integer;
  new_name text;
  changed  boolean := false;
begin
  if not public.is_editor() then raise exception 'Log in as an editor to make changes.'; end if;
  if p_member is null or coalesce(array_length(p_roles, 1), 0) = 0 or not p_roles <@ array['conductor', 'vip'] then
    raise exception 'Unknown train list or member.';
  end if;
  lock table public.train_list in share row exclusive mode;   -- one editor at a time

  foreach r in array array(select distinct x from unnest(p_roles) x order by x) loop
    select coalesce(array_agg(t.member_id order by t.position, t.member_id), '{}') into ids
      from public.train_list t where t.role = r;
    n := coalesce(array_length(ids, 1), 0);
    i := array_position(ids, p_member);
    select s.next_member_id into nxt from public.train_rotation_state s where s.role = r;
    k := coalesce(array_position(ids, nxt), 1);

    if p_action = 'add' then                                  -- p_to: null = last, 0 = next in turn, else number
      if i is not null then continue; end if;
      select m.name into new_name from public.alliance_members m where m.id = p_member;
      if new_name is null then raise exception 'That member is no longer on the roster.'; end if;
      target := case when p_to is null then n + 1 when p_to = 0 then k else least(greatest(p_to, 1), n + 1) end;
      ids := ids[1:target - 1] || p_member || ids[target:n];
      insert into public.train_list (role, member_id, name, position) values (r, p_member, new_name, target);
      if p_to = 0 or n = 0 then nxt := p_member; end if;

    elsif i is null then
      continue;                                               -- not in this list: nothing to do

    elsif p_action in ('remove', 'move') then
      if p_action = 'move' then
        if p_to is null then raise exception 'Enter a number.'; end if;
        target := least(greatest(p_to, 1), n);
        if target = i then continue; end if;
      end if;
      if nxt = p_member then                                  -- it was their turn: the one after them is next
        nxt := case when n = 1 then null when i < n then ids[i + 1] else ids[1] end;
        if i = n and n > 1 then
          update public.train_rotation_state set cycle = cycle + 1 where role = r;
        end if;
      end if;
      ids := ids[1:i - 1] || ids[i + 1:n];
      if p_action = 'move' then
        ids := ids[1:target - 1] || p_member || ids[target:n - 1];
        if nxt is null then nxt := p_member; end if;
      else
        delete from public.train_list t where t.role = r and t.member_id = p_member;
      end if;

    elsif p_action in ('pause', 'resume') then
      update public.train_list t set paused = (p_action = 'pause'), updated_at = now()
        where t.role = r and t.member_id = p_member;

    elsif p_action = 'next' then
      nxt := p_member;

    elsif p_action = 'replace' then                           -- same place, other person (name change, new account)
      if p_new = any(ids) then raise exception 'That member is already in the % list.', r; end if;
      select m.name into new_name from public.alliance_members m where m.id = p_new;
      if new_name is null then raise exception 'Choose who takes the place.'; end if;
      update public.train_list t set member_id = p_new, name = new_name, paused = false, updated_at = now()
        where t.role = r and t.member_id = p_member;
      ids[i] := p_new;
      if nxt = p_member then nxt := p_new; end if;

    else
      raise exception 'Unknown action.';
    end if;

    update public.train_list t set position = u.ord, updated_at = now()
      from unnest(ids) with ordinality as u(id, ord)
      where t.role = r and t.member_id = u.id and t.position is distinct from u.ord::integer;
    update public.train_rotation_state s set next_member_id = nxt, updated_at = now()
      where s.role = r and s.next_member_id is distinct from nxt;
    changed := true;
  end loop;

  if not changed then
    raise exception '%', case when p_action = 'add' then 'That member is already in the list.' else 'Nothing changed. Refresh and try again.' end;
  end if;
end $$;
revoke all on function public.train_list_edit(text[], text, uuid, integer, uuid) from public, anon;
grant execute on function public.train_list_edit(text[], text, uuid, integer, uuid) to authenticated;

-- first time only: the lists as they were in the website code, with the same person next in turn
do $$
declare
  r text; names text[]; missing text;
begin
  if exists (select 1 from public.train_list) then return; end if;
  foreach r in array array['conductor', 'vip'] loop
    names := case r when 'conductor' then
      array['Xerilaz','CobraCai67','TurdFerguson III','RealbloodlineOTC','Draks','Chimaniac','NathyP','PvD1981','La Fleche','Aniton','Droopy Jr','Tampaxxx','Spogre','Ziffy','Devilnight1','Marechal440','Hawk','EneLdo2','Dr Daniel Jackson','Farm and Furious','Bocu','JonazxFather','Suncloud','Miltfeli','Kielbach','Manu','LuluNala','Brothers','Fulöl','Romilius Lupercal','Adnan','LuffyDM','Maria CL','Aramil310','Elpatron','Dr Dev','Adrï','Jord4nn92','Kitty Twopointzero','Hidata','Bilbo Baggins','Jiomer','Fab','Knekke','Poseidon','Peumieufaire','Banjol','Gecko','Kännikala','Erries','Nikos','Merakkels','Agressorxx','Miss PMF','Jonto','Shumat','07Shorne','Wojtello','Hocine19','Diziria','nice cup of tea','Bad Blower','Gulitch','Vlad','HuskyVic','Wolfzh','Hungrymile','Lordael','Petitdrop','Robert N','Peacax','Seebueb','mshar','Floormaster','HerrBBQmaster','Relx','Astro','Zebulon','Destroyer','Eierkopp1337','GeeX','Bhellzy','Im Batman','fra984','Donka','El breadatore','LassoLasse','totenkrieger','Whales','PEKA','The great broly','Zola the angler','Tank Rebel','AlexAZ','Rocktailer','Pandi Crush','Wtopm','Collector','Hardone','HandsomeStolz']
    else
      array['Hidata','Bilbo Baggins','Jiomer','Fab','Knekke','Poseidon','Peumieufaire','Banjol','Gecko','Kännikala','Erries','Nikos','Merakkels','Agressorxx','Miss PMF','Jonto','Shumat','07Shorne','Wojtello','Hocine19','Diziria','nice cup of tea','Gulitch','Vlad','HuskyVic','Wolfzh','Hungrymile','Lordael','Petitdrop','Robert N','Peacax','Seebueb','mshar','Floormaster','HerrBBQmaster','Relx','Astro','Zebulon','Xerilaz','CobraCai67','TurdFerguson III','RealbloodlineOTC','Draks','Chimaniac','NathyP','PvD1981','La Fleche','Aniton','Droopy Jr','Tampaxxx','Spogre','Ziffy','Devilnight1','Marechal440','Hawk','EneLdo2','Dr Daniel Jackson','Farm and Furious','Bocu','JonazxFather','Suncloud','Miltfeli','Kielbach','Manu','LuluNala','Brothers','Fulöl','Romilius Lupercal','Adnan','LuffyDM','Maria CL','Aramil310','Elpatron','Dr Dev','Adrï','Jord4nn92','Kitty Twopointzero','Wtopm','Pandi Crush','Rocktailer','AlexAZ','Tank Rebel','Zola the angler','The great broly','PEKA','Whales','totenkrieger','LassoLasse','El breadatore','Donka','fra984','Im Batman','Bhellzy','GeeX','Eierkopp1337','Destroyer','Bad Blower','Hardone','Collector','HandsomeStolz']
    end;
    select string_agg(u.nm, ', ') into missing from unnest(names) as u(nm)
      where (select count(*) from public.alliance_members m where lower(m.name) = lower(u.nm)) <> 1;
    if missing is not null then raise exception 'Not found exactly once on the roster: %', missing; end if;
    insert into public.train_list (role, member_id, name, position)
      select r, m.id, m.name, u.ord from unnest(names) with ordinality as u(nm, ord)
      join public.alliance_members m on lower(m.name) = lower(u.nm);
    update public.train_rotation_state s set next_member_id = (
      select t.member_id from public.train_list t join public.alliance_members m on m.id = t.member_id and m.active
      where t.role = r order by t.position offset s.next_index limit 1)
    where s.role = r;
  end loop;
end $$;

commit;
