-- The Diary (2026-12-29): free writing, a paragraph at a time. A row is a locked paragraph
-- or a comment on one (packages/core/src/diary.ts). Synced like the hours tables: one row on
-- its own, updated_at is the client clock in ms, last write wins (hours_before_write),
-- synced_at is the server's, and clients never delete: deleted_at is the tombstone.
--   kind        'para' or 'note'
--   at          when it was started, ms: a paragraph's place in the diary
--   about       a note: the paragraph it is on. A paragraph: the earlier one it answers.
--   title       a paragraph only: null goes on under the title before it, words start a
--               title, '' ends the one before
--   links       a paragraph only: [{ from, to, line }], the stretches of its text that are
--               lines of the pads (ids of nodes). The app reads and cleans them, so no
--               foreign key: a line that is gone is a link to nothing.
-- The paragraph being written is on its device alone and is no row until Enter locks it.

create table public.diary_entries (
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id          text not null check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  kind        text not null default 'para' check (kind in ('para', 'note')),
  at          bigint not null default 0,
  text        text not null default '' check (char_length(text) <= 20000),
  about       text check (about is null or about ~ '^[A-Za-z0-9_-]{1,64}$'),
  title       text check (title is null or char_length(title) <= 120),
  links       jsonb not null default '[]'::jsonb check (jsonb_typeof(links) = 'array' and pg_column_size(links) <= 16384),
  deleted_at  bigint,
  updated_at  bigint not null,
  synced_at   timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create index diary_entries_user_synced_idx on public.diary_entries (user_id, synced_at);

create trigger diary_entries_before_write
  before insert or update on public.diary_entries
  for each row execute function public.hours_before_write();

-- One account cannot fill the database: 100,000 paragraphs and comments, as for lines.
create trigger diary_entries_row_cap
  after insert on public.diary_entries
  referencing new table as added
  for each statement execute function public.enforce_row_cap('100000');

alter table public.diary_entries enable row level security;

create policy "own rows: select" on public.diary_entries
  for select to authenticated
  using (user_id = (select auth.uid()));

-- A lapsed account reads and does not write (20261215020000_sync_needs_a_plan.sql).
create policy "own rows: insert" on public.diary_entries
  for insert to authenticated
  with check (user_id = (select auth.uid()) and (select public.can_sync()));

create policy "own rows: update" on public.diary_entries
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and (select public.can_sync()));

-- A build below the floor reads and writes nothing new (20261215030000_client_floor.sql).
create policy "current clients: insert" on public.diary_entries
  as restrictive for insert to authenticated
  with check ((select public.client_current()));

create policy "current clients: update" on public.diary_entries
  as restrictive for update to authenticated
  using (true)
  with check ((select public.client_current()));

-- A device that was signed out reads and writes nothing (20261224010000_devices.sql).
create policy "live sessions" on public.diary_entries
  as restrictive for all to authenticated
  using ((select public.session_live()))
  with check ((select public.session_live()));

revoke all on public.diary_entries from anon, authenticated;
grant select, insert, update on public.diary_entries to authenticated;

alter publication supabase_realtime add table public.diary_entries;
