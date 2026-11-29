-- The lines that are out on a boomerang move from under the Later pad row to the root, where
-- the Inbox's lines are, and a recurring item's template with them (2026-11-29).
--
-- A build from before that reads `due` and `repeat`, and tidies them: it takes the day off
-- a line that is out anywhere but under Later, and the rule off a template anywhere else,
-- stamps the rows and wins. A phone runs such a build once more after every release, until
-- the update it fetched is the one it starts on. So the two values are kept in columns that
-- build does not read: it finds lines with no day and no rule, and leaves them alone.
alter table public.nodes add column out_until text;
alter table public.nodes add column repeat_rule text;

update public.nodes set out_until = due, due = null where due is not null;
update public.nodes set repeat_rule = repeat, repeat = null where repeat is not null;

-- What such a build still writes to `due` or `repeat` (it sends a line out, it makes a line
-- recurring) goes to the new columns, so nothing is ever kept in the old ones. It cannot
-- clear the new ones: it sends null for a line it does not know to be out, which says
-- nothing. A build that knows the new columns always sends them, null included.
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
    new.out_until := new.due;
    new.due := null;
  end if;
  if new.repeat is not null then
    new.repeat_rule := new.repeat;
    new.repeat := null;
  end if;
  new.synced_at := clock_timestamp();
  return new;
end;
$$;
