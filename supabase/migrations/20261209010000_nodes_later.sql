-- A reminder stays in its pad since 2026-12-09: a line sent to Later keeps its parent and
-- its rank and carries the day; from that day on it is listed in Later's Now. A recurring
-- item's template lives in a pad too. A build from before takes the day off a line that is
-- out anywhere but the root, and the rule off such a template (settleBoomerangs, settleRepeats),
-- so it must not see either: the day and the rule move once more, as they did on 2026-11-29,
-- to columns it does not read. `later_rank` is the line's place in Later's own order.
alter table public.nodes add column later_until text;
alter table public.nodes add column later_rank text;
alter table public.nodes add column repeat_plan text;

update public.nodes set later_until = out_until, out_until = null where out_until is not null;
update public.nodes set repeat_plan = repeat_rule, repeat_rule = null where repeat_rule is not null;

-- What a build from before writes to the old columns is moved to the new ones. It cannot take
-- a reminder off: a null there says nothing.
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
  end if;
  new.synced_at := clock_timestamp();
  return new;
end;
$$;
