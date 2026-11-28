-- pgTAP: capture tokens (who can make, see and revoke one). Run with `supabase test db`.
begin;
select plan(13);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.test', '', now(), now(), now(), '{}', '{}'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@example.test', '', now(), now(), now(), '{}', '{}');

create or replace function pg_temp.become(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

-- A makes a token.
select pg_temp.become('11111111-1111-1111-1111-111111111111');
select set_config('test.token', public.create_capture_token('Bookmarklet'), true);
select matches(current_setting('test.token'), '^hp_[0-9a-f]{64}$', 'a token is hp_ and 64 hex digits');
select is((select count(*)::int from public.capture_tokens), 1, 'the owner sees their token');
select is((select label from public.capture_tokens), 'Bookmarklet', 'with its label');
select throws_ok('select token_hash from public.capture_tokens', '42501', null, 'but not its hash');
select throws_ok(
  $$insert into public.capture_tokens (user_id, token_hash) values ('11111111-1111-1111-1111-111111111111', 'x')$$,
  '42501', null, 'a token is not made by hand');
select set_config('test.id', (select id::text from public.capture_tokens), true);

-- What is kept is the hash the capture function looks a token up by.
reset role;
select is((select token_hash from public.capture_tokens),
  encode(sha256(convert_to(current_setting('test.token'), 'utf8')), 'hex'), 'only the SHA-256 of the token is kept');
select is((select user_id::text from public.capture_tokens), '11111111-1111-1111-1111-111111111111', 'under the caller''s account');

-- B sees nothing of A's and cannot revoke it.
select pg_temp.become('22222222-2222-2222-2222-222222222222');
select is((select count(*)::int from public.capture_tokens), 0, 'another account sees no token');
select is(public.revoke_capture_token(current_setting('test.id')::uuid), false, 'and cannot revoke one');

-- A revokes it, once.
select pg_temp.become('11111111-1111-1111-1111-111111111111');
select is(public.revoke_capture_token(current_setting('test.id')::uuid), true, 'the owner revokes their token');
select isnt((select revoked_at from public.capture_tokens), null, 'which stamps it');
select is(public.revoke_capture_token(current_setting('test.id')::uuid), false, 'a revoked token is not revoked twice');

-- Nobody signed in: no token.
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select set_config('role', 'anon', true);
select throws_ok($$select public.create_capture_token('x')$$, '42501', null, 'a caller who is not signed in cannot make one');

select * from finish();
rollback;
