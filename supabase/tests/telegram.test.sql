-- pgTAP: the Telegram bot's tables (link codes, linked chats, taking a message). Run with
-- `supabase test db`.
begin;
select plan(19);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.test', '', now(), now(), now(), '{}', '{}'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@example.test', '', now(), now(), now(), '{}', '{}');

create or replace function pg_temp.become(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

-- A makes a link code.
select pg_temp.become('11111111-1111-1111-1111-111111111111');
select set_config('test.code', public.create_telegram_link_code(), true);
select matches(current_setting('test.code'), '^tg_[0-9a-f]{32}$', 'a code is tg_ and 32 hex digits');
select throws_ok('select * from public.telegram_link_codes', '42501', null, 'the codes are not for a client to read');
select throws_ok($$select * from public.telegram_take(1, 1, true, 5)$$, '42501', null, 'and a client cannot take a message');

reset role;
select is((select count(*)::int from public.telegram_link_codes), 1, 'one code is kept');
select is((select code_hash from public.telegram_link_codes),
  encode(sha256(convert_to(current_setting('test.code'), 'utf8')), 'hex'), 'as its SHA-256');
select ok((select expires_at from public.telegram_link_codes) between now() + interval '14 minutes' and now() + interval '16 minutes',
  'good for fifteen minutes');

-- A second code replaces the first.
select pg_temp.become('11111111-1111-1111-1111-111111111111');
select public.create_telegram_link_code();
reset role;
select is((select count(*)::int from public.telegram_link_codes), 1, 'a new code drops the old one');

-- Taking messages, as the function does.
select is((select state from public.telegram_take(77, 10, false, 2)), 'ok', 'a first message is taken');
select is((select state from public.telegram_take(77, 10, false, 2)), 'dup', 'the same update is not taken twice');
select is((select state from public.telegram_take(77, 9, true, 2)), 'dup', 'nor an older one');
select is((select state from public.telegram_take(77, 11, true, 2)), 'ok', 'a question is taken');
select is((select state from public.telegram_take(77, 12, true, 2)), 'busy', 'a second one waits while the first is answered');
update public.telegram_chats set busy_until = null where chat_id = 77;
select is((select state from public.telegram_take(77, 13, true, 2)), 'ok', 'and is taken once the chat is free');
update public.telegram_chats set busy_until = null where chat_id = 77;
select is((select state from public.telegram_take(77, 14, true, 2)), 'over', 'the day has a cap');
update public.telegram_chats set asked_day = asked_day - 1 where chat_id = 77;
select is((select state from public.telegram_take(77, 15, true, 2)), 'ok', 'which starts again the next day');

-- The chat is linked to A (what the function does with a code).
update public.telegram_chats set user_id = '11111111-1111-1111-1111-111111111111', session_id = 'sesn_x', linked_at = now() where chat_id = 77;

select pg_temp.become('22222222-2222-2222-2222-222222222222');
select is((select count(*)::int from public.telegram_chats), 0, 'another account sees no chat');
select is(public.unlink_telegram(), 0, 'and unlinks none');

select pg_temp.become('11111111-1111-1111-1111-111111111111');
select is((select count(*)::int from public.telegram_chats), 1, 'the owner sees their chat');
select is(public.unlink_telegram(), 1, 'and unlinks it');

select * from finish();
rollback;
