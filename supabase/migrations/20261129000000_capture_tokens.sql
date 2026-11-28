-- Capture tokens: what a capture tool (a browser extension, a shortcut, a script) signs in
-- with, in place of a session. The capture Edge Function (functions/capture) takes one as
-- its bearer token and adds a line to the owner's Inbox; a token can do nothing else, and
-- one can be revoked without signing any device out.
--
-- Only the token's SHA-256 is kept, so the table cannot be turned back into tokens. A token
-- is shown once, by create_capture_token, to the signed-in user who asked for it.
create table public.capture_tokens (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  token_hash    text not null unique,
  label         text not null default '' check (char_length(label) <= 64),
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz,
  revoked_at    timestamptz
);

create index capture_tokens_user_idx on public.capture_tokens (user_id);

alter table public.capture_tokens enable row level security;

-- The owner can list their tokens (label, dates; the hash says nothing). Making and
-- revoking one go through the two functions below, so there is no insert or update policy.
create policy "own rows: select" on public.capture_tokens
  for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.capture_tokens from anon, authenticated;
grant select (id, label, created_at, last_used_at, revoked_at) on public.capture_tokens to authenticated;
grant select, update on public.capture_tokens to service_role;

-- The capture function writes lines as the service role, naming the user itself. Granted
-- here so it works with the dashboard's "automatically expose new tables" turned off.
grant select, insert, update on public.nodes to service_role;

-- A new token for the caller: 'hp_' and 64 hex digits (two random uuids, 244 random bits).
-- Returned once and never stored. Twenty live tokens an account is plenty.
create or replace function public.create_capture_token(label text default '')
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  token text;
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  if (select count(*) from public.capture_tokens t where t.user_id = uid and t.revoked_at is null) >= 20 then
    raise exception 'Too many capture tokens: revoke one first' using errcode = '54000';
  end if;
  token := 'hp_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.capture_tokens (user_id, token_hash, label)
  values (uid, encode(sha256(convert_to(token, 'utf8')), 'hex'), left(coalesce(label, ''), 64));
  return token;
end;
$$;

-- Revoke one of the caller's tokens. True when there was a live one to revoke.
create or replace function public.revoke_capture_token(token_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  hit integer;
begin
  update public.capture_tokens t set revoked_at = now()
  where t.id = token_id and t.user_id = auth.uid() and t.revoked_at is null;
  get diagnostics hit = row_count;
  return hit > 0;
end;
$$;

revoke all on function public.create_capture_token(text) from public, anon;
revoke all on function public.revoke_capture_token(uuid) from public, anon;
grant execute on function public.create_capture_token(text) to authenticated;
grant execute on function public.revoke_capture_token(uuid) to authenticated;
