-- A line can be given to a day with no hour: its slot is the day alone, 'YYYY-MM-DD'
-- (2026-11-29, Today as a view). The check on `slot` only knew hours, so a device holding
-- such a line could not push ("violates check constraint nodes_slot_check", 2026-11-30).
-- Hours keep their shapes, so every row already stored still passes.
alter table public.nodes drop constraint if exists nodes_slot_check;
alter table public.nodes
  add constraint nodes_slot_check check (
    slot is null
    or slot ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    or slot ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}(\+[0-9]{1,2})?(,[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}(\+[0-9]{1,2})?){0,23}$'
  );
