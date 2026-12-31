-- pgTAP: the chat's tier (billing.chat_prices, `chat` in sync_state()) and its daily count
-- (chat_runs, chat_take()). Run with `supabase test db`.
begin;
select plan(21);

-- A is a week old, B is two months old.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.test', '', now(), now() - interval '7 days', now(), '{}', '{}'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@example.test', '', now(), now() - interval '60 days', now(), '{}', '{}');

create or replace function pg_temp.become(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

create or replace function pg_temp.pay(uid text, sub text, price text) returns text language sql as $$
  select public.apply_paddle_subscription(uid::uuid, sub, 'ctm_' || sub, price, 'active', now() + interval '1 month', null, now());
$$;
create or replace function pg_temp.chat(uid text) returns boolean language sql as $$
  select (public.sync_state(uid::uuid) ->> 'chat')::boolean;
$$;

-- Before billing opens the chat is every account's, as sync is.
select is(pg_temp.chat('11111111-1111-1111-1111-111111111111'), true, 'before billing opens, every account has the chat');
select is(public.sync_state('11111111-1111-1111-1111-111111111111') ->> 'state', 'free', 'and sync is still free');
select pg_temp.pay('22222222-2222-2222-2222-222222222222', 'sub_sync', 'pri_sync');
select is(pg_temp.chat('22222222-2222-2222-2222-222222222222'), true, 'a subscribed one too');

-- Billing opens: the chat is for a subscription on one of the chat's prices.
update public.billing set opened_at = now() - interval '1 day', chat_prices = '{pri_chat,pri_chat_year}';
select is(pg_temp.chat('11111111-1111-1111-1111-111111111111'), false, 'the free days do not include the chat');
select is(public.sync_state('11111111-1111-1111-1111-111111111111') ->> 'state', 'trial', 'though they are still sync''s');
select is(pg_temp.chat('22222222-2222-2222-2222-222222222222'), false, 'nor does a subscription to sync alone');
select pg_temp.pay('11111111-1111-1111-1111-111111111111', 'sub_chat', 'pri_chat_year');
select is(pg_temp.chat('11111111-1111-1111-1111-111111111111'), true, 'a subscription on a chat price has it');
update public.subscriptions set status = 'canceled' where user_id = '11111111-1111-1111-1111-111111111111';
select is(pg_temp.chat('11111111-1111-1111-1111-111111111111'), false, 'until it is cancelled');
select pg_temp.become('22222222-2222-2222-2222-222222222222');
select is((public.sync_status() ->> 'chat')::boolean, false, 'an account reads its own answer');
reset role;

-- The day's count.
select is(public.chat_take('11111111-1111-1111-1111-111111111111', 2), 1, 'the first message of the day leaves one of two');
select is(public.chat_take('11111111-1111-1111-1111-111111111111', 2), 0, 'the second leaves none');
select is(public.chat_take('11111111-1111-1111-1111-111111111111', 2), -1, 'the third is turned away');
select is(public.chat_take('22222222-2222-2222-2222-222222222222', 2), 1, 'another account has its own count');
update public.chat_runs set day = day - 3 where user_id = '11111111-1111-1111-1111-111111111111';
select is(public.chat_take('11111111-1111-1111-1111-111111111111', 2), 1, 'a new day starts from nothing');

select pg_temp.become('11111111-1111-1111-1111-111111111111');
select throws_ok('select * from public.chat_runs', '42501', null, 'the account cannot read the table');
select throws_ok($$select public.chat_take('11111111-1111-1111-1111-111111111111', 1000)$$, '42501', null, 'nor count for itself');
reset role;

-- The chat's settings: the function's alone.
insert into public.chat_settings (user_id, guidelines, pads) values ('22222222-2222-2222-2222-222222222222', 'Short lines', '{"inbox":"never"}');
select throws_ok($$insert into public.chat_settings (user_id, guidelines) values ('11111111-1111-1111-1111-111111111111', repeat('x', 4001))$$, '23514', null, 'guidelines have a length');
select throws_ok($$insert into public.chat_settings (user_id, pads) values ('11111111-1111-1111-1111-111111111111', '[]')$$, '23514', null, 'the pads are an object');
select pg_temp.become('22222222-2222-2222-2222-222222222222');
select throws_ok('select * from public.chat_settings', '42501', null, 'the account cannot read its settings as a table');
reset role;

delete from auth.users where id = '22222222-2222-2222-2222-222222222222';
select is((select count(*)::int from public.chat_settings where user_id = '22222222-2222-2222-2222-222222222222'), 0, 'a deleted account takes its settings with it');
select is((select count(*)::int from public.chat_runs where user_id = '22222222-2222-2222-2222-222222222222'), 0, 'a deleted account takes its count with it');

select * from finish();
rollback;
