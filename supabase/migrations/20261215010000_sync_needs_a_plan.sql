-- Paid sync, enforcement (PLAN.md, "Paid sync"): an account whose free days are over and
-- that has no subscription can still read everything it has on the server, and can no
-- longer write there. Its devices keep working and keep their changes; export and
-- account deletion are untouched. Nothing changes until billing opens (billing.opened_at):
-- before that sync_state() answers 'free' for an account with no subscription.
--
-- Only what a signed-in client writes is held back. The functions write with the service
-- role, which no policy binds: capture asks sync_state() itself.

-- Whether the caller may write: anything but 'lapsed'.
create or replace function public.can_sync()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.sync_state(auth.uid()) ->> 'state', 'lapsed') <> 'lapsed';
$$;

revoke all on function public.can_sync() from public, anon;
grant execute on function public.can_sync() to authenticated;

-- The same two policies on every table a device syncs. `(select ...)` has the planner ask
-- once per statement, not once per row.
do $$
declare
  t text;
begin
  foreach t in array array['nodes', 'hour_entries', 'hour_flags', 'hour_settings'] loop
    execute format('drop policy "own rows: insert" on public.%I', t);
    execute format('drop policy "own rows: update" on public.%I', t);
    execute format($p$create policy "own rows: insert" on public.%I
      for insert to authenticated
      with check (user_id = (select auth.uid()) and (select public.can_sync()))$p$, t);
    execute format($p$create policy "own rows: update" on public.%I
      for update to authenticated
      using (user_id = (select auth.uid()))
      with check (user_id = (select auth.uid()) and (select public.can_sync()))$p$, t);
  end loop;
end $$;
