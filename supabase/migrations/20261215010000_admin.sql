-- The admin's list of accounts (PLAN.md, "The admin page"): who has signed up, when, and
-- what their sync stands on, for whoever runs the service. The privacy page says what it
-- holds, so a new field here is a change to that page too.
--
-- What it answers with is about accounts, never about what is in one: no line's words, no
-- pad's name, no hour's note, no Telegram chat, no name or picture from Google. Of an
-- account's rows it says only how many there are (what the row cap counts) and when the
-- server last took a change. There is nothing here about a device with no account: the
-- server never hears of one.
--
-- admins: the accounts that may read it. Written by hand, by nothing else:
--   insert into public.admins (user_id) select id from auth.users where email = '...';
create table public.admins (
  user_id   uuid primary key references auth.users (id) on delete cascade,
  added_at  timestamptz not null default now()
);

alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;
grant select on public.admins to service_role;

-- Every account, the newest first, with the switch's state (whether billing has opened).
-- Only for an account in `admins`: anyone else gets 42501, as for a table they may not read.
create or replace function public.admin_accounts()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  b public.billing%rowtype;
  list jsonb;
begin
  if auth.uid() is null or not exists (select 1 from public.admins a where a.user_id = auth.uid()) then
    raise exception 'Not an admin' using errcode = '42501';
  end if;
  select * into b from public.billing limit 1;
  select coalesce(jsonb_agg(row order by made desc), '[]'::jsonb) into list
  from (
    select u.created_at as made,
           jsonb_build_object(
             'id', u.id,
             'email', u.email,
             'created_at', u.created_at,
             'last_sign_in_at', u.last_sign_in_at,
             'provider', coalesce(u.raw_app_meta_data ->> 'provider', 'email'),
             'sync', public.sync_state(u.id),
             'paddle', case when s.user_id is null then null else jsonb_build_object(
               'status', s.status, 'period_end', s.period_end, 'cancel_at', s.cancel_at,
               'subscription_id', s.subscription_id, 'customer_id', s.customer_id, 'updated_at', s.updated_at) end,
             'lines', coalesce(n.lines, 0),
             'hours', coalesce(h.hours, 0),
             'last_change', n.last_change
           ) as row
    from auth.users u
    left join public.subscriptions s on s.user_id = u.id
    left join (select x.user_id, count(*) as lines, max(x.synced_at) as last_change from public.nodes x group by x.user_id) n on n.user_id = u.id
    left join (select x.user_id, count(*) as hours from public.hour_entries x group by x.user_id) h on h.user_id = u.id
  ) t;
  return jsonb_build_object('opened_at', b.opened_at, 'trial_days', b.trial_days, 'now', now(), 'accounts', list);
end;
$$;

revoke all on function public.admin_accounts() from public, anon;
grant execute on function public.admin_accounts() to authenticated;
