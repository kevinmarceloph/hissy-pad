-- pgTAP: the per-account row cap (row_cap migration). Run with `supabase test db`.
begin;
select plan(6);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.test', '', now(), now(), now(), '{}', '{}'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@example.test', '', now(), now(), now(), '{}', '{}');

create or replace function pg_temp.become(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

-- The cap is the trigger's argument: a small one here, so the test writes a few rows.
drop trigger nodes_row_cap on public.nodes;
create trigger nodes_row_cap after insert on public.nodes referencing new table as added
  for each statement execute function public.enforce_row_cap('5');
drop trigger hour_entries_row_cap on public.hour_entries;
create trigger hour_entries_row_cap after insert on public.hour_entries referencing new table as added
  for each statement execute function public.enforce_row_cap('3');

select pg_temp.become('11111111-1111-1111-1111-111111111111');
select lives_ok($$insert into public.nodes (id, parent_id, rank, text, deleted_at, updated_at)
  select gen_random_uuid(), null, 'a' || i, 'line ' || i, case when i = 1 then '2026-12-01T00:00:00Z'::timestamptz end, '2026-12-08T00:00:01Z'
  from generate_series(1, 5) i$$, 'up to the cap in one push, a deleted row among them');
select throws_ok($$insert into public.nodes (id, parent_id, rank, text, updated_at) values (gen_random_uuid(), null, 'b0', 'one more', '2026-12-08T00:00:01Z')$$,
  '54000', null, 'one row past it is refused (deleted rows count)');
select lives_ok($$update public.nodes set text = 'edited', updated_at = '2026-12-08T00:00:02Z'$$, 'an account at the cap can still edit its rows');

select pg_temp.become('22222222-2222-2222-2222-222222222222');
select lives_ok($$insert into public.nodes (id, parent_id, rank, text, updated_at) values (gen_random_uuid(), null, 'a0', 'mine', '2026-12-08T00:00:01Z')$$,
  'another account is counted on its own');

select lives_ok($$insert into public.hour_entries (day, hour, updated_at) select '2026-12-08', h, 1000 from generate_series(0, 2) h$$, 'hours up to their cap');
select throws_ok($$insert into public.hour_entries (day, hour, updated_at) values ('2026-12-08', 3, 1000)$$, '54000', null, 'and not past it');

select * from finish();
rollback;
