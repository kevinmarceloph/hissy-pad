-- Delete my account (Going public, 2026-12-08): the one place rows are hard-deleted.
--
-- A signed-in user calls `select delete_my_account()` (supabase.rpc('delete_my_account')).
-- It removes their auth user, and every table that holds their rows references auth.users
-- with `on delete cascade`: nodes, node_history, the four hours tables, capture_tokens and
-- the Telegram links all go with it, in the same statement. Nothing is kept: no tombstone,
-- no history (node_history's triggers are on update only, so the cascade writes nothing).
-- A new table with a user_id has to reference auth.users the same way, or it is left behind
-- (delete_my_account.test.sql counts every table that has a user_id column).
--
-- Security definer, owned by postgres, since a user has no rights on auth.users. It takes
-- no argument: it can only ever delete the caller.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  delete from auth.users where id = me;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
