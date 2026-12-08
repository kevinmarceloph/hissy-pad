-- pgTAP: the history of public.nodes (what each write replaced). Run with `supabase test db`.
begin;
select plan(14);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.test', '', now(), now(), now(), '{}', '{}');

create or replace function pg_temp.become(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

-- A line that is out on a boomerang, and one that nothing will touch.
select pg_temp.become('11111111-1111-1111-1111-111111111111');
insert into public.nodes (id, parent_id, rank, text, later_until, updated_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', null, 'a0', 'renew the passport', '2026-12-15', '2026-11-28T00:00:01Z'),
  ('aaaaaaaa-0000-0000-0000-000000000002', null, 'a1', 'left alone', null, '2026-11-28T00:00:01Z');

reset role;
select is((select count(*)::int from public.node_history), 0, 'an insert keeps nothing: there was no row before it');
select set_config('test.before', clock_timestamp()::text, true);

-- A device takes the day off the line, as the first sign-in of 2026-11-29 did.
select pg_temp.become('11111111-1111-1111-1111-111111111111');
update public.nodes set later_until = null, updated_at = '2026-11-29T05:18:45Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';

-- The writer has no way into the history.
select throws_ok('select count(*) from public.node_history', '42501', null, 'a signed-in user cannot read the history');
select throws_ok($$select count(*) from public.nodes_as_of(now())$$, '42501', null, 'nor ask for the table as it stood');

reset role;
select is((select count(*)::int from public.node_history), 1, 'the update kept the row it replaced');
select is((select "row"->>'later_until' from public.node_history), '2026-12-15', 'with the day it had');
select is((select user_id::text from public.node_history), '11111111-1111-1111-1111-111111111111', 'under its owner');

-- A write that last-write-wins drops keeps nothing.
update public.nodes set text = 'older', updated_at = '2026-11-28T00:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select count(*)::int from public.node_history), 1, 'a dropped write leaves no record');

-- A second write, and a row made after the moment asked for.
select set_config('test.between', clock_timestamp()::text, true);
update public.nodes set text = 'renew the passport, today', updated_at = '2026-11-29T06:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into public.nodes (id, parent_id, rank, text, updated_at) values
  ('aaaaaaaa-0000-0000-0000-000000000003', null, 'a2', 'made later', '2026-11-29T06:00:01Z');

select is((select count(*)::int from public.nodes_as_of(current_setting('test.before')::timestamptz) where user_id = '11111111-1111-1111-1111-111111111111'), 2, 'as of before: the two rows there were');
select is((select later_until from public.nodes_as_of(current_setting('test.before')::timestamptz) where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  '2026-12-15', 'the line with its day back');
select is((select text from public.nodes_as_of(current_setting('test.before')::timestamptz) where id = 'aaaaaaaa-0000-0000-0000-000000000002'),
  'left alone', 'and a row nothing replaced, as it is');
select is((select text from public.nodes_as_of(current_setting('test.between')::timestamptz) where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  'renew the passport', 'as of between the two writes: the first write''s row');
select is((select later_until from public.nodes_as_of(current_setting('test.between')::timestamptz) where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  null, 'without the day');
select is((select count(*)::int from public.nodes_as_of(clock_timestamp()) where user_id = '11111111-1111-1111-1111-111111111111'), 3, 'as of now: the table itself');

-- Thirty days are kept.
update public.node_history set replaced_at = now() - interval '31 days' where "row"->>'later_until' = '2026-12-15';
update public.nodes set text = 'one more write', updated_at = '2026-11-29T07:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000002';
select is((select count(*)::int from public.node_history where "row"->>'later_until' = '2026-12-15'), 0, 'a version older than 30 days is pruned by the next write');

select * from finish();
rollback;
