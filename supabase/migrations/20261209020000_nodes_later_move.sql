-- The move that 20261209010000_nodes_later.sql meant to make and did not: its two updates
-- raised no `updated_at`, so `nodes_before_write` dropped every one of them (last write wins:
-- a write that is not newer is refused without a word), and each day stayed in `out_until`
-- and each rule in `repeat_rule`, where a build from before still reads them. The apps were
-- not broken, since they read the old columns when the new ones are empty.
--
-- The move is a function so that the test can run it. It is made with the trigger out of the
-- way, and without a new `updated_at`: the row says nothing new, so it must not win over an
-- edit a device has not sent yet. `synced_at` is new, so every device reads the row again;
-- a build from before then finds no day and no rule on it. No client may call it.
create or replace function public.nodes_move_later()
returns integer
language plpgsql
set search_path = ''
as $$
declare
  moved integer;
begin
  alter table public.nodes disable trigger nodes_before_write;
  update public.nodes set
    later_until = coalesce(later_until, out_until, due),
    out_until = null,
    due = null,
    repeat_plan = coalesce(repeat_plan, repeat_rule, repeat),
    repeat_rule = null,
    repeat = null,
    synced_at = clock_timestamp()
  where out_until is not null or due is not null or repeat_rule is not null or repeat is not null;
  get diagnostics moved = row_count;
  alter table public.nodes enable trigger nodes_before_write;
  return moved;
end;
$$;

revoke all on function public.nodes_move_later() from public, anon, authenticated;

select public.nodes_move_later();
