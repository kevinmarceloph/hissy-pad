-- pgTAP: feedback (feedback, send_feedback(), admin_feedback()). Run with `supabase test db`.
begin;
select plan(16);

-- A is the admin. B sends feedback and has a line.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.test', '', now(), now(), now(), '{}', '{}'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@example.test', '', now(), now(), now(), '{}', '{}');
insert into public.admins (user_id) values ('11111111-1111-1111-1111-111111111111');

create or replace function pg_temp.become(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

set local role anon;
select throws_ok($$select public.send_feedback('hello')$$, '42501', null, 'anon cannot send feedback');
reset role;
select pg_temp.become('');
select throws_ok($$select public.send_feedback('hello')$$, null, null, 'nor a session with no user');
reset role;

select pg_temp.become('22222222-2222-2222-2222-222222222222');
insert into public.nodes (id, parent_id, rank, text, updated_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', null, 'a0', 'a secret line', '2026-12-08T00:00:01Z');
select throws_ok($$select public.send_feedback('   ')$$, '22023', null, 'a feedback of no words is not sent');
select throws_ok($$select public.send_feedback(null)$$, '22023', null, 'nor one of nothing');
select lives_ok($$select public.send_feedback('  The hour picker is hard to find.  ', 'Version 0.2.0 for iOS')$$, 'an account sends a feedback');
select lives_ok($$select public.send_feedback(repeat('x', 5000), repeat('y', 500))$$, 'a long one is cut, not refused');
select throws_ok('select * from public.feedback', '42501', null, 'the account cannot read the table');
select throws_ok($$insert into public.feedback (user_id, message) values ('11111111-1111-1111-1111-111111111111', 'as someone else')$$, '42501', null, 'nor write to it by hand');
select throws_ok('select public.admin_feedback()', '42501', null, 'nor read the list');
reset role;

select is((select count(*)::int from public.feedback where user_id = '22222222-2222-2222-2222-222222222222'), 2, 'both are kept under the account that sent them');
select is((select message from public.feedback where app = 'Version 0.2.0 for iOS'), 'The hour picker is hard to find.', 'the words trimmed, with the build they were typed in');
select is((select char_length(message) * 1000 + char_length(app) from public.feedback where message like 'x%'), 4000300, 'the long one cut to what the table holds');

select pg_temp.become('11111111-1111-1111-1111-111111111111');
create temp table got as select public.admin_feedback() as list;
grant select on got to authenticated;
select is(jsonb_array_length((select list -> 'feedback' from got)), 2, 'the admin reads every feedback');
select is((select list -> 'feedback' -> 0 ->> 'email' from got), 'b@example.test', 'each with who sent it');
-- The privacy page's promise: a feedback is its own words, nothing of what is in the account.
select ok((select list::text from got) !~ 'secret', 'and never a word of the account''s lines');
reset role;

-- An account that is deleted takes its feedback with it.
select pg_temp.become('22222222-2222-2222-2222-222222222222');
select public.delete_my_account();
reset role;
select is((select count(*)::int from public.feedback), 0, 'deleting the account deletes its feedback');

select * from finish();
rollback;
