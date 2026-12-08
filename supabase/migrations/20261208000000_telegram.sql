-- The Telegram bot (functions/telegram): a chat asks about a pad's lines and Claude
-- answers from them. Two tables, both the function's own; no client syncs either.
--
-- telegram_chats: one row per chat that has written to the bot.
--   user_id      the account the chat is linked to; null is the demo pad
--   session_id   the chat's conversation on Claude's side (a Managed Agents session)
--   last_update  Telegram's update_id of the last message taken: Telegram sends an update
--                again when the answer was slow, and a repeat is not answered twice
--   busy_until   set while a question is being answered: one at a time per chat
--   asked_day, asked   questions today (Manila's day), for the daily cap
create table public.telegram_chats (
  chat_id      bigint primary key,
  user_id      uuid references auth.users (id) on delete cascade,
  session_id   text,
  last_update  bigint not null default 0,
  busy_until   timestamptz,
  asked_day    date,
  asked        integer not null default 0,
  linked_at    timestamptz,
  created_at   timestamptz not null default now()
);

create index telegram_chats_user_idx on public.telegram_chats (user_id);

alter table public.telegram_chats enable row level security;

-- The owner can see which chats are linked to them. Linking goes through a code and the
-- bot; unlinking through the function below.
create policy "own rows: select" on public.telegram_chats
  for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.telegram_chats from anon, authenticated;
grant select (chat_id, linked_at) on public.telegram_chats to authenticated;
grant select, insert, update on public.telegram_chats to service_role;

-- A link code: made by a signed-in user, opened in Telegram as /start <code>, used once,
-- good for fifteen minutes. Only its SHA-256 is kept, as with capture tokens.
create table public.telegram_link_codes (
  code_hash   text primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  expires_at  timestamptz not null
);

alter table public.telegram_link_codes enable row level security;
revoke all on public.telegram_link_codes from anon, authenticated;
grant select, delete on public.telegram_link_codes to service_role;

-- The demo pad's categories are written by the function, as the service role.
grant select, insert, update on public.hour_categories to service_role;

-- A new code for the caller: 'tg_' and 32 hex digits, which is what Telegram lets a
-- start link carry. Returned once. Making one drops the caller's earlier codes.
create or replace function public.create_telegram_link_code()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  code text;
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  delete from public.telegram_link_codes c where c.user_id = uid or c.expires_at < now();
  code := 'tg_' || replace(gen_random_uuid()::text, '-', '');
  insert into public.telegram_link_codes (code_hash, user_id, expires_at)
  values (encode(sha256(convert_to(code, 'utf8')), 'hex'), uid, now() + interval '15 minutes');
  return code;
end;
$$;

-- Take every chat off the caller's account. How many there were.
create or replace function public.unlink_telegram()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  hit integer;
begin
  update public.telegram_chats t set user_id = null, session_id = null, linked_at = null
  where t.user_id = auth.uid();
  get diagnostics hit = row_count;
  return hit;
end;
$$;

-- The bot takes a message: in one step, so two deliveries of one update, or two messages
-- at once, cannot both get through. What comes back says what to do with it:
--   'dup'   this update was taken before: say nothing
--   'ok'    go on (for a question: the chat is now busy, and the question is counted)
--   'busy'  a question is still being answered
--   'over'  the day's questions are used up
create or replace function public.telegram_take(p_chat bigint, p_update bigint, p_ask boolean, p_cap integer)
returns table (state text, user_id uuid, session_id text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.telegram_chats%rowtype;
  today date := (now() at time zone 'Asia/Manila')::date;
begin
  insert into public.telegram_chats (chat_id) values (p_chat) on conflict do nothing;
  select * into c from public.telegram_chats t where t.chat_id = p_chat for update;
  if p_update <= c.last_update then
    return query select 'dup'::text, c.user_id, c.session_id;
    return;
  end if;
  update public.telegram_chats t set last_update = p_update where t.chat_id = p_chat;
  if not p_ask then
    return query select 'ok'::text, c.user_id, c.session_id;
    return;
  end if;
  if c.busy_until is not null and c.busy_until > now() then
    return query select 'busy'::text, c.user_id, c.session_id;
    return;
  end if;
  if c.asked_day is distinct from today then
    c.asked := 0;
  end if;
  if c.asked >= p_cap then
    return query select 'over'::text, c.user_id, c.session_id;
    return;
  end if;
  update public.telegram_chats t
  set asked_day = today, asked = c.asked + 1, busy_until = now() + interval '3 minutes'
  where t.chat_id = p_chat;
  return query select 'ok'::text, c.user_id, c.session_id;
end;
$$;

revoke all on function public.create_telegram_link_code() from public, anon;
revoke all on function public.unlink_telegram() from public, anon;
revoke all on function public.telegram_take(bigint, bigint, boolean, integer) from public, anon, authenticated;
grant execute on function public.create_telegram_link_code() to authenticated;
grant execute on function public.unlink_telegram() to authenticated;
grant execute on function public.telegram_take(bigint, bigint, boolean, integer) to service_role;
