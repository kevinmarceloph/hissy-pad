-- Devices, round 2 (PLAN.md, "Devices, round 2"): the list also says the IP address a
-- device last asked from, and a device can be given a name by the person.
--
-- `label` is the name the person gave it; `name` stays what the app calls itself, so
-- clearing the label goes back to that. `ip` is noted when the app names its session, which
-- it does at every start and every new token, from the request itself. No place is worked
-- out from it and nothing is looked up (Kevin, 2026-12-31: no location). A session that
-- never named itself (a build from before, the watch) has the address the auth server noted
-- when it signed in.
--
-- The privacy page says what is kept, so a new column here is a change to that page too.
alter table public.devices
  add column label   text check (label is null or char_length(label) between 1 and 80),
  add column ip      text check (ip is null or char_length(ip) <= 45);

-- A session the person named before its app ever did has a row with no name of the app's.
alter table public.devices drop constraint devices_name_check;
alter table public.devices add constraint devices_name_check check (char_length(name) <= 80);
alter table public.devices alter column name set default '';

-- The address the request came from: the one the network in front of the API says it took
-- the request from (`cf-connecting-ip`, which a client cannot set), and with none, the first
-- of `x-forwarded-for`. Null for what is no address, and for whatever does not come through
-- the API.
create or replace function public.request_ip()
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  headers text := nullif(current_setting('request.headers', true), '');
  said text;
begin
  if headers is null then
    return null;
  end if;
  said := btrim(coalesce(nullif(btrim(headers::json ->> 'cf-connecting-ip'), ''),
                         split_part(coalesce(headers::json ->> 'x-forwarded-for', ''), ',', 1)));
  if said = '' then
    return null;
  end if;
  return host(said::inet);
exception when others then
  return null;
end;
$$;

grant execute on function public.request_ip() to authenticated;

-- As before, and it notes the address the request came from. One that cannot be read
-- leaves the one noted before.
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
  at_ip text := public.request_ip();
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if sid is null or not exists (select 1 from auth.sessions s where s.id = sid and s.user_id = me) then
    return null;
  end if;
  delete from public.devices d
  where d.user_id = me and not exists (select 1 from auth.sessions s where s.id = d.session_id);
  insert into public.devices as d (session_id, user_id, name, ip) values (sid, me, said, at_ip)
  on conflict (session_id) do update set
    name = case when excluded.name <> '' then excluded.name else d.name end,
    named_at = now(),
    ip = coalesce(excluded.ip, d.ip)
  where d.user_id = me;
  return sid;
end;
$$;

-- The person names one of their devices. Nothing, or blanks, takes the name off again.
-- False when there is no such session of theirs.
create or replace function public.rename_device(device uuid, label text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  said text := nullif(left(btrim(coalesce(label, '')), 80), '');
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if device is null or not exists (select 1 from auth.sessions s where s.id = device and s.user_id = me) then
    return false;
  end if;
  insert into public.devices as d (session_id, user_id, name, label) values (device, me, '', said)
  on conflict (session_id) do update set label = excluded.label
  where d.user_id = me;
  return true;
end;
$$;
revoke all on function public.rename_device(uuid, text) from public, anon;
grant execute on function public.rename_device(uuid, text) to authenticated;

-- The list, with each device's given name, and its address.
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
           'id', x.id, 'name', x.name, 'label', x.label, 'agent', x.agent,
           'ip', x.ip,
           'signed_in', x.created_at, 'seen', x.seen, 'here', x.here
         ) order by x.here desc, x.seen desc nulls last, x.id), '[]'::jsonb) into list
  from (
    select s.id, nullif(d.name, '') as name, d.label, left(coalesce(s.user_agent, ''), 300) as agent,
           coalesce(d.ip, host(s.ip)) as ip, s.created_at,
           greatest(s.refreshed_at at time zone 'utc', s.updated_at, s.created_at) as seen,
           s.id is not distinct from sid as here
    from auth.sessions s
    left join public.devices d on d.session_id = s.id
    where s.user_id = me and (s.not_after is null or s.not_after > now())
  ) x;
  return jsonb_build_object('now', now(), 'devices', list);
end;
$$;
