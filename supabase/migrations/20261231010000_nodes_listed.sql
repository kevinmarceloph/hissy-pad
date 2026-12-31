-- A row that is listed (2026-12-31): the pads become one tree, and what makes a row a pad is
-- to be that it is shown in the lists of pads and is a place lines can be moved to, whatever
-- its depth. `listed` is that designation: true or false once it was said for a row, null
-- while it was not, which is every row from before and every row a client that does not know
-- the column writes. The clients read a null as what was always listed, a pad's row or a
-- header at the top level of the Inbox or of a pad (core's isListed), so nothing is filled in
-- here. This is the first step: the column is stored and synced, and no client writes it yet.
-- The write trigger has nothing to do for it.
alter table public.nodes add column if not exists listed boolean;
