-- Archive and delete are two things since 2026-12-01. `deleted_at` keeps meaning what it
-- always has, out of the pads, so the watch and every build from before stay right: a row
-- with it is archived. `trashed` on top of it says the row was deleted instead: out of the
-- Archive and of Search, listed under Deleted. Every row archived before this stays
-- archived. Only ever true with `deleted_at`: a client that does not know the column can
-- bring a line back and leave this true, so the write trigger clears it on a live row.
alter table public.nodes add column trashed boolean not null default false;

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
  new.synced_at := clock_timestamp();
  return new;
end;
$$;
