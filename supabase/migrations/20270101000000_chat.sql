-- The chat (PLAN.md, "The chat"): an account talks with Claude about its lines, and Claude
-- reads and changes them through the connector's tools (supabase/functions/chat). It is a
-- tier of its own, over sync.
--
-- 1. Which of Paddle's prices include the chat: billing.chat_prices, written by hand like
--    opened_at. An account has the chat when its live subscription is on one of them. Until
--    billing opens every account has it, as sync is free until then, under the day's cap.
-- 2. sync_state() says so, as `chat`, in the answer the apps already read. A build from
--    before does not look at it.
-- 3. How many messages an account sent on a day (chat_runs, chat_take()), so one account
--    cannot run up the bill. Nothing that was said is kept on the server: the privacy page
--    says so, and a new column here is a change to that page too.
alter table public.billing add column chat_prices text[] not null default '{}';

create or replace function public.sync_state(uid uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  b public.billing%rowtype;
  s public.subscriptions%rowtype;
  made timestamptz;
  trial_end timestamptz;
  closed boolean; -- billing has not opened
begin
  select * into b from public.billing limit 1;
  closed := b.opened_at is null or b.opened_at > now();
  -- A subscription comes first: an account that has paid is active whether or not billing
  -- has opened, so it is offered Manage and never a second checkout.
  select * into s from public.subscriptions x where x.user_id = uid;
  if found and s.status in ('active', 'trialing', 'past_due') then
    return jsonb_build_object('state', 'active', 'until', s.period_end, 'ends', s.cancel_at, 'late', s.status = 'past_due',
                              'chat', closed or coalesce(s.price_id = any (b.chat_prices), false));
  end if;
  if closed then
    return jsonb_build_object('state', 'free', 'chat', true);
  end if;
  select u.created_at into made from auth.users u where u.id = uid;
  trial_end := greatest(coalesce(made, b.opened_at), b.opened_at) + make_interval(days => b.trial_days);
  -- The free days are sync's: the chat is not part of them.
  if trial_end > now() then
    return jsonb_build_object('state', 'trial', 'until', trial_end, 'chat', false);
  end if;
  return jsonb_build_object('state', 'lapsed', 'until', trial_end, 'chat', false);
end;
$$;

create table public.chat_runs (
  user_id  uuid not null references auth.users (id) on delete cascade,
  day      date not null,
  runs     integer not null default 0 check (runs >= 0),
  primary key (user_id, day)
);

-- No client reads or writes the table: the function counts through chat_take(), with the
-- service role.
alter table public.chat_runs enable row level security;
revoke all on public.chat_runs from anon, authenticated;

-- Counts one message for the account today (Manila's day, as suggest_take() has it) and
-- answers with how many are left after it, or -1, counting nothing, when the day's are
-- used up. Days before yesterday are swept as it goes.
create or replace function public.chat_take(p_user uuid, p_cap integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'Asia/Manila')::date;
  used integer;
begin
  delete from public.chat_runs r where r.user_id = p_user and r.day < today - 1;
  insert into public.chat_runs (user_id, day, runs) values (p_user, today, 0)
  on conflict do nothing;
  select r.runs into used from public.chat_runs r
  where r.user_id = p_user and r.day = today for update;
  if used >= p_cap then
    return -1;
  end if;
  update public.chat_runs r set runs = used + 1 where r.user_id = p_user and r.day = today;
  return p_cap - used - 1;
end;
$$;

revoke all on function public.chat_take(uuid, integer) from public, anon, authenticated;
grant execute on function public.chat_take(uuid, integer) to service_role;

-- What an account has set for the chat: its guidelines (words Claude reads with every
-- message, written by the person and by Claude when asked) and which pads Claude may read
-- (`pads`: a pad's row id, or 'inbox', to 'ask' or 'never'; a pad with no word is read).
-- The chat function reads and writes it for the signed-in account with the service role;
-- no client touches the table.
create table public.chat_settings (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  guidelines  text not null default '' check (char_length(guidelines) <= 4000),
  pads        jsonb not null default '{}'::jsonb check (jsonb_typeof(pads) = 'object'),
  updated_at  timestamptz not null default now()
);

alter table public.chat_settings enable row level security;
revoke all on public.chat_settings from anon, authenticated;
grant select, insert, update on public.chat_settings to service_role;
