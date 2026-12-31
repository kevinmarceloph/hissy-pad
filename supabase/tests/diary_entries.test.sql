-- pgTAP: RLS, last-write-wins and the shape of public.diary_entries. Run with `supabase test db`.
begin;
select plan(15);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.test', '', now(), now(), now(), '{}', '{}'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@example.test', '', now(), now(), now(), '{}', '{}');

create or replace function pg_temp.become(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

create or replace function pg_temp.text_of(k text) returns text language sql as $$
  select text from public.diary_entries where id = k
$$;

-- A locks a paragraph.
select pg_temp.become('11111111-1111-1111-1111-111111111111');
insert into public.diary_entries (id, kind, at, text, updated_at) values ('p1', 'para', 1000, 'What matters this week', 1000);
select is((select user_id::text from public.diary_entries where id = 'p1'),
  '11111111-1111-1111-1111-111111111111', 'user_id defaults to the caller');
select is((select links::text from public.diary_entries where id = 'p1'), '[]', 'a paragraph starts with no links');

-- The same row from another device: equal updated_at, the first stays; a newer one lands;
-- a stale one after it is dropped.
insert into public.diary_entries (id, kind, at, text, updated_at) values ('p1', 'para', 1000, 'Another device', 1000)
on conflict (user_id, id) do update set text = excluded.text, updated_at = excluded.updated_at;
select is(pg_temp.text_of('p1'), 'What matters this week', 'an equal updated_at does not replace the row');
insert into public.diary_entries (id, kind, at, text, title, links, updated_at)
values ('p1', 'para', 1000, 'What matters this week', 'Priorities', '[{"from":0,"to":4,"line":"abc"}]', 2000)
on conflict (user_id, id) do update set title = excluded.title, links = excluded.links, updated_at = excluded.updated_at;
select is((select title from public.diary_entries where id = 'p1'), 'Priorities', 'a newer write lands');
update public.diary_entries set text = 'stale', updated_at = 1999 where id = 'p1';
select is(pg_temp.text_of('p1'), 'What matters this week', 'an older updated_at is dropped');

-- A comment on it, and its tombstone.
insert into public.diary_entries (id, kind, at, text, about, updated_at) values ('n1', 'note', 3000, 'A comment', 'p1', 3000);
update public.diary_entries set deleted_at = 4000, updated_at = 4000 where id = 'n1';
select is((select deleted_at from public.diary_entries where id = 'n1'), 4000::bigint, 'a row is removed with a tombstone');

select throws_ok($$ insert into public.diary_entries (id, kind, text, updated_at) values ('x1', 'essay', 'x', 1) $$,
  '23514', null, 'an unknown kind is rejected');
select throws_ok($$ insert into public.diary_entries (id, text, links, updated_at) values ('x2', 'x', '{}', 1) $$,
  '23514', null, 'links that are no list are rejected');
select throws_ok($$ insert into public.diary_entries (id, text, updated_at) values ('no spaces', 'x', 1) $$,
  '23514', null, 'an id that is no id is rejected');
-- A paragraph's styles: {} for a row that says none, and only ever an object.
select is((select styles from public.diary_entries where id = 'p1'), '{}'::jsonb, 'a row with no styles has none');
update public.diary_entries set styles = '{"bold":[[0,4]]}', updated_at = 5000 where id = 'p1';
select is((select styles -> 'bold' -> 0 ->> 1 from public.diary_entries where id = 'p1'), '4', 'styles are kept as they are sent');
select throws_ok($$ insert into public.diary_entries (id, text, styles, updated_at) values ('x3', 'x', '[]', 1) $$,
  '23514', null, 'styles that are no object are rejected');
select throws_ok($$ delete from public.diary_entries $$, '42501', null, 'clients cannot delete');

-- B sees none of A's diary.
select pg_temp.become('22222222-2222-2222-2222-222222222222');
select is((select count(*) from public.diary_entries), 0::bigint, 'B sees none of A''s diary');

select set_config('request.jwt.claims', '', true);
select set_config('role', 'anon', true);
select throws_ok($$ select count(*) from public.diary_entries $$, '42501', null, 'anon has no access');

select * from finish();
rollback;
