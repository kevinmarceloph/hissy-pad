-- Suggestions (PLAN.md, "Suggestions"): Claude reads some of an account's lines when the
-- app asks and suggests what to do with them (supabase/functions/suggest). The lines and
-- the suggestions are not kept on the server. What is kept is how many times an account
-- asked on a day, so one account cannot run up the bill: the privacy page says so, and a
-- new column here is a change to that page too.
create table public.suggest_runs (
  user_id  uuid not null references auth.users (id) on delete cascade,
  day      date not null,
  runs     integer not null default 0 check (runs >= 0),
  primary key (user_id, day)
);

-- No client reads or writes the table: the function counts through suggest_take(), with
-- the service role.
alter table public.suggest_runs enable row level security;
revoke all on public.suggest_runs from anon, authenticated;

-- Counts one ask for the account today (Manila's day, as the Telegram bot's cap has it) and
-- answers with how many are left after it, or -1, counting nothing, when the day's are
-- used up. Days before yesterday are swept as it goes, so the table holds two rows an
-- account at most.
create or replace function public.suggest_take(p_user uuid, p_cap integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'Asia/Manila')::date;
  used integer;
begin
  delete from public.suggest_runs r where r.user_id = p_user and r.day < today - 1;
  insert into public.suggest_runs (user_id, day, runs) values (p_user, today, 0)
  on conflict do nothing;
  select r.runs into used from public.suggest_runs r
  where r.user_id = p_user and r.day = today for update;
  if used >= p_cap then
    return -1;
  end if;
  update public.suggest_runs r set runs = used + 1 where r.user_id = p_user and r.day = today;
  return p_cap - used - 1;
end;
$$;

revoke all on function public.suggest_take(uuid, integer) from public, anon, authenticated;
grant execute on function public.suggest_take(uuid, integer) to service_role;
