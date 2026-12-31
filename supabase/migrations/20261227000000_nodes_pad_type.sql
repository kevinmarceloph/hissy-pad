-- Pad Types (2026-12-27): a pad is a Project, a List or a Habit, and the list of pads is
-- grouped by it. The type is a word on the pad's row, null for a Project, so every pad from
-- before is one with nothing written. Free text for the reason `color` is: an older schema
-- must not reject a type a newer app added. The clients read a word they do not know as a
-- Project (padTypeOf in core) and keep it on the row.
alter table public.nodes add column if not exists pad_type text check (pad_type is null or char_length(pad_type) between 1 and 16);

-- Only a pad has a type: a client that does not know the column can turn a pad back into a
-- line and leave it set. The write trigger, as 20261215030000_client_floor.sql left it, with
-- that one step more.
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
  new.synced_at := clock_timestamp();
  return new;
end;
$$;
