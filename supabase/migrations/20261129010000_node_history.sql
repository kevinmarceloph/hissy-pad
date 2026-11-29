-- Node history: every row of `nodes` as it was before each write that changed it.
--
-- `nodes` keeps one version of a row, the newest, and last write wins: a device that writes
-- something wrong with a fresh stamp replaces what was there on every device, and nothing
-- says what was lost. On 2026-11-29 a first sign-in folded Today and Later away and took the
-- day off every line that was out on a boomerang and the rule off every recurring item; the
-- lines could be found again, the days and the rules could not.
--
-- So the server keeps what a write replaced, for 30 days. Nothing reads it but SQL run by
-- hand (or the service role): clients have no way in, and no client needs to know it exists.
--   select * from public.nodes_as_of('2026-11-29 05:00+00') where user_id = '...';
-- gives every row as it stood at that moment.
create table public.node_history (
  seq          bigint generated always as identity primary key,
  node_id      uuid not null,
  user_id      uuid not null references auth.users (id) on delete cascade,
  replaced_at  timestamptz not null default clock_timestamp(),
  "row"        jsonb not null -- the whole row as it was, by column name
);

create index node_history_node_idx on public.node_history (node_id, seq);
create index node_history_replaced_idx on public.node_history (replaced_at);

alter table public.node_history enable row level security;
revoke all on public.node_history from anon, authenticated;

-- After the write, so a write the last-write-wins trigger dropped (an older stamp) leaves
-- no record: only a row that really changed is kept. Security definer, since the writer has
-- no rights on the history.
create or replace function public.nodes_keep_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.node_history (node_id, user_id, "row") values (old.id, old.user_id, to_jsonb(old));
  return null;
end;
$$;

create trigger nodes_keep_history
  after update on public.nodes
  for each row execute function public.nodes_keep_history();

-- Thirty days is kept. Pruned as writes come in, once per statement: with the index it is a
-- lookup that finds nothing nearly every time.
create or replace function public.nodes_prune_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.node_history where replaced_at < now() - interval '30 days';
  return null;
end;
$$;

create trigger nodes_prune_history
  after update on public.nodes
  for each statement execute function public.nodes_prune_history();

-- The table as it stood at a moment: for each row, the oldest version replaced after then,
-- or the row itself when nothing has replaced it since. A row first written after that
-- moment is left out. Columns added to `nodes` after a version was kept come back as null.
create or replace function public.nodes_as_of(at timestamptz)
returns setof public.nodes
language sql
stable
set search_path = ''
as $$
  select (jsonb_populate_record(null::public.nodes, h."row")).*
  from (
    select distinct on (node_id) node_id, "row"
    from public.node_history
    where replaced_at > at
    order by node_id, seq
  ) h
  union all
  select n.*
  from public.nodes n
  where n.synced_at <= at
    and not exists (select 1 from public.node_history h where h.node_id = n.id and h.replaced_at > at)
$$;

revoke all on function public.nodes_keep_history() from public, anon, authenticated;
revoke all on function public.nodes_prune_history() from public, anon, authenticated;
revoke all on function public.nodes_as_of(timestamptz) from public, anon, authenticated;
