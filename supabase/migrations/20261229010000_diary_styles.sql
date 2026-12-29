-- The Diary's rich text (2026-12-29): a paragraph's styles are stretches of its text, beside
-- it, never symbols in it (packages/core/src/diarydoc.ts):
--   styles      a paragraph only: { bold: [[from, to]], italic: ..., underline, strike,
--               highlight, code }. The app reads and cleans it. '{}' for none, and for
--               every row from before.
-- A build from before does not send the column, so its writes leave it as it is.

alter table public.diary_entries
  add column styles jsonb not null default '{}'::jsonb
    check (jsonb_typeof(styles) = 'object' and pg_column_size(styles) <= 32768);
