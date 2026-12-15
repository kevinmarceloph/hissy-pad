-- pgTAP: the admin's list of accounts (admins, admin_accounts()). Run with `supabase test db`.
begin;
select plan(17);

-- A is the admin, a week old. B is two months old, signed in with Google, and has lines.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.test', '', now(), now() - interval '7 days', now(), '{}', '{}'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@example.test', '', now(), now() - interval '60 days', now(), '{"provider":"google"}', '{"full_name":"B Person","avatar_url":"https://example.test/b.png"}');

create or replace function pg_temp.become(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

-- The row of one account in what the function answered.
create or replace function pg_temp.account(list jsonb, uid text) returns jsonb language sql as $$
  select a from jsonb_array_elements(list -> 'accounts') a where a ->> 'id' = uid;
$$;

select pg_temp.become('22222222-2222-2222-2222-222222222222');
insert into public.nodes (id, parent_id, rank, text, updated_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', null, 'a0', 'a secret line', '2026-12-08T00:00:01Z'),
  ('aaaaaaaa-0000-0000-0000-000000000002', null, 'a1', 'another', '2026-12-08T00:00:01Z');
insert into public.hour_entries (day, hour, note, updated_at) values ('2026-12-08', 9, 'a secret note', 1000);
reset role;

-- Nobody is an admin yet.
select pg_temp.become('11111111-1111-1111-1111-111111111111');
select throws_ok('select public.admin_accounts()', '42501', null, 'an account that is no admin cannot read the list');
select throws_ok('select * from public.admins', '42501', null, 'nor the table of admins');
select throws_ok($$insert into public.admins (user_id) values ('11111111-1111-1111-1111-111111111111')$$, '42501', null, 'nor make itself one');
reset role;
set local role anon;
select throws_ok('select public.admin_accounts()', '42501', null, 'anon cannot call it');
reset role;
select pg_temp.become('');
select throws_ok('select public.admin_accounts()', '42501', null, 'nor a session with no user');
reset role;

insert into public.admins (user_id) values ('11111111-1111-1111-1111-111111111111');
select is(public.apply_paddle_subscription('22222222-2222-2222-2222-222222222222', 'sub_1', 'ctm_1', 'pri_1', 'active', now() + interval '20 days', null, now() - interval '1 hour'), 'applied', 'B subscribes');

select pg_temp.become('22222222-2222-2222-2222-222222222222');
select throws_ok('select public.admin_accounts()', '42501', null, 'another account still cannot');
reset role;

select pg_temp.become('11111111-1111-1111-1111-111111111111');
create temp table got as select public.admin_accounts() as list;
grant select on got to authenticated;
select is(jsonb_array_length((select list -> 'accounts' from got)), 2, 'the admin reads every account');
select is((select list -> 'accounts' -> 0 ->> 'email' from got), 'a@example.test', 'the newest first');
select is((select list ->> 'opened_at' from got), null, 'with whether billing has opened');
select is(pg_temp.account((select list from got), '22222222-2222-2222-2222-222222222222') ->> 'provider', 'google', 'how an account signs in');
select is(pg_temp.account((select list from got), '11111111-1111-1111-1111-111111111111') ->> 'provider', 'email', 'email when nothing says otherwise');
select is(pg_temp.account((select list from got), '22222222-2222-2222-2222-222222222222') -> 'sync' ->> 'state', 'active', 'what its sync stands on');
select is(pg_temp.account((select list from got), '22222222-2222-2222-2222-222222222222') -> 'paddle' ->> 'subscription_id', 'sub_1', 'its subscription, as Paddle says it');
select is(pg_temp.account((select list from got), '11111111-1111-1111-1111-111111111111') -> 'paddle', 'null'::jsonb, 'none for an account that never subscribed');
select is((pg_temp.account((select list from got), '22222222-2222-2222-2222-222222222222') ->> 'lines')::int * 10 + (pg_temp.account((select list from got), '22222222-2222-2222-2222-222222222222') ->> 'hours')::int, 21, 'how many rows it has');
-- The privacy page's promise: nothing of what is in an account, nor Google's name and picture.
select ok((select list::text from got) !~ 'secret|another|B Person|avatar', 'and never a word of them');
reset role;

select * from finish();
rollback;
