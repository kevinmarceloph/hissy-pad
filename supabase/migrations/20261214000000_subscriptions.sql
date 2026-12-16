-- Paid sync (PLAN.md, "Paid sync"): who has paid, as Paddle says it. Two tables, both
-- written by the server alone; a client reads its own state through sync_status().
--
-- subscriptions: one row per account that ever subscribed, written by the Paddle webhook
-- (functions/paddle) through apply_paddle_subscription() and by nothing else.
--   status        Paddle's word: active, trialing, past_due, paused, canceled
--   period_end    the end of the period paid for (null once canceled)
--   cancel_at     when a cancellation that was asked for takes effect, if one was
--   occurred_at   when Paddle says the event happened: Paddle does not promise the order
--                 its events arrive in, and an older one must not undo a newer one
create table public.subscriptions (
  user_id          uuid primary key references auth.users (id) on delete cascade,
  subscription_id  text not null unique,
  customer_id      text not null,
  price_id         text,
  status           text not null check (status in ('active', 'trialing', 'past_due', 'paused', 'canceled')),
  period_end       timestamptz,
  cancel_at        timestamptz,
  occurred_at      timestamptz not null,
  updated_at       timestamptz not null default now()
);

alter table public.subscriptions enable row level security;

create policy "own row: select" on public.subscriptions
  for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.subscriptions from anon, authenticated;
grant select (status, period_end, cancel_at) on public.subscriptions to authenticated;
grant select, insert, update on public.subscriptions to service_role;

-- billing: one row, the switch. `opened_at` is the moment billing opened; null means it has
-- not, and then sync is free for everyone and nobody is on a trial's clock. Set by hand:
--   update public.billing set opened_at = now();
create table public.billing (
  one        boolean primary key default true check (one),
  opened_at  timestamptz,
  trial_days integer not null default 30 check (trial_days >= 0)
);
insert into public.billing (one) values (true);

alter table public.billing enable row level security;
revoke all on public.billing from anon, authenticated;
grant select on public.billing to service_role;

-- What an account's sync stands on, as the server sees it. The trial is ours, not
-- Paddle's: thirty days from the account's first day, or from the day billing opened for
-- an account made before it, with no card asked for.
--   state   'free'     billing has not opened
--           'trial'    in the free days; `until` is their end
--           'active'   paid (Paddle's active, trialing, or past_due while it retries the
--                      card); `until` is the period's end, `ends` when a cancellation
--                      that was asked for takes effect
--           'lapsed'   neither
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
begin
  select * into b from public.billing limit 1;
  if b.opened_at is null or b.opened_at > now() then
    return jsonb_build_object('state', 'free');
  end if;
  select * into s from public.subscriptions x where x.user_id = uid;
  if found and s.status in ('active', 'trialing', 'past_due') then
    return jsonb_build_object('state', 'active', 'until', s.period_end, 'ends', s.cancel_at, 'late', s.status = 'past_due');
  end if;
  select u.created_at into made from auth.users u where u.id = uid;
  trial_end := greatest(coalesce(made, b.opened_at), b.opened_at) + make_interval(days => b.trial_days);
  if trial_end > now() then
    return jsonb_build_object('state', 'trial', 'until', trial_end);
  end if;
  return jsonb_build_object('state', 'lapsed', 'until', trial_end);
end;
$$;

revoke all on function public.sync_state(uuid) from public, anon, authenticated;
grant execute on function public.sync_state(uuid) to service_role;

-- The caller's own.
create or replace function public.sync_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  return public.sync_state(auth.uid());
end;
$$;

revoke all on function public.sync_status() from public, anon;
grant execute on function public.sync_status() to authenticated;

-- One event from Paddle, as the webhook read it. Answers 'applied', 'stale' (an event
-- older than what is kept, or the same one again), 'nobody' (no such account: a checkout
-- names the account itself, so the name can be wrong) or 'other' (the account's row is
-- another subscription's that is still alive: a second one must not replace it, and a
-- dead one's late event must not undo a live one).
create or replace function public.apply_paddle_subscription(
  p_user uuid, p_subscription text, p_customer text, p_price text, p_status text,
  p_period_end timestamptz, p_cancel_at timestamptz, p_occurred_at timestamptz
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions%rowtype;
begin
  if not exists (select 1 from auth.users u where u.id = p_user) then
    return 'nobody';
  end if;
  select * into s from public.subscriptions x where x.user_id = p_user for update;
  if not found then
    insert into public.subscriptions (user_id, subscription_id, customer_id, price_id, status, period_end, cancel_at, occurred_at)
    values (p_user, p_subscription, p_customer, p_price, p_status, p_period_end, p_cancel_at, p_occurred_at);
    return 'applied';
  end if;
  if s.subscription_id = p_subscription then
    if s.occurred_at >= p_occurred_at then
      return 'stale';
    end if;
  elsif s.status <> 'canceled' or p_status = 'canceled' then
    return 'other';
  end if;
  update public.subscriptions x
     set subscription_id = p_subscription, customer_id = p_customer, price_id = p_price, status = p_status,
         period_end = p_period_end, cancel_at = p_cancel_at, occurred_at = p_occurred_at, updated_at = now()
   where x.user_id = p_user;
  return 'applied';
end;
$$;

revoke all on function public.apply_paddle_subscription(uuid, text, text, text, text, timestamptz, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.apply_paddle_subscription(uuid, text, text, text, text, timestamptz, timestamptz, timestamptz) to service_role;
