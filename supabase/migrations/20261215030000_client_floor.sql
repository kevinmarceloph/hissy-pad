-- Old builds leave new data alone (2026-12-15; PLAN.md, "Old builds leave new data alone").
-- A build from before the month's weekdays read such a repeat rule as plain dates and wrote
-- it back without them. Three things here, each of which does nothing until it is asked to:
--
-- 1. A client says which shapes of data it can read: `hissypad-data/N` in the
--    `X-Client-Info` header, N a whole number (DATA_VERSION in packages/core/src/version.ts;
--    a header supabase-js sends anyway, so a browser is already let send it). A build from
--    before says the library's name there, which is 1.
-- 2. A repeat rule says the version it needs (`v` in its JSON; none is 1). A write from a
--    client below that keeps the rule and the day the server has: the rest of the row is
--    taken, and `synced_at` is new, so the device reads the row back and its copy gives way.
-- 3. A floor: `client_floor` holds the least data version that may write (`data`, 1 to
--    start: nobody is held back) and the least version of each platform's app (`ios`,
--    `android`, `mac`), which the apps read through sync_floor() and hold themselves to.
--    Written by hand and by nothing else; raising it is a decision, never part of a change.

-- The version the caller says it reads. 1 for a client that says nothing or says nonsense.
-- Whatever does not come through the API (a migration, SQL by hand) is no client and is
-- held back by nothing.
create or replace function public.client_data_version()
returns integer
language plpgsql
stable
set search_path = ''
as $$
declare
  headers text := nullif(current_setting('request.headers', true), '');
  said text;
begin
  if headers is null then
    return 2147483647;
  end if;
  begin
    said := substring(headers::json ->> 'x-client-info' from '^hissypad-data/([0-9]{1,6})$');
  exception when others then
    return 1;
  end;
  if said is not null and said::integer >= 1 then
    return said::integer;
  end if;
  return 1;
end;
$$;

-- The version a repeat rule needs to be read. 1 for a rule that does not say, and for text
-- that is no rule.
create or replace function public.rule_needs(rule text)
returns integer
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text;
begin
  if rule is null or position('"v"' in rule) = 0 then
    return 1;
  end if;
  begin
    v := rule::json ->> 'v';
  exception when others then
    return 1;
  end;
  if v ~ '^[0-9]{1,6}$' then
    return greatest(v::integer, 1);
  end if;
  return 1;
end;
$$;

create table public.client_floor (
  key text primary key check (key in ('data', 'ios', 'android', 'mac')),
  value text not null check (value ~ '^[0-9]{1,5}(\.[0-9]{1,5}){0,3}$'),
  updated_at timestamptz not null default now(),
  check (key <> 'data' or value ~ '^[0-9]{1,6}$')
);
alter table public.client_floor enable row level security;
-- No policy: no client reads or writes the table itself.
revoke all on public.client_floor from anon, authenticated;
insert into public.client_floor (key, value) values ('data', '1');

-- What the apps read: {"data": 1} and, once set, {"ios": "0.3.0", ...}.
create or replace function public.sync_floor()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(key, case when key = 'data' then to_jsonb(value::integer) else to_jsonb(value) end), '{}'::jsonb)
  from public.client_floor;
$$;
revoke all on function public.sync_floor() from public, anon;
grant execute on function public.sync_floor() to authenticated;

-- Whether the caller may write: it reads at least what the floor asks.
create or replace function public.client_current()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.client_data_version() >= coalesce((select value::integer from public.client_floor where key = 'data'), 1);
$$;
revoke all on function public.client_current() from public, anon;
grant execute on function public.client_current() to authenticated;
grant execute on function public.client_data_version() to authenticated;
grant execute on function public.rule_needs(text) to authenticated;

-- Beside the policies each table has (a restrictive policy is asked on top of them): a
-- build below the floor still reads, and writes nothing. The functions write with the
-- service role, which no policy binds; they are deployed from the code and are never behind.
do $$
declare
  t text;
begin
  foreach t in array array['nodes', 'hour_entries', 'hour_flags', 'hour_settings'] loop
    execute format($p$create policy "current clients: insert" on public.%I
      as restrictive for insert to authenticated
      with check ((select public.client_current()))$p$, t);
    execute format($p$create policy "current clients: update" on public.%I
      as restrictive for update to authenticated
      using (true)
      with check ((select public.client_current()))$p$, t);
  end loop;
end $$;

-- The write trigger, as 20261209010000_nodes_later.sql left it, with one step more: a rule
-- the writer cannot read stays as the server has it, with its day.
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
  end if;
  new.synced_at := clock_timestamp();
  return new;
end;
$$;
