-- A line done as dropped, not finished (2026-12-01): drawn with its own mark, counted as
-- done. Only ever true on a done line. A client that does not know the column (the watch,
-- a build from before) can take a line's done away and leave this true, so the write
-- trigger clears it on any row that is not done.
alter table public.nodes add column cancelled boolean not null default false;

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
  new.synced_at := clock_timestamp();
  return new;
end;
$$;
