-- Connect tokens: what an AI app (Claude, ChatGPT, Cursor, anything that speaks MCP) signs
-- in with to read the account's lines. The mcp Edge Function (functions/mcp) takes one.
--
-- A connect token is a row of capture_tokens with scope 'connect'. A capture token
-- (scope 'capture', every row from before) still adds lines and nothing else: the mcp
-- function turns it away. A connect token reads, and adds a line to the Inbox through the
-- capture function, which takes any live token.
--
-- `pads` says which pads it may read: null is all of them, else the ids of the pad rows,
-- with the nil uuid for the Inbox. A pad made later is not read by a token that names pads.
alter table public.capture_tokens
  add column scope text not null default 'capture' check (scope in ('capture', 'connect')),
  add column pads uuid[] check (pads is null or cardinality(pads) between 1 and 200);

grant select (scope, pads) on public.capture_tokens to authenticated;

-- A new connect token for the caller, shown once, as create_capture_token's is. The pads
-- named have to be the caller's own pad rows (or the nil uuid, the Inbox).
create or replace function public.create_connect_token(label text default '', pads uuid[] default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  token text;
  inbox constant uuid := '00000000-0000-0000-0000-000000000000';
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  if (select count(*) from public.capture_tokens t where t.user_id = uid and t.revoked_at is null) >= 20 then
    raise exception 'Too many tokens: revoke one first' using errcode = '54000';
  end if;
  if pads is not null then
    pads := array(select distinct p from unnest(pads) p where p is not null);
    if cardinality(pads) = 0 then
      raise exception 'Name at least one pad' using errcode = '22023';
    end if;
    if exists (
      select 1 from unnest(pads) p
      where p <> inbox and not exists (
        select 1 from public.nodes n
        where n.id = p and n.user_id = uid and n.pad and n.parent_id is null and n.deleted_at is null)
    ) then
      raise exception 'Not one of your pads' using errcode = '22023';
    end if;
  end if;
  token := 'hp_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.capture_tokens (user_id, token_hash, label, scope, pads)
  values (uid, encode(sha256(convert_to(token, 'utf8')), 'hex'), left(coalesce(label, ''), 64), 'connect', pads);
  return token;
end;
$$;

revoke all on function public.create_connect_token(text, uuid[]) from public, anon;
grant execute on function public.create_connect_token(text, uuid[]) to authenticated;
