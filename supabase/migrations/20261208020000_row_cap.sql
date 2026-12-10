-- A per-account row cap (Going public, 2026-12-08): one account cannot fill the database.
--
-- Rows are never hard-deleted, so the cap counts every row an account has, archived and
-- deleted ones included: what it costs to keep is what is stored. It is far above a real
-- outline: 100,000 lines,
-- and 50,000 hours (an hour row is one per hour of a day: 50,000 is over five years).
--
-- Checked once per statement, after it, over the rows it added (a transition table), so a
-- sync push of a thousand rows counts once per account in it, not once per row. An update
-- adds nothing, so only inserts are checked; an upsert's update half is not in `added`.
-- The service role is held to it too (capture, the Telegram demo).
create or replace function public.enforce_row_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  cap bigint := TG_ARGV[0]::bigint;
  who uuid;
  have bigint;
begin
  for who in select distinct user_id from added loop
    execute format('select count(*) from %I.%I where user_id = $1', TG_TABLE_SCHEMA, TG_TABLE_NAME) into have using who;
    if have > cap then
      raise exception 'Row limit reached: % rows in %, the most one account can have is %', have, TG_TABLE_NAME, cap
        using errcode = '54000', hint = 'Delete or export old lines, or write to kevin@marcelo.ph';
    end if;
  end loop;
  return null;
end;
$$;

create trigger nodes_row_cap
  after insert on public.nodes
  referencing new table as added
  for each statement execute function public.enforce_row_cap('100000');

create trigger hour_entries_row_cap
  after insert on public.hour_entries
  referencing new table as added
  for each statement execute function public.enforce_row_cap('50000');

-- The count is a scan of nodes_user_synced_idx and hour_entries' primary key, both led by
-- user_id.
