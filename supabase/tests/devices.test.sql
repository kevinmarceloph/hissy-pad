-- pgTAP: devices (name_device(), my_devices(), sign_out_device(), session_revoked() and the
-- "live sessions" policies). Run with `supabase test db`.
begin;
select plan(39);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.test', '', now(), now(), now(), '{}', '{}'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@example.test', '', now(), now(), now(), '{}', '{}');

-- A is signed in on a browser (a1), a phone (a2) and a build from before (a3); B on one (b1).
insert into auth.sessions (id, user_id, created_at, updated_at, user_agent) values
  ('a1111111-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', now() - interval '3 days', now() - interval '1 hour', 'Mozilla/5.0 (Macintosh) Chrome/140.0 Safari/537.36'),
  ('a1111111-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', now() - interval '2 days', now() - interval '2 hours', 'HissyPad/1 CFNetwork/1 Darwin/25'),
  ('a1111111-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', now() - interval '9 days', now() - interval '8 days', 'okhttp/4.12.0'),
  ('b1111111-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', now(), now(), 'Mozilla/5.0 Firefox/140.0');

create or replace function pg_temp.become(uid text, sid text default null) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'session_id', sid)::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

set local role anon;
select throws_ok('select public.my_devices()', '42501', null, 'anon cannot list devices');
select throws_ok($$select public.sign_out_device('a1111111-0000-0000-0000-000000000001')$$, '42501', null, 'nor sign one out');
select throws_ok($$select public.name_device('x')$$, '42501', null, 'nor name one');
reset role;

-- Each app names its own session.
select pg_temp.become('11111111-1111-1111-1111-111111111111', 'a1111111-0000-0000-0000-000000000001');
select is(public.name_device('  Chrome on Mac  '), 'a1111111-0000-0000-0000-000000000001'::uuid, 'a session is named, and answered with its id');
select throws_ok('select * from public.devices', '42501', null, 'the account cannot read the table');
select throws_ok('select * from public.revoked_sessions', '42501', null, 'nor the other');
insert into public.nodes (id, parent_id, rank, text, updated_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', null, 'a0', 'a line', '2026-12-08T00:00:01Z');
reset role;
select pg_temp.become('11111111-1111-1111-1111-111111111111', 'a1111111-0000-0000-0000-000000000002');
select public.name_device('iPhone');
select public.name_device('iPhone 17');
reset role;
select is((select name from public.devices where session_id = 'a1111111-0000-0000-0000-000000000002'), 'iPhone 17', 'naming it again renames it');
select pg_temp.become('11111111-1111-1111-1111-111111111111', 'cccccccc-0000-0000-0000-000000000009');
select is(public.name_device('nobody'), null, 'a token of no session names nothing');
reset role;

-- The list: this session first, then the last active.
select pg_temp.become('11111111-1111-1111-1111-111111111111', 'a1111111-0000-0000-0000-000000000002');
create temp table got as select public.my_devices() as list;
grant select on got to authenticated;
select is(jsonb_array_length((select list -> 'devices' from got)), 3, 'A sees its three sessions, not B''s');
select is((select list -> 'devices' -> 0 ->> 'name' from got), 'iPhone 17', 'the one asking first');
select is((select (list -> 'devices' -> 0 ->> 'here')::boolean from got), true, 'marked as here');
select is((select list -> 'devices' -> 1 ->> 'name' from got), 'Chrome on Mac', 'then the last active');
select is((select list -> 'devices' -> 2 ->> 'agent' from got), 'okhttp/4.12.0', 'one with no name is listed by what signed in');
select ok((select list::text from got) !~ 'a line', 'and never a word of the account''s lines');

-- Round 2: where a device is, and the name the person gives it.
reset role;
create or replace function pg_temp.from_where(headers text) returns void language plpgsql as $$
begin
  perform set_config('request.headers', headers, true);
end $$;
select pg_temp.become('11111111-1111-1111-1111-111111111111', 'a1111111-0000-0000-0000-000000000002');
select pg_temp.from_where('{"x-forwarded-for":"203.0.113.7, 10.0.0.1","cf-ipcountry":"ph"}');
select public.name_device('iPhone 17');
reset role;
select is((select ip || ' ' || country from public.devices where session_id = 'a1111111-0000-0000-0000-000000000002'), '203.0.113.7 PH', 'naming a session notes the address and the country it came from');
select pg_temp.become('11111111-1111-1111-1111-111111111111', 'a1111111-0000-0000-0000-000000000002');
select pg_temp.from_where('{"x-forwarded-for":"not an address","cf-ipcountry":"XX"}');
select public.name_device('iPhone 17');
reset role;
select is((select ip || ' ' || country from public.devices where session_id = 'a1111111-0000-0000-0000-000000000002'), '203.0.113.7 PH', 'what cannot be read leaves what was noted');
select pg_temp.become('11111111-1111-1111-1111-111111111111', 'a1111111-0000-0000-0000-000000000002');
select pg_temp.from_where('{"x-forwarded-for":"2001:db8::1"}');
select public.name_device('iPhone 17');
reset role;
select is((select ip from public.devices where session_id = 'a1111111-0000-0000-0000-000000000002'), '2001:db8::1', 'a new address is taken');
select is((select country from public.devices where session_id = 'a1111111-0000-0000-0000-000000000002'), null, 'and the old country does not stay with it');
select pg_temp.become('11111111-1111-1111-1111-111111111111', 'a1111111-0000-0000-0000-000000000002');
select pg_temp.from_where('{"x-forwarded-for":"198.51.100.9, 203.0.113.7","cf-connecting-ip":"203.0.113.7","cf-ipcountry":"PH"}');
select public.name_device('iPhone 17');
reset role;
select is((select ip from public.devices where session_id = 'a1111111-0000-0000-0000-000000000002'), '203.0.113.7', 'the address the front took the request from wins over one a client can write');
select pg_temp.become('11111111-1111-1111-1111-111111111111', 'a1111111-0000-0000-0000-000000000002');
select pg_temp.from_where('{"x-forwarded-for":"2001:db8::1"}');
select public.name_device('iPhone 17');
reset role;
select pg_temp.from_where('');

select pg_temp.become('11111111-1111-1111-1111-111111111111', 'a1111111-0000-0000-0000-000000000002');
select is(public.rename_device('a1111111-0000-0000-0000-000000000001', '  Work laptop  '), true, 'the person names another of their devices');
select is(public.rename_device('a1111111-0000-0000-0000-000000000003', 'Old Oppo'), true, 'and one that never named itself');
select is(public.rename_device('b1111111-0000-0000-0000-000000000001', 'Mine now'), false, 'not another account''s');
create temp table got2 as select public.my_devices() as list;
grant select on got2 to authenticated;
select is((select list -> 'devices' -> 1 ->> 'label' from got2), 'Work laptop', 'the list has the given name');
select is((select list -> 'devices' -> 1 ->> 'name' from got2), 'Chrome on Mac', 'beside the app''s own');
select is((select (list -> 'devices' -> 2 ->> 'label') || '|' || coalesce(list -> 'devices' -> 2 ->> 'name', 'null') from got2), 'Old Oppo|null', 'a session named only by the person has no name of the app''s');
select is((select list -> 'devices' -> 0 ->> 'ip' from got2), '2001:db8::1', 'and each device''s address');
select is(public.rename_device('a1111111-0000-0000-0000-000000000001', '   '), true, 'blanks take the name off');
reset role;
select is((select label from public.devices where session_id = 'a1111111-0000-0000-0000-000000000001'), null, 'back to the app''s own');
select is((select count(*)::int from public.devices where user_id = '22222222-2222-2222-2222-222222222222'), 0, 'B has no row made for it');
select pg_temp.become('11111111-1111-1111-1111-111111111111', 'a1111111-0000-0000-0000-000000000002');

-- Nobody signs out another account's device.
select is(public.sign_out_device('b1111111-0000-0000-0000-000000000001'), false, 'another account''s session is not signed out');
reset role;
select is((select count(*)::int from auth.sessions where id = 'b1111111-0000-0000-0000-000000000001'), 1, 'it still stands');

-- The phone signs the browser out.
select pg_temp.become('11111111-1111-1111-1111-111111111111', 'a1111111-0000-0000-0000-000000000002');
select is(public.sign_out_device('a1111111-0000-0000-0000-000000000001'), true, 'one of the account''s own is');
select is(public.sign_out_device('a1111111-0000-0000-0000-000000000001'), false, 'once');
select is(public.session_revoked(), false, 'the phone itself is not signed out');
select is((select count(*)::int from public.nodes), 1, 'and still reads its lines');
reset role;
select is((select count(*)::int from auth.sessions where id = 'a1111111-0000-0000-0000-000000000001') + (select count(*)::int from public.devices where session_id = 'a1111111-0000-0000-0000-000000000001'), 0, 'the session and its name are gone');

-- The browser, with the token it still holds: it is told, and reads and writes nothing.
select pg_temp.become('11111111-1111-1111-1111-111111111111', 'a1111111-0000-0000-0000-000000000001');
select is(public.session_revoked(), true, 'the signed-out device is told');
select is((select count(*)::int from public.nodes), 0, 'and reads nothing with its old token');
reset role;
-- With no token at all it asks by the id it kept.
set local role anon;
select is(public.session_revoked('a1111111-0000-0000-0000-000000000001') and not public.session_revoked('a1111111-0000-0000-0000-000000000002'), true, 'a device with no token asks by its session''s id');
reset role;

select * from finish();
rollback;
