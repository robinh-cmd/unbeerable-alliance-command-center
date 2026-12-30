-- Round 2 of ReezOr's VS contest: Tue 15 Dec 2026 - Sat 9 Jan 2027 (Mon 14 Dec not counted).
-- Run once, after supabase-contest.sql. Dec 15-17 were checked by hand from the screenshots
-- in chat (99 players, 51 out); Discord #reezor-contest starts with Friday 18th.
begin;
insert into public.contest_rounds (name, start_date, end_date)
select 'Round 2', date '2026-12-15', date '2027-01-09'
where not exists (select 1 from public.contest_rounds where name = 'Round 2');

insert into public.contest_players (round_id, name)
select r.id, n from public.contest_rounds r, unnest(array['ШтоРМ', 'HuskyVlc', 'Romilius Lupercal', 'Wolfzh', 'SunCloud', 'Pøsεįðøŋ', 'Hawk 7 Deadly Sins', 'Zebulon Z', 'HandsomeStolz', 'Miss PMF', 'AsTr0', 'TheGreatBroly', 'J0rd4nnn92', 'Eierkopp1337', '07shorne', 'Aramil310', 'Hugrymile', 'Petit Helper', 'Bad BLØWER', 'Dr Dev', 'El Breadatorè', 'Peumieufaire', 'Diziria', 'Miltfeli', 'La Fleche', 'Tank rebel', 'XErilaz', 'nice cup of tea', 'Dr Daniel Jackson', 'VLAD III', 'mshar', 'AlexAZ', 'BoCu', 'Pandi Crush', 'Fǎb', 'ElJörgen', 'BE ERries', 'Banjol', 'LUFFYDM', 'HIDATA', 'LassoLasse', 'Maria CL', 'DE∽TROYER', 'Titouan', 'kielbach', 'LuluButt', 'REALBloodLineOTC', 'Joñto', 'Kännikala', 'PvD1981', 'Floormaster', 'Börje', 'tampaxxx', 'NathyP', 'Robert N', 'Peacax', 'Jiomer', 'RELx', 'Farm And Furious', 'HardOne', 'Whales', 'wojtello', 'gulitch', 'fra984', 'EneLdo2', 'Merakkels', 'hocine 19', 'GeeX', 'Little Swedish Kitty', 'Dråks', 'Ragnar', 'Fulöl', 'Gösta', 'CollecTor1', 'NiKoS', 'Zola the Angler', 'DONKA', 'rocktailerrr', 'Petitdrop', 'Manu', 'spogre', 'Devilnight1', 'Seebueb', 'Björnferguson III', 'Gecko General', 'Maréchal 974', 'Agressorxx', 'CobraCai67', 'Knekke', 'JonazXfather', 'ziffy', 'AdnAn', 'Droopy Jr', 'IM BATMAN', 'Lordael', 'Aniton', 'Chimaniac', 'totenkrieger', 'P E K A']) n
where r.name = 'Round 2'
on conflict (round_id, name) do nothing;

insert into public.contest_days (round_id, day, mode, cap, source, note)
select r.id, d::date, 'eco', 10000000, 'manual', 'Checked by hand from screenshots'
from public.contest_rounds r, unnest(array['2026-12-15','2026-12-16','2026-12-17']) d
where r.name = 'Round 2'
on conflict (round_id, day) do nothing;

insert into public.contest_overrides (round_id, player_id, status, out_day, note)
select r.id, p.id, 'out', v.day::date, v.note
from public.contest_rounds r
join (values ('ШтоРМ', '2026-12-15', 'Over 10M on eco day'), ('HuskyVlc', '2026-12-15', 'Over 10M on eco day'), ('Romilius Lupercal', '2026-12-15', 'Over 10M on eco day'), ('Wolfzh', '2026-12-15', 'Over 10M on eco day'), ('SunCloud', '2026-12-15', 'Over 10M on eco day'), ('Pøsεįðøŋ', '2026-12-15', 'Over 10M on eco day'), ('Hawk 7 Deadly Sins', '2026-12-15', 'Over 10M on eco day'), ('Zebulon Z', '2026-12-15', 'Over 10M on eco day'), ('HandsomeStolz', '2026-12-15', 'Over 10M on eco day'), ('Miss PMF', '2026-12-15', 'Over 10M on eco day'), ('AsTr0', '2026-12-15', 'Over 10M on eco day'), ('TheGreatBroly', '2026-12-15', 'Under 7.2M'), ('J0rd4nnn92', '2026-12-15', 'Under 7.2M'), ('Eierkopp1337', '2026-12-15', 'Under 7.2M'), ('07shorne', '2026-12-15', 'Under 7.2M'), ('Aramil310', '2026-12-15', 'Under 7.2M'), ('Hugrymile', '2026-12-15', 'Under 7.2M'), ('Petit Helper', '2026-12-15', 'Under 7.2M'), ('Bad BLØWER', '2026-12-15', 'Under 7.2M'), ('Dr Dev', '2026-12-16', 'Over 10M on eco day'), ('El Breadatorè', '2026-12-16', 'Over 10M on eco day'), ('Peumieufaire', '2026-12-16', 'Over 10M on eco day'), ('Diziria', '2026-12-16', 'Over 10M on eco day'), ('Miltfeli', '2026-12-16', 'Over 10M on eco day'), ('La Fleche', '2026-12-16', 'Over 10M on eco day'), ('Tank rebel', '2026-12-16', 'Over 10M on eco day'), ('XErilaz', '2026-12-16', 'Over 10M on eco day'), ('nice cup of tea', '2026-12-16', 'Over 10M on eco day'), ('Dr Daniel Jackson', '2026-12-16', 'Over 10M on eco day'), ('VLAD III', '2026-12-16', 'Over 10M on eco day'), ('mshar', '2026-12-16', 'Over 10M on eco day'), ('AlexAZ', '2026-12-16', 'Over 10M on eco day'), ('BoCu', '2026-12-16', 'Over 10M on eco day'), ('Pandi Crush', '2026-12-16', 'Over 10M on eco day'), ('Fǎb', '2026-12-16', 'Over 10M on eco day'), ('ElJörgen', '2026-12-16', 'Over 10M on eco day'), ('BE ERries', '2026-12-16', 'Under 7.2M'), ('Banjol', '2026-12-16', 'Under 7.2M'), ('LUFFYDM', '2026-12-17', 'Over 10M on eco day'), ('HIDATA', '2026-12-17', 'Over 10M on eco day'), ('LassoLasse', '2026-12-17', 'Over 10M on eco day'), ('Maria CL', '2026-12-17', 'Over 10M on eco day'), ('DE∽TROYER', '2026-12-17', 'Over 10M on eco day'), ('Titouan', '2026-12-17', 'Over 10M on eco day'), ('kielbach', '2026-12-17', 'Over 10M on eco day'), ('LuluButt', '2026-12-17', 'Over 10M on eco day'), ('REALBloodLineOTC', '2026-12-17', 'Over 10M on eco day'), ('Joñto', '2026-12-17', 'Over 10M on eco day'), ('Kännikala', '2026-12-17', 'Over 10M on eco day'), ('PvD1981', '2026-12-17', 'Over 10M on eco day'), ('Floormaster', '2026-12-17', 'Under 7.2M')) v(name, day, note) on true
join public.contest_players p on p.round_id = r.id and p.name = v.name
where r.name = 'Round 2'
on conflict (round_id, player_id) do nothing;

-- known renames from round 1 (old name -> player)
insert into public.contest_aliases (round_id, alias_norm, player_id)
select r.id, v.alias, p.id
from public.contest_rounds r
join (values ('turdfergusoniii','Björnferguson III'), ('amieuxfait','Peumieufaire'), ('brothers','Gösta'),
             ('shumatt','Ragnar'), ('bhellzy','Börje'), ('elpatron','ElJörgen'), ('daddybes','Titouan'),
             ('reezor','El Breadatorè')) v(alias, name) on true
join public.contest_players p on p.round_id = r.id and p.name = v.name
where r.name = 'Round 2'
on conflict do nothing;

-- check: 99 players, 51 out after Dec 17, 48 still in
select status, count(*) from public.contest_standings((select id from public.contest_rounds where name = 'Round 2')) group by 1;
commit;
