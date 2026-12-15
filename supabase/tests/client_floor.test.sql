-- pgTAP: old builds leave new data alone. A client says which shapes of data it reads; a
-- rule that needs more is kept as the server has it; a build below the floor reads and does
-- not write. Run with `supabase test db`.
begin;
select plan(24);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.test', '', now(), now(), now(), '{}', '{}');

-- A signed-in device of a build that says `said` (null: a build from before, which says nothing).
create or replace function pg_temp.become(said text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);
  perform set_config('request.headers', json_build_object('apikey', 'x', 'x-client-info', coalesce('hissypad-data/' || said, 'supabase-js-web/2.45.0'))::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
create or replace function pg_temp.leave() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.headers', '', true);
end $$;

-- What a client says.
select is(public.client_data_version(), 2147483647, 'what does not come through the API is no client');
select pg_temp.become(null);
select is(public.client_data_version(), 1, 'a build from before, which says the library''s name, is 1');
select pg_temp.become('2');
select is(public.client_data_version(), 2, 'a build says its version');
select pg_temp.become('nonsense');
select is(public.client_data_version(), 1, 'nonsense is 1');
select pg_temp.become('0');
select is(public.client_data_version(), 1, 'and so is 0');
select pg_temp.leave();

-- What a rule needs.
select is(public.rule_needs(null), 1, 'no rule needs 1');
select is(public.rule_needs('{"mode":"every","n":1,"unit":"w"}'), 1, 'a rule that does not say needs 1');
select is(public.rule_needs('{"mode":"every","n":1,"unit":"m","weeks":[3],"days":[2],"v":2}'), 2, 'a rule says what it needs');
select is(public.rule_needs('not "v" json'), 1, 'text that is no rule needs 1');

-- The floor to start with holds nobody back.
select pg_temp.become(null);
select is(public.sync_floor(), '{"data": 1}'::jsonb, 'the floor as the apps read it');
select ok(public.client_current(), 'a build from before may write');
select lives_ok($$insert into public.nodes (id, parent_id, rank, text, later_until, repeat_plan, updated_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', null, 'a0', 'plain rule', '9999-12-31', '{"mode":"every","n":1,"unit":"w"}', '2026-12-15T00:00:01Z'),
  ('aaaaaaaa-0000-0000-0000-000000000002', null, 'a1', 'third tuesday', '9999-12-31', '{"mode":"every","n":1,"unit":"m","weeks":[3],"days":[2],"v":2}', '2026-12-15T00:00:01Z')$$, 'two templates');

-- A build from before rewrites both rules, as it would after misreading the second.
select lives_ok($$update public.nodes set text = text || ', edited', repeat_plan = '{"mode":"every","n":2,"unit":"w"}', later_until = null, updated_at = '2026-12-15T00:00:02Z'$$, 'its write is taken');
select pg_temp.leave();
select is((select repeat_plan from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), '{"mode":"every","n":2,"unit":"w"}', 'a rule it can read is its to change');
select is((select repeat_plan from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000002'), '{"mode":"every","n":1,"unit":"m","weeks":[3],"days":[2],"v":2}', 'a rule it cannot read stays as it was');
select is((select later_until from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000002'), '9999-12-31', 'with its day');
select is((select text from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000002'), 'third tuesday, edited', 'and the rest of the row is taken');
select ok((select synced_at > '2026-12-15T00:00:02Z' from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000002'), 'so the device reads the row back');

-- A build that reads it changes it.
select pg_temp.become('2');
select lives_ok($$update public.nodes set repeat_plan = '{"mode":"every","n":1,"unit":"m"}', updated_at = '2026-12-15T00:00:03Z' where id = 'aaaaaaaa-0000-0000-0000-000000000002'$$, 'a current build writes the rule');
select pg_temp.leave();
select is((select repeat_plan from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000002'), '{"mode":"every","n":1,"unit":"m"}', 'and it is changed');

-- The floor is raised: a build below it reads and does not write.
update public.client_floor set value = '2' where key = 'data';
insert into public.client_floor (key, value) values ('ios', '0.3.0');
select pg_temp.become(null);
select is(public.sync_floor(), '{"data": 2, "ios": "0.3.0"}'::jsonb, 'the floor says so');
select is((select count(*)::int from public.nodes), 2, 'a build below the floor still reads');
select throws_ok($$insert into public.nodes (id, parent_id, rank, text, updated_at) values ('aaaaaaaa-0000-0000-0000-000000000001', null, 'a0', 'again', '2026-12-15T00:00:09Z')
  on conflict (id) do update set text = excluded.text, updated_at = excluded.updated_at$$, '42501', null, 'its upsert is refused, as a device sends it');
select pg_temp.become('2');
select lives_ok($$insert into public.hour_settings (key, value, updated_at) values ('day.start', '6', 1000)$$, 'a build at the floor writes');
select pg_temp.leave();

select * from finish();
rollback;
