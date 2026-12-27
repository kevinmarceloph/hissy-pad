-- A sub item's own pad (2026-12-27): a line under another line can be of another pad than
-- that line's, and stays where it is. `home` is that pad: the id of a pad's or a sub-pad's
-- row, or 'inbox' for the Inbox; null on every line that is of the place it lives in, which
-- is every row from before. Text, not a uuid with a reference: 'inbox' is no row, rows are
-- never hard-deleted, and a home whose pad is gone is read as none by the clients (core's
-- homeRow).
alter table public.nodes add column if not exists home text check (home is null or char_length(home) between 1 and 36);

-- A pad has no home: a client that does not know the column can make a line a pad and leave
-- it set. The write trigger, as 20261227000000_nodes_pad_type.sql left it, with that one
-- step more.
create or replace function public.nodes_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.updated_at <= old.updated_at then
      return null;
    end if;
    new.user_id := old.user_id;
  end if;
  if new.due is not null then
    new.later_until := new.due;
    new.due := null;
  end if;
  if new.out_until is not null then
    new.later_until := new.out_until;
    new.out_until := null;
  end if;
  if new.repeat is not null then
    new.repeat_plan := new.repeat;
    new.repeat := null;
  end if;
  if new.repeat_rule is not null then
    new.repeat_plan := new.repeat_rule;
    new.repeat_rule := null;
  end if;
  if tg_op = 'UPDATE' and old.repeat_plan is not null and new.repeat_plan is distinct from old.repeat_plan
    and public.rule_needs(old.repeat_plan) > public.client_data_version() then
    new.repeat_plan := old.repeat_plan;
    new.later_until := old.later_until;
    new.later_rank := old.later_rank;
  end if;
  if new.later_until is null then
    new.later_rank := null;
  end if;
  if not new.done then
    new.cancelled := false;
  end if;
  if new.deleted_at is null then
    new.trashed := false;
  end if;
  if not new.pad and not new.header then
    new.icon := null;
    new.color := null;
  end if;
  if not new.pad then
    new.hidden := false;
    new.pad_type := null;
  end if;
  if new.pad then
    new.home := null;
  end if;
  new.synced_at := clock_timestamp();
  return new;
end;
$$;
