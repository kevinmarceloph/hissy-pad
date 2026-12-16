-- Two fixes to paid sync, found by the first purchase in Paddle's sandbox (2026-12-15):
--
-- 1. sync_state() answered 'free' for every account while billing had not opened, a
--    subscribed one included, so Settings kept offering the checkout and never Manage, and
--    a second subscription could be bought.
-- 2. apply_paddle_subscription() failed for one of a new subscription's first two events:
--    Paddle sends them together, both calls found no row and both inserted. Paddle sent
--    the one that failed again, so nothing was lost, but it was an error for nothing.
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
  -- A subscription comes first: an account that has paid is active whether or not billing
  -- has opened, so it is offered Manage and never a second checkout.
  select * into s from public.subscriptions x where x.user_id = uid;
  if found and s.status in ('active', 'trialing', 'past_due') then
    return jsonb_build_object('state', 'active', 'until', s.period_end, 'ends', s.cancel_at, 'late', s.status = 'past_due');
  end if;
  select * into b from public.billing limit 1;
  if b.opened_at is null or b.opened_at > now() then
    return jsonb_build_object('state', 'free');
  end if;
  select u.created_at into made from auth.users u where u.id = uid;
  trial_end := greatest(coalesce(made, b.opened_at), b.opened_at) + make_interval(days => b.trial_days);
  if trial_end > now() then
    return jsonb_build_object('state', 'trial', 'until', trial_end);
  end if;
  return jsonb_build_object('state', 'lapsed', 'until', trial_end);
end;
$$;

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
  -- Paddle sends a new subscription's first events (created, activated) at the same
  -- moment, so two calls can both find no row. The insert that loses does nothing and
  -- goes on to read the row the other made.
  insert into public.subscriptions (user_id, subscription_id, customer_id, price_id, status, period_end, cancel_at, occurred_at)
  values (p_user, p_subscription, p_customer, p_price, p_status, p_period_end, p_cancel_at, p_occurred_at)
  on conflict do nothing;
  if found then
    return 'applied';
  end if;
  select * into s from public.subscriptions x where x.user_id = p_user for update;
  if not found then
    -- The subscription's id is on another account's row: not this account's to take.
    return 'other';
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
