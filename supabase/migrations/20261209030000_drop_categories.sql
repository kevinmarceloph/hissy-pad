-- A pad is the category since 2026-12-09 (PLAN.md, "Pads and categories become one", part 4):
-- a line's category is the pad or sub-pad it lives in, and no client reads or writes the old
-- one any more. So the old places go: the line's own column, the hour's own column, and
-- Hours' list of categories.
--
-- Run this only once every device runs the code that no longer names them, and the capture
-- and telegram functions are deployed from it: an older client's push sends `category` and
-- would be refused as a whole.
--
-- node_history keeps what a write to nodes replaced as JSON by column name, so the old
-- values of nodes.category stay readable there for its 30 days. The other two are gone
-- with this.
alter table public.nodes drop column if exists category;
alter table public.hour_entries drop column if exists category;
drop table if exists public.hour_categories;
