-- pgTAP: paid sync's tables (subscriptions, billing), what an account's sync stands on and
-- taking Paddle's events. Run with `supabase test db`.
begin;
select plan(28);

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

create or replace function pg_temp.take(uid text, sub text, status text, at timestamptz, cancel_at timestamptz default null) returns text language sql as $$
  select public.apply_paddle_subscription(uid::uuid, sub, 'ctm_1', 'pri_1', status, case when status = 'canceled' then null else at + interval '1 month' end, cancel_at, at);
$$;

-- Billing has not opened: sync is free, whatever the account's age.
select pg_temp.become('22222222-2222-2222-2222-222222222222');
select is(public.sync_status() ->> 'state', 'free', 'before billing opens, sync is free');
select throws_ok($$select public.apply_paddle_subscription('22222222-2222-2222-2222-222222222222', 's', 'c', 'p', 'active', now(), null, now())$$, '42501', null, 'a client cannot write a subscription');
select throws_ok($$insert into public.subscriptions (user_id, subscription_id, customer_id, status, occurred_at) values ('22222222-2222-2222-2222-222222222222', 's', 'c', 'active', now())$$, '42501', null, 'nor insert one');
select throws_ok('select * from public.billing', '42501', null, 'nor read the switch');
select throws_ok($$select public.sync_state('11111111-1111-1111-1111-111111111111')$$, '42501', null, 'nor ask about another account');
reset role;
select pg_temp.become('');
select throws_ok('select public.sync_status()', null, null, 'nobody signed in has no status');
reset role;

-- A subscription counts before billing opens, and a first event that finds the row
-- already made (Paddle sends created and activated together) is not an error.
select is(pg_temp.take('11111111-1111-1111-1111-111111111111', 'sub_early', 'active', now() - interval '1 hour'), 'applied', 'a subscription is taken before billing opens');
select is(public.sync_state('11111111-1111-1111-1111-111111111111') ->> 'state', 'active', 'and its account is active, not free');
select is(public.apply_paddle_subscription('22222222-2222-2222-2222-222222222222', 'sub_early', 'ctm_2', 'pri_1', 'active', now(), null, now()), 'other', 'a subscription on one account is not another account''s to take');
delete from public.subscriptions;

-- It opened ten days ago.
update public.billing set opened_at = now() - interval '10 days';
select pg_temp.become('11111111-1111-1111-1111-111111111111');
select is(public.sync_status() ->> 'state', 'trial', 'a new account is on its trial');
select ok((public.sync_status() ->> 'until')::timestamptz between now() + interval '22 days' and now() + interval '24 days', 'thirty days from its first day');
reset role;
select pg_temp.become('22222222-2222-2222-2222-222222222222');
select is(public.sync_status() ->> 'state', 'trial', 'an account from before billing gets its trial too');
select ok((public.sync_status() ->> 'until')::timestamptz between now() + interval '19 days' and now() + interval '21 days', 'thirty days from the day billing opened');
reset role;

-- It opened forty days ago: B's trial is over, A's is not.
update public.billing set opened_at = now() - interval '40 days';
select pg_temp.become('22222222-2222-2222-2222-222222222222');
select is(public.sync_status() ->> 'state', 'lapsed', 'after the trial with no subscription, lapsed');
reset role;
select pg_temp.become('11111111-1111-1111-1111-111111111111');
select is(public.sync_status() ->> 'state', 'trial', 'while a newer account is still on its own');
reset role;

-- Paddle's events for B.
select is(pg_temp.take('33333333-3333-3333-3333-333333333333', 'sub_1', 'active', now() - interval '3 hours'), 'nobody', 'an event for no account is dropped');
select is(pg_temp.take('22222222-2222-2222-2222-222222222222', 'sub_1', 'active', now() - interval '3 hours'), 'applied', 'a first event makes the row');
select is(pg_temp.take('22222222-2222-2222-2222-222222222222', 'sub_1', 'active', now() - interval '3 hours'), 'stale', 'the same event again changes nothing');
select is(pg_temp.take('22222222-2222-2222-2222-222222222222', 'sub_1', 'canceled', now() - interval '5 hours'), 'stale', 'nor does an older one');
select pg_temp.become('22222222-2222-2222-2222-222222222222');
select is(public.sync_status() ->> 'state', 'active', 'a subscribed account is active');
select is((select count(*)::int from public.subscriptions), 1, 'and reads its own row');
reset role;
select pg_temp.become('11111111-1111-1111-1111-111111111111');
select is((select count(*)::int from public.subscriptions), 0, 'which nobody else does');
reset role;

select is(pg_temp.take('22222222-2222-2222-2222-222222222222', 'sub_1', 'past_due', now() - interval '2 hours'), 'applied', 'a failed payment is taken');
select is(public.sync_state('22222222-2222-2222-2222-222222222222') ->> 'late', 'true', 'and the account stays active, marked late, while Paddle retries');
select is(pg_temp.take('22222222-2222-2222-2222-222222222222', 'sub_2', 'active', now() - interval '1 hour'), 'other', 'a second subscription does not replace a live one');
select is(pg_temp.take('22222222-2222-2222-2222-222222222222', 'sub_1', 'canceled', now() - interval '30 minutes'), 'applied', 'a cancellation is taken');
select is(public.sync_state('22222222-2222-2222-2222-222222222222') ->> 'state', 'lapsed', 'and the account lapses');
select is(pg_temp.take('22222222-2222-2222-2222-222222222222', 'sub_2', 'active', now() - interval '1 hour'), 'applied', 'a new subscription takes a canceled one''s place');

select * from finish();
rollback;
