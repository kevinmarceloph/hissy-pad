-- An hour, and Today, keep their own order (2026-12-10): `slot_rank` is a line's place among
-- the lines of its hour and of its day, whatever pad each lives in. Null until the line is
-- moved there; the clients order such lines as the pads have them. A build from before
-- neither reads nor writes it.
-- (`if not exists`: on the hosted project this one may be run by hand ahead of the
-- migration before it, which waits for a go of its own.)
alter table public.nodes add column if not exists slot_rank text;

-- A line can be given to a day's night: its slot is the day and an N, 'YYYY-MM-DDN'
-- (2026-12-10, Tonight). The check on `slot` has to know the shape before any client writes
-- it, or a device holding such a line cannot push (as on 2026-11-30 with the day alone).
alter table public.nodes drop constraint if exists nodes_slot_check;
alter table public.nodes
  add constraint nodes_slot_check check (
    slot is null
    or slot ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}N?$'
    or slot ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}(\+[0-9]{1,2})?(,[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}(\+[0-9]{1,2})?){0,23}$'
  );
