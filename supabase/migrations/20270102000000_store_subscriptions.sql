-- Sync bought in the phone's apps (PLAN.md, "In-app purchase"): the App Store and Play
-- sell it through RevenueCat, whose webhook (functions/revenuecat) writes the same
-- `subscriptions` row Paddle's does, so an account is paid for whichever way it paid.
--
-- 1. subscriptions.source: who was paid. Every row from before is Paddle's.
--    subscription_id is '<source>:<the store's first transaction>' for a store's,
--    customer_id the account's own id (RevenueCat knows the account by it) and price_id
--    the store's product, so billing.chat_prices can name a store's product too.
-- 2. apply_store_subscription(): one event from RevenueCat, with apply_paddle_subscription's
--    answers. Neither takes a live subscription of the other's: an account that pays twice
--    keeps the first, and the function reports the second.
-- 3. sync_state() says the source of an active subscription, so an app can say where it is
--    managed (a store's is cancelled in the store, never by us).
alter table public.subscriptions
  add column source text not null default 'paddle'
  check (source in ('paddle', 'app_store', 'play_store', 'test_store'));

create or replace function public.apply_store_subscription(
  p_user uuid, p_source text, p_subscription text, p_product text, p_status text,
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
  if p_source not in ('app_store', 'play_store', 'test_store') then
    raise exception 'Not a store' using errcode = '22023';
  end if;
  if not exists (select 1 from auth.users u where u.id = p_user) then
    return 'nobody';
  end if;
  -- A renewal and a cancellation can arrive together, as Paddle's first events do: the
  -- insert that loses does nothing and goes on to read the row the other made.
  insert into public.subscriptions (user_id, subscription_id, customer_id, price_id, status, period_end, cancel_at, occurred_at, source)
  values (p_user, p_subscription, p_user::text, p_product, p_status, p_period_end, p_cancel_at, p_occurred_at, p_source)
  on conflict do nothing;
  if found then
    return 'applied';
  end if;
  select * into s from public.subscriptions x where x.user_id = p_user for update;
  if not found then
    -- The store's subscription is on another account's row: not this account's to take.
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
     set subscription_id = p_subscription, customer_id = p_user::text, price_id = p_product, status = p_status,
         period_end = p_period_end, cancel_at = p_cancel_at, occurred_at = p_occurred_at, source = p_source, updated_at = now()
   where x.user_id = p_user;
  return 'applied';
end;
$$;

revoke all on function public.apply_store_subscription(uuid, text, text, text, text, timestamptz, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.apply_store_subscription(uuid, text, text, text, text, timestamptz, timestamptz, timestamptz) to service_role;

-- Paddle's takes a dead store subscription's place, and says so on the row.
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
  insert into public.subscriptions (user_id, subscription_id, customer_id, price_id, status, period_end, cancel_at, occurred_at, source)
  values (p_user, p_subscription, p_customer, p_price, p_status, p_period_end, p_cancel_at, p_occurred_at, 'paddle')
  on conflict do nothing;
  if found then
    return 'applied';
  end if;
  select * into s from public.subscriptions x where x.user_id = p_user for update;
  if not found then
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
         period_end = p_period_end, cancel_at = p_cancel_at, occurred_at = p_occurred_at, source = 'paddle', updated_at = now()
   where x.user_id = p_user;
  return 'applied';
end;
$$;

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
  select * into s from public.subscriptions x where x.user_id = uid;
  if found and s.status in ('active', 'trialing', 'past_due') then
    return jsonb_build_object('state', 'active', 'until', s.period_end, 'ends', s.cancel_at, 'late', s.status = 'past_due',
                              'chat', closed or coalesce(s.price_id = any (b.chat_prices), false), 'source', s.source);
  end if;
  if closed then
    return jsonb_build_object('state', 'free', 'chat', true);
  end if;
  select u.created_at into made from auth.users u where u.id = uid;
  trial_end := greatest(coalesce(made, b.opened_at), b.opened_at) + make_interval(days => b.trial_days);
  if trial_end > now() then
    return jsonb_build_object('state', 'trial', 'until', trial_end, 'chat', false);
  end if;
  return jsonb_build_object('state', 'lapsed', 'until', trial_end, 'chat', false);
end;
$$;
