-- pgTAP: RLS and last-write-wins on public.nodes. Run with `supabase test db`.
begin;
select plan(83);

-- Two users, created directly (no GoTrue in a db test).
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.test', '', now(), now(), now(), '{}', '{}'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@example.test', '', now(), now(), now(), '{}', '{}');

create or replace function pg_temp.become(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

-- A writes a row; user_id defaults to A.
select pg_temp.become('11111111-1111-1111-1111-111111111111');
insert into public.nodes (id, parent_id, rank, text, updated_at)
values ('aaaaaaaa-0000-0000-0000-000000000001', null, 'a0', 'hello', '2026-10-28T00:00:01Z');

select is((select user_id::text from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  '11111111-1111-1111-1111-111111111111', 'user_id defaults to the caller');
select is((select count(*) from public.nodes), 1::bigint, 'A sees A''s row');

-- A cannot plant a row on B.
select throws_ok(
  $$ insert into public.nodes (id, user_id, rank, text, updated_at)
     values ('aaaaaaaa-0000-0000-0000-000000000009', '22222222-2222-2222-2222-222222222222', 'a0', 'x', now()) $$,
  '42501', null, 'insert with another user_id is rejected by RLS');

-- B sees nothing and cannot touch A's row.
select pg_temp.become('22222222-2222-2222-2222-222222222222');
select is((select count(*) from public.nodes), 0::bigint, 'B sees none of A''s rows');
update public.nodes set text = 'hijack', updated_at = '2030-01-01T00:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select pg_temp.become('11111111-1111-1111-1111-111111111111');
select is((select text from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'hello', 'B''s update did not apply');

-- Last write wins on updated_at, enforced by the trigger.
update public.nodes set text = 'stale', updated_at = '2026-10-28T00:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select text from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'hello', 'an older updated_at is dropped');
update public.nodes set text = 'same', updated_at = '2026-10-28T00:00:01Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select text from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'hello', 'an equal updated_at is dropped too');

select synced_at as before_sync from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001' \gset
update public.nodes set text = 'newer', updated_at = '2026-10-28T00:00:02Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select text from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'newer', 'a newer updated_at applies');
select ok((select synced_at from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001') > :'before_sync'::timestamptz,
  'synced_at advances on a real update');

-- The owner cannot be changed by the client.
update public.nodes set user_id = '22222222-2222-2222-2222-222222222222', updated_at = '2026-10-28T00:00:03Z'
  where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select user_id::text from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  '11111111-1111-1111-1111-111111111111', 'user_id cannot be reassigned');

-- Upsert is how clients push: a replayed batch is harmless.
insert into public.nodes (id, parent_id, rank, text, updated_at)
values ('aaaaaaaa-0000-0000-0000-000000000001', null, 'a0', 'replayed older', '2026-10-28T00:00:01Z')
on conflict (id) do update set text = excluded.text, updated_at = excluded.updated_at, rank = excluded.rank, parent_id = excluded.parent_id;
select is((select text from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'newer', 'replaying an older upsert changes nothing');

-- Tombstones are the only deletion.
select throws_ok(
  $$ delete from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
  '42501', null, 'DELETE is revoked for authenticated');
update public.nodes set deleted_at = '2026-10-28T00:00:04Z', updated_at = '2026-10-28T00:00:04Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select isnt((select deleted_at from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), null, 'tombstone applies');

-- Pads: a root row with the flag; the column defaults to false and survives a write
-- from a client that does not send it (an older build editing the pad's name).
insert into public.nodes (id, parent_id, rank, text, pad, updated_at)
values ('aaaaaaaa-0000-0000-0000-000000000002', null, 'a1', 'Work', true, '2026-11-02T00:00:00Z');
select is((select pad from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000002'), true, 'a pad row keeps its flag');
select is((select pad from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), false, 'pad defaults to false');
insert into public.nodes (id, parent_id, rank, text, updated_at)
values ('aaaaaaaa-0000-0000-0000-000000000002', null, 'a1', 'Work, renamed', '2026-11-02T00:00:01Z')
on conflict (id) do update set text = excluded.text, updated_at = excluded.updated_at, rank = excluded.rank, parent_id = excluded.parent_id;
select is((select text || ':' || pad::text from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000002'), 'Work, renamed:true',
  'an upsert without the pad column leaves the flag alone');

-- done_at: nullable timestamptz, written and cleared by the client like any other column.
select has_column('public', 'nodes', 'done_at', 'nodes has done_at');
select col_type_is('public', 'nodes', 'done_at', 'timestamp with time zone', 'done_at is timestamptz');
update public.nodes set done = true, done_at = '2026-11-02T00:00:05Z', updated_at = '2026-11-02T00:00:05Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select done_at from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), '2026-11-02T00:00:05Z'::timestamptz, 'done_at round-trips');

-- slot: the hour a line is assigned to, 'YYYY-MM-DDTHH'; null by default, shape checked.
select is((select slot from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), null, 'slot defaults to null');
update public.nodes set slot = '2026-11-23T09', updated_at = '2026-11-23T00:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select slot from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), '2026-11-23T09', 'slot round-trips');
select throws_ok(
  $$ update public.nodes set slot = '9am Monday', updated_at = '2026-11-23T00:00:01Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
  '23514', null, 'a slot that is not a day and an hour is rejected');
update public.nodes set slot = '2026-11-23T22+4', updated_at = '2026-11-23T00:00:02Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select slot from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), '2026-11-23T22+4', 'a run of hours round-trips');
select throws_ok(
  $$ update public.nodes set slot = '2026-11-23T22+', updated_at = '2026-11-23T00:00:03Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
  '23514', null, 'a run without its length is rejected');
update public.nodes set slot = '2026-11-23T09,2026-11-23T14+2', updated_at = '2026-11-23T00:00:04Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select slot from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), '2026-11-23T09,2026-11-23T14+2', 'hours apart round-trip');
update public.nodes set slot = '2026-11-23', updated_at = '2026-11-23T00:00:04.500Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select slot from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), '2026-11-23', 'a day with no hour round-trips');
select throws_ok(
  $$ update public.nodes set slot = '2026-11-23T09,', updated_at = '2026-11-23T00:00:05Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
  '23514', null, 'a list that ends on a comma is rejected');

-- A pad is the category since 2026-12-09: the old column, Hours' own on an hour and its list are dropped.
select hasnt_column('public', 'nodes', 'category', 'the category column is dropped');
select hasnt_column('public', 'hour_entries', 'category', 'an hour''s category column is dropped');
select hasnt_table('public', 'hour_categories', 'Hours'' category list is dropped');

-- doing: the middle state, false by default.
select is((select doing from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), false, 'doing defaults to false');
update public.nodes set doing = true, updated_at = '2026-11-24T01:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select doing from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), true, 'doing round-trips');

-- pinned: kept at the top of its pad, false by default.
select is((select pinned from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), false, 'pinned defaults to false');
update public.nodes set pinned = true, updated_at = '2026-11-25T00:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select pinned from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), true, 'pinned round-trips');

-- divider: a section divider, false by default.
select is((select divider from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), false, 'divider defaults to false');
update public.nodes set divider = true, updated_at = '2026-11-25T00:00:00.5Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select divider from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), true, 'divider round-trips');

-- count_hidden: a pad's tab leaves out its count, false by default.
select is((select count_hidden from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), false, 'count_hidden defaults to false');
update public.nodes set count_hidden = true, updated_at = '2026-11-25T01:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select count_hidden from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), true, 'count_hidden round-trips');

-- due and fresh (Boomerang): out until a day, then back with a mark.
select is((select due from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), null, 'due defaults to null');
select is((select fresh from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), false, 'fresh defaults to false');
update public.nodes set due = '2026-12-01', fresh = true, updated_at = '2026-11-25T02:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select later_until from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), '2026-12-01', 'a day written to due (a build from before 2026-11-29) is kept in later_until');
select is((select fresh from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), true, 'fresh round-trips');

-- repeat and origin (recurring items): a template's rule, and the template an instance came from.
select is((select repeat from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), null, 'repeat defaults to null');
select is((select origin from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), null, 'origin defaults to null');
update public.nodes set repeat = '{"mode":"every","n":1,"unit":"w"}', origin = 'aaaaaaaa-0000-0000-0000-000000000002', updated_at = '2026-11-27T02:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select repeat_plan from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), '{"mode":"every","n":1,"unit":"w"}', 'a rule written to repeat is kept in repeat_plan');
select is((select origin from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'aaaaaaaa-0000-0000-0000-000000000002', 'origin round-trips');

-- cancelled: a line done as dropped. False by default, and never true on a line that is not done.
select is((select cancelled from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), false, 'cancelled defaults to false');
update public.nodes set done = true, cancelled = true, updated_at = '2026-12-01T00:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select cancelled from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), true, 'cancelled round-trips on a done line');
update public.nodes set done = false, updated_at = '2026-12-01T01:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select cancelled from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), false, 'a write that takes done away (a client that does not know cancelled) clears it');

-- trashed: a row deleted, not archived. False by default, and never true on a live row.
select is((select trashed from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), false, 'trashed defaults to false');
update public.nodes set deleted_at = '2026-12-01T02:00:00Z', trashed = true, updated_at = '2026-12-01T02:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select trashed from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), true, 'trashed round-trips on a row that is out of the pads');
update public.nodes set deleted_at = null, updated_at = '2026-12-01T03:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select trashed from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), false, 'a write that brings the row back (a client that does not know trashed) clears it');

-- icon, color, hidden: a pad's own look and whether it is listed (2026-12-09). Null and false
-- by default; a look only on a pad or a header, hidden only on a pad.
select is((select icon is null and color is null and not hidden from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), true, 'icon and color default to null, hidden to false');
update public.nodes set pad = true, icon = '📕', color = 'moss', hidden = true, updated_at = '2026-12-09T00:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select icon || ' ' || color from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), '📕 moss', 'a pad keeps its icon and color');
select is((select hidden from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), true, 'a pad can be hidden');
update public.nodes set pad = false, header = true, updated_at = '2026-12-09T01:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select icon is not null and not hidden from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), true, 'a header keeps its look, and only a pad stays hidden');
update public.nodes set header = false, updated_at = '2026-12-09T02:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select icon is null and color is null from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), true, 'a plain line carries no look');

-- later_until, later_rank, repeat_plan (2026-12-09): a build from before writes the day and
-- the rule to out_until and repeat_rule, and cannot take them off.
update public.nodes set out_until = '2026-12-20', later_rank = 'a0', repeat_rule = '{"mode":"every","n":2,"unit":"d"}', updated_at = '2026-12-09T03:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select later_until || ' ' || coalesce(out_until, '-') from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), '2026-12-20 -', 'a day written to out_until is kept in later_until');
select is((select repeat_plan from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), '{"mode":"every","n":2,"unit":"d"}', 'a rule written to repeat_rule is kept in repeat_plan');
update public.nodes set out_until = null, text = 'edited by an old build', updated_at = '2026-12-09T04:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select later_until from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), '2026-12-20', 'a build from before cannot take the reminder off');
update public.nodes set later_until = null, updated_at = '2026-12-09T05:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select later_rank from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), null, 'a line with no reminder has no place in Later');

-- The days and rules left in the old columns are moved by nodes_move_later() (2026-12-09: the
-- updates in the migration before it raised no updated_at, so the trigger dropped them all).
-- As the owner from here on: the move is the owner's, and so is a trigger switched off.
reset role;
alter table public.nodes disable trigger nodes_before_write;
update public.nodes set out_until = '2026-12-24', later_until = null, repeat_rule = '{"mode":"every","n":3,"unit":"d"}', repeat_plan = null where id = 'aaaaaaaa-0000-0000-0000-000000000001';
alter table public.nodes enable trigger nodes_before_write;
update public.nodes set later_until = out_until, out_until = null where out_until is not null;
select is((select out_until from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), '2026-12-24', 'an update with no newer stamp moves nothing: what the first migration did');
select is(public.nodes_move_later(), 1, 'the move takes the one row that has a day or a rule in an old column');
select is((select later_until || ' ' || coalesce(out_until, '-') from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), '2026-12-24 -', 'the day is in later_until, and out_until is empty');
select is((select repeat_plan || ' ' || coalesce(repeat_rule, '-') from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), '{"mode":"every","n":3,"unit":"d"} -', 'the rule is in repeat_plan, and repeat_rule is empty');
select is((select updated_at from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), '2026-12-09T05:00:00Z', 'the move leaves updated_at alone: it must not win over an edit not sent yet');
update public.nodes set text = 'older', updated_at = '2026-12-09T04:30:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select isnt((select text from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'older', 'last write wins again after the move');
select is(has_function_privilege('authenticated', 'public.nodes_move_later()', 'execute'), false, 'a signed-in user cannot run the move');

-- slot_rank (2026-12-10): a line's place in its hour's and its day's own order.
select is((select slot_rank from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), null, 'slot_rank defaults to null');
update public.nodes set slot = '2026-12-10N', slot_rank = 'a0', updated_at = '2026-12-10T00:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select slot || ' ' || slot_rank from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), '2026-12-10N a0', 'a line keeps a night and its place in the day');

-- checkbox (2026-12-23): a bullet with a box to tick, false by default.
select is((select checkbox from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), false, 'checkbox defaults to false');
update public.nodes set checkbox = true, updated_at = '2026-12-23T00:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select checkbox from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), true, 'checkbox round-trips');

-- pad_type (2026-12-27): a pad is a Project (null), a List or a Habit. Only a pad row has one.
select is((select pad_type from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), null, 'pad_type defaults to null');
update public.nodes set pad = true, pad_type = 'habit', updated_at = '2026-12-27T00:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select pad_type from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'habit', 'a pad keeps its type');
update public.nodes set pad = false, updated_at = '2026-12-27T01:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select pad_type from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), null, 'a row that is no pad has no type');
select throws_ok($$update public.nodes set pad = true, pad_type = 'a type far too long to be one', updated_at = '2026-12-27T02:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001'$$, '23514', null, 'a type is a short word');

-- home (2026-12-27): a sub item's own pad, the id of a pad's or a sub-pad's row or 'inbox'. A pad row has none.
select is((select home from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), null, 'home defaults to null');
update public.nodes set pad = false, home = 'inbox', updated_at = '2026-12-27T03:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select home from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'inbox', 'a line keeps its home');
update public.nodes set pad = true, updated_at = '2026-12-27T04:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select home from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), null, 'a pad has no home');
select throws_ok($$update public.nodes set pad = false, home = 'something far too long to be the id of a row', updated_at = '2026-12-27T05:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001'$$, '23514', null, 'a home is an id or a short word');

-- listed (2026-12-31): whether a row is shown in the lists of pads. Null until a client says it; the server keeps what it is given.
select is((select listed from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), null, 'listed defaults to null');
update public.nodes set listed = false, updated_at = '2026-12-31T00:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select listed from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), false, 'a row keeps that it is not listed');
update public.nodes set listed = true, updated_at = '2026-12-31T01:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select listed from public.nodes where id = 'aaaaaaaa-0000-0000-0000-000000000001'), true, 'listed round-trips');

select * from finish();
rollback;
