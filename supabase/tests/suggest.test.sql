-- pgTAP: suggestions' daily count (suggest_runs, suggest_take()). Run with `supabase test db`.
begin;
select plan(10);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.test', '', now(), now(), now(), '{}', '{}'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@example.test', '', now(), now(), now(), '{}', '{}');

create or replace function pg_temp.become(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

select is(public.suggest_take('11111111-1111-1111-1111-111111111111', 2), 1, 'the first ask of the day leaves one of two');
select is(public.suggest_take('11111111-1111-1111-1111-111111111111', 2), 0, 'the second leaves none');
select is(public.suggest_take('11111111-1111-1111-1111-111111111111', 2), -1, 'the third is turned away');
select is((select runs from public.suggest_runs where user_id = '11111111-1111-1111-1111-111111111111'), 2, 'and is not counted');
select is(public.suggest_take('22222222-2222-2222-2222-222222222222', 2), 1, 'another account has its own count');

-- A day that is over is not counted against today, and is swept once it is two days old.
update public.suggest_runs set day = day - 3 where user_id = '11111111-1111-1111-1111-111111111111';
select is(public.suggest_take('11111111-1111-1111-1111-111111111111', 2), 1, 'a new day starts from nothing');
select is((select count(*)::int from public.suggest_runs where user_id = '11111111-1111-1111-1111-111111111111'), 1, 'and the old day is gone');

select pg_temp.become('11111111-1111-1111-1111-111111111111');
select throws_ok('select * from public.suggest_runs', '42501', null, 'the account cannot read the table');
select throws_ok($$select public.suggest_take('11111111-1111-1111-1111-111111111111', 1000)$$, '42501', null, 'nor count for itself');
reset role;

delete from auth.users where id = '22222222-2222-2222-2222-222222222222';
select is((select count(*)::int from public.suggest_runs where user_id = '22222222-2222-2222-2222-222222222222'), 0, 'a deleted account takes its count with it');

select * from finish();
rollback;
