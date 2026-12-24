-- Feedback (PLAN.md, "Feedback"): what a person writes in Settings > Feedback…, kept for
-- whoever runs the service and listed on the admin page. The privacy page says what a
-- feedback holds, so a new column here is a change to that page too.
--
-- A feedback is the words as they were typed, which build they were typed in (what the foot
-- of Settings says: the app's version, its commit), and the account, so it can be answered.
-- Nothing of what is in the account goes with it. Only a signed-in account sends one: the
-- server never hears of a device with no account, and such a device is offered an email.
create table public.feedback (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  message     text not null check (char_length(message) between 1 and 4000),
  app         text not null default '' check (char_length(app) <= 300),
  created_at  timestamptz not null default now(),
  -- When the `feedback` function emailed it to whoever runs the service; null until then.
  -- The function claims a row by setting it, so one feedback is one email.
  mailed_at   timestamptz
);

create index feedback_created_idx on public.feedback (created_at desc);
create index feedback_user_idx on public.feedback (user_id);

-- No client reads or writes the table: one is added through send_feedback() and the list
-- is read through admin_feedback(). The `feedback` function (supabase/functions/feedback)
-- reads one row with the service role, naming the user, to email it.
alter table public.feedback enable row level security;
revoke all on public.feedback from anon, authenticated;

-- One account cannot fill it (the row cap of Going public): 200 feedbacks an account.
create trigger feedback_row_cap
  after insert on public.feedback
  referencing new table as added
  for each statement execute function public.enforce_row_cap('200');

-- Adds a feedback for the account that asks, and answers with its id (the app hands that to
-- the `feedback` function, which emails it). An account whose sync has lapsed can still
-- send one: it is the account most likely to have something to say.
create or replace function public.send_feedback(message text, app text default '')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  said text := btrim(coalesce(message, ''));
  made uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in to send feedback' using errcode = '42501';
  end if;
  if said = '' then
    raise exception 'Nothing to send' using errcode = '22023';
  end if;
  insert into public.feedback (user_id, message, app)
  values (auth.uid(), left(said, 4000), left(btrim(coalesce(app, '')), 300))
  returning id into made;
  return made;
end;
$$;

revoke all on function public.send_feedback(text, text) from public, anon;
grant execute on function public.send_feedback(text, text) to authenticated;

-- Every feedback, the newest first, each with the email of the account that sent it. Only
-- for an account in `admins`, like admin_accounts(): anyone else gets 42501.
create or replace function public.admin_feedback()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  list jsonb;
begin
  if auth.uid() is null or not exists (select 1 from public.admins a where a.user_id = auth.uid()) then
    raise exception 'Not an admin' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', f.id, 'user_id', f.user_id, 'email', u.email,
           'message', f.message, 'app', f.app, 'created_at', f.created_at
         ) order by f.created_at desc, f.id), '[]'::jsonb) into list
  from public.feedback f
  join auth.users u on u.id = f.user_id;
  return jsonb_build_object('now', now(), 'feedback', list);
end;
$$;

revoke all on function public.admin_feedback() from public, anon;
grant execute on function public.admin_feedback() to authenticated;
