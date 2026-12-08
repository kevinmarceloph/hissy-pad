-- A pad and a category are one thing since 2026-12-09: the pad carries its own look, and a
-- line's category is the pad it lives in. So a pad row, and a sub-pad (a header line at the
-- top level of a pad), can hold an icon (one emoji) and a color (a key of the app's palette,
-- free text for the reason hour_categories.color is: an older schema must not reject a color
-- a newer app added). Null for none. A pad row can also be left out of the list of pads
-- (`hidden`). The `category` column stays for now: it is read until each account's lines have
-- been moved to their pads, and dropped after.
alter table public.nodes add column icon text check (icon is null or char_length(icon) <= 16);
alter table public.nodes add column color text check (color is null or char_length(color) between 1 and 16);
alter table public.nodes add column hidden boolean not null default false;

-- Only a pad or a header carries a look and only a pad is hidden: a client that does not
-- know the columns can turn a pad back into a line and leave them set.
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
