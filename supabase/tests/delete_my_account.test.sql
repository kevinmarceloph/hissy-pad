-- pgTAP: delete_my_account() (the one hard delete). Run with `supabase test db`.
begin;
select plan(9);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.test', '', now(), now(), now(), '{}', '{}'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@example.test', '', now(), now(), now(), '{}', '{}');

create or replace function pg_temp.become(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

-- Rows of every kind for both accounts: lines (one edited, so it has history), an hour, a
-- setting, a capture token and a Telegram link code.
create or replace function pg_temp.fill(uid text, n text) returns void language plpgsql as $$
begin
  perform pg_temp.become(uid);
  insert into public.nodes (id, parent_id, rank, text, updated_at) values
    (('aaaaaaaa-0000-0000-0000-00000000000' || n)::uuid, null, 'a0', 'a line', '2026-12-08T00:00:01Z');
  update public.nodes set text = 'edited', updated_at = '2026-12-08T00:00:02Z' where id = ('aaaaaaaa-0000-0000-0000-00000000000' || n)::uuid;
  insert into public.hour_entries (day, hour, note, updated_at) values ('2026-12-08', 9, 'work', 1000);
  insert into public.hour_settings (key, value, updated_at) values ('dayStart', '6', 1000);
  perform public.create_capture_token('Bookmarklet');
  perform public.create_telegram_link_code();
  reset role;
end $$;
select pg_temp.fill('11111111-1111-1111-1111-111111111111', '1');
select pg_temp.fill('22222222-2222-2222-2222-222222222222', '2');

-- How many rows an account has across every public table with a user_id column, so a
-- table added later is counted without this test knowing it.
create or replace function pg_temp.owned(uid uuid) returns bigint language plpgsql as $$
declare
  t record;
  n bigint;
  total bigint := 0;
begin
  for t in select c.table_name from information_schema.columns c join information_schema.tables x using (table_schema, table_name)
           where c.table_schema = 'public' and c.column_name = 'user_id' and x.table_type = 'BASE TABLE' loop
    execute format('select count(*) from public.%I where user_id = $1', t.table_name) into n using uid;
    total := total + n;
  end loop;
  return total;
end $$;

select ok(pg_temp.owned('11111111-1111-1111-1111-111111111111') >= 6, 'A has rows in several tables');
select is((select count(*)::int from public.node_history where user_id = '11111111-1111-1111-1111-111111111111'), 1, 'and history');

-- Nobody signed in deletes nothing.
set local role anon;
select throws_ok('select public.delete_my_account()', '42501', null, 'anon cannot call it');
reset role;
select pg_temp.become('');
select throws_ok('select public.delete_my_account()', null, null, 'nor a session with no user');
reset role;

-- A deletes their account.
select pg_temp.become('11111111-1111-1111-1111-111111111111');
select lives_ok('select public.delete_my_account()', 'a signed-in user can delete their account');
reset role;

select is((select count(*)::int from auth.users where id = '11111111-1111-1111-1111-111111111111'), 0, 'the auth user is gone');
select is(pg_temp.owned('11111111-1111-1111-1111-111111111111'), 0::bigint, 'and every row of theirs, in every table');
select is((select count(*)::int from public.node_history where user_id = '11111111-1111-1111-1111-111111111111'), 0, 'history included');
select ok(pg_temp.owned('22222222-2222-2222-2222-222222222222') >= 6, 'B is untouched');

select * from finish();
rollback;
