-- Devices (PLAN.md, "Devices"): Settings lists where the account is signed in, and any of
-- them can be signed out from another, which also empties it.
--
-- A device is one of the auth server's sessions (auth.sessions: a browser, a phone, the Mac
-- app, the watch and Siri each have their own). Nothing new is kept to know them but a name
-- the app gives its own session ("Chrome on Mac", "iPhone"): `devices`. A session with no
-- name (a build from before, the watch) is listed by what the auth server noted of it.
--
-- Signing one out does three things here:
-- 1. Its session is removed, so it gets no new token (the one it holds lasts an hour at most).
-- 2. It is noted in `revoked_sessions`, and a restrictive policy on every synced table
--    turns away the token it still holds: it reads and writes nothing from that moment.
-- 3. The device asks session_revoked() when it wakes, when a sync fails and when it finds
--    itself signed out, and on a yes it empties what it keeps. A signed-out device has no
--    token, so anon may ask, by the session's id, which only that device knows.
--
-- The privacy page says what is kept, so a new column here is a change to that page too.
create table public.devices (
  session_id uuid primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 80),
  named_at   timestamptz not null default now()
);
create index devices_user_idx on public.devices (user_id);

create table public.revoked_sessions (
  session_id uuid primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  revoked_at timestamptz not null default now()
);
create index revoked_sessions_user_idx on public.revoked_sessions (user_id);

-- No client reads or writes either table: only the functions below do.
alter table public.devices enable row level security;
alter table public.revoked_sessions enable row level security;
revoke all on public.devices from anon, authenticated;
revoke all on public.revoked_sessions from anon, authenticated;

-- The session the caller's token belongs to. Null for a token that names none.
create or replace function public.my_session()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
begin
  return nullif(auth.jwt() ->> 'session_id', '')::uuid;
exception when others then
  return null;
end;
$$;

-- The app names its own session, and is answered with the session's id, which it keeps so
-- that it can still ask session_revoked() once it has no token. Names of sessions that are
-- gone (signed out, expired) are cleared on the way.
create or replace function public.name_device(name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  sid uuid := public.my_session();
  said text := left(btrim(coalesce(name, '')), 80);
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if sid is null or not exists (select 1 from auth.sessions s where s.id = sid and s.user_id = me) then
    return null;
  end if;
  delete from public.devices d
  where d.user_id = me and not exists (select 1 from auth.sessions s where s.id = d.session_id);
  if said <> '' then
    insert into public.devices as d (session_id, user_id, name) values (sid, me, said)
    on conflict (session_id) do update set name = excluded.name, named_at = now()
    where d.user_id = me;
  end if;
  return sid;
end;
$$;
revoke all on function public.name_device(text) from public, anon;
grant execute on function public.name_device(text) to authenticated;

-- Where the account is signed in: this session first, then the last active first. `agent`
-- is what the auth server noted of the app that signed in, for a session with no name.
create or replace function public.my_devices()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  sid uuid := public.my_session();
  list jsonb;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'name', x.name, 'agent', x.agent,
           'signed_in', x.created_at, 'seen', x.seen, 'here', x.here
         ) order by x.here desc, x.seen desc nulls last, x.id), '[]'::jsonb) into list
  from (
    select s.id, d.name, left(coalesce(s.user_agent, ''), 300) as agent, s.created_at,
           greatest(s.refreshed_at at time zone 'utc', s.updated_at, s.created_at) as seen,
           s.id is not distinct from sid as here
    from auth.sessions s
    left join public.devices d on d.session_id = s.id
    where s.user_id = me and (s.not_after is null or s.not_after > now())
  ) x;
  return jsonb_build_object('now', now(), 'devices', list);
end;
$$;
revoke all on function public.my_devices() from public, anon;
grant execute on function public.my_devices() to authenticated;

-- Signs one of the caller's sessions out. False when there is no such session of theirs
-- (it is gone already, or it is someone else's).
create or replace function public.sign_out_device(device uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if device is null or not exists (select 1 from auth.sessions s where s.id = device and s.user_id = me) then
    return false;
  end if;
  insert into public.revoked_sessions (session_id, user_id) values (device, me)
  on conflict (session_id) do nothing;
  delete from auth.sessions s where s.id = device and s.user_id = me;
  delete from public.devices d where d.session_id = device;
  return true;
end;
$$;
revoke all on function public.sign_out_device(uuid) from public, anon;
grant execute on function public.sign_out_device(uuid) to authenticated;

-- Whether a session was signed out from another device: the caller's own, or the one named
-- (a device that has no token any more asks by the id it kept).
create or replace function public.session_revoked(device uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.revoked_sessions r
    where r.session_id = coalesce(device, public.my_session())
  );
$$;
revoke all on function public.session_revoked(uuid) from public;
grant execute on function public.session_revoked(uuid) to anon, authenticated;
grant execute on function public.my_session() to anon, authenticated;

-- Whether the caller's token is of a session that still stands. A token that names no
-- session is not held back.
create or replace function public.session_live()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1 from public.revoked_sessions r where r.session_id = public.my_session()
  );
$$;
revoke all on function public.session_live() from public, anon;
grant execute on function public.session_live() to authenticated;

-- Beside the policies each table has: a device that was signed out reads and writes
-- nothing with the token it still holds.
do $$
declare
  t text;
begin
  foreach t in array array['nodes', 'hour_entries', 'hour_flags', 'hour_settings'] loop
    execute format($p$create policy "live sessions" on public.%I
      as restrictive for all to authenticated
      using ((select public.session_live()))
      with check ((select public.session_live()))$p$, t);
  end loop;
end $$;
