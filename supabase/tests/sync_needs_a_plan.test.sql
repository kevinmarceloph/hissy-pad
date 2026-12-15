-- pgTAP: paid sync's enforcement. An account that has lapsed reads and cannot write; every
-- other state writes as before. Run with `supabase test db`.
begin;
select plan(17);

-- A is two months old, B is new.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.test', '', now(), now() - interval '60 days', now(), '{}', '{}'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@example.test', '', now(), now(), now(), '{}', '{}');

create or replace function pg_temp.become(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

-- Billing has not opened: A writes everything, as before.
select pg_temp.become('11111111-1111-1111-1111-111111111111');
select ok(public.can_sync(), 'before billing opens, an account may write');
select lives_ok($$insert into public.nodes (id, parent_id, rank, text, updated_at) values ('aaaaaaaa-0000-0000-0000-000000000001', null, 'a0', 'a line', '2026-12-15T00:00:01Z')$$, 'a line');
select lives_ok($$insert into public.hour_entries (day, hour, note, updated_at) values ('2026-12-15', 9, 'work', 1000)$$, 'an hour');
select lives_ok($$insert into public.hour_settings (key, value, updated_at) values ('day.start', '6', 1000)$$, 'a setting');
select lives_ok($$insert into public.hour_flags (id, label, position, updated_at) values ('f1', 'Flag', 0, 1000)$$, 'a flag');
reset role;

-- It opened forty days ago: A's free days are over, B's are not.
update public.billing set opened_at = now() - interval '40 days';

select pg_temp.become('11111111-1111-1111-1111-111111111111');
select ok(not public.can_sync(), 'a lapsed account may not write');
select is((select count(*)::int from public.nodes), 1, 'it still reads its lines');
select is((select count(*)::int from public.hour_entries), 1, 'and its hours');
select throws_ok($$insert into public.nodes (id, parent_id, rank, text, updated_at) values ('aaaaaaaa-0000-0000-0000-000000000002', null, 'a1', 'another', '2026-12-15T00:00:02Z')$$, '42501', null, 'a new line is refused');
select throws_ok($$insert into public.nodes (id, parent_id, rank, text, updated_at) values ('aaaaaaaa-0000-0000-0000-000000000001', null, 'a0', 'edited', '2026-12-15T00:00:03Z')
  on conflict (id) do update set text = excluded.text, updated_at = excluded.updated_at$$, '42501', null, 'an upsert of a line it has is refused, as a device sends it');
select throws_ok($$update public.nodes set text = 'edited', updated_at = '2026-12-15T00:00:04Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001'$$, '42501', null, 'and so is an update');
select throws_ok($$insert into public.hour_entries (day, hour, note, updated_at) values ('2026-12-15', 10, 'more', 2000)$$, '42501', null, 'an hour is refused');
select throws_ok($$insert into public.hour_settings (key, value, updated_at) values ('chime.minutes', '0', 2000)$$, '42501', null, 'a setting is refused');
select throws_ok($$insert into public.hour_flags (id, label, position, updated_at) values ('f2', 'Flag', 1, 2000)$$, '42501', null, 'a flag is refused');
reset role;
select is((select text from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'a line', 'nothing was changed');

-- B, on its free days, writes.
select pg_temp.become('22222222-2222-2222-2222-222222222222');
select lives_ok($$insert into public.nodes (id, parent_id, rank, text, updated_at) values ('bbbbbbbb-0000-0000-0000-000000000001', null, 'a0', 'a line', '2026-12-15T00:00:01Z')$$, 'an account on its free days writes');
reset role;

-- A subscribes, and writes again.
select public.apply_paddle_subscription('11111111-1111-1111-1111-111111111111', 'sub_1', 'ctm_1', 'pri_1', 'active', now() + interval '1 month', null, now());
select pg_temp.become('11111111-1111-1111-1111-111111111111');
select lives_ok($$update public.nodes set text = 'edited', updated_at = '2026-12-15T00:00:05Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001'$$, 'a subscribed account writes again');
reset role;

select * from finish();
rollback;
