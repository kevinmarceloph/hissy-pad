-- pgTAP: connect tokens (what an AI app reads the account with). Run with `supabase test db`.
begin;
select plan(13);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.test', '', now(), now(), now(), '{}', '{}'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@example.test', '', now(), now(), now(), '{}', '{}');

-- A has a pad and a line; B has a pad.
insert into public.nodes (id, user_id, parent_id, rank, text, pad, updated_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', null, 'a', 'Work', true, now()),
  ('aaaaaaaa-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', null, 'b', 'a line', false, now()),
  ('bbbbbbbb-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', null, 'a', 'Theirs', true, now());

create or replace function pg_temp.become(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

select pg_temp.become('11111111-1111-1111-1111-111111111111');

-- A capture token is still a capture token.
select public.create_capture_token('Share sheet');
select is((select scope from public.capture_tokens where label = 'Share sheet'), 'capture', 'a capture token has the capture scope');

-- A token for everything.
select set_config('test.token', public.create_connect_token('Claude'), true);
select matches(current_setting('test.token'), '^hp_[0-9a-f]{64}$', 'a connect token is hp_ and 64 hex digits');
select is((select scope from public.capture_tokens where label = 'Claude'), 'connect', 'with the connect scope');
select is((select pads from public.capture_tokens where label = 'Claude'), null, 'and every pad when none is named');

-- A token for one pad and the Inbox.
select lives_ok(
  $$select public.create_connect_token('Work only', array['aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-000000000001']::uuid[])$$,
  'a token can name a pad and the Inbox');
select is((select cardinality(pads) from public.capture_tokens where label = 'Work only'), 2, 'a pad named twice is kept once');

-- What cannot be named.
select throws_ok(
  $$select public.create_connect_token('x', array['bbbbbbbb-0000-0000-0000-000000000001']::uuid[])$$,
  '22023', null, 'another account''s pad cannot be named');
select throws_ok(
  $$select public.create_connect_token('x', array['aaaaaaaa-0000-0000-0000-000000000002']::uuid[])$$,
  '22023', null, 'nor a line that is not a pad');
select throws_ok(
  $$select public.create_connect_token('x', array[]::uuid[])$$,
  '22023', null, 'nor no pad at all');

-- Kept as a hash, like a capture token, and revoked the same way.
reset role;
select is((select token_hash from public.capture_tokens where label = 'Claude'),
  encode(sha256(convert_to(current_setting('test.token'), 'utf8')), 'hex'), 'only the SHA-256 of the token is kept');
select pg_temp.become('22222222-2222-2222-2222-222222222222');
select is((select count(*)::int from public.capture_tokens), 0, 'another account sees no token');
select pg_temp.become('11111111-1111-1111-1111-111111111111');
select is(public.revoke_capture_token((select id from public.capture_tokens where label = 'Claude')), true, 'the owner revokes it');

-- Nobody signed in: no token.
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select set_config('role', 'anon', true);
select throws_ok($$select public.create_connect_token('x')$$, '42501', null, 'a caller who is not signed in cannot make one');

select * from finish();
rollback;
