-- SafeZone's durable data is limited to pairing and configuration.
-- GPS coordinates are exchanged only over private Realtime Broadcast channels.

create table if not exists public.safezone_sessions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  radius_meters integer not null check (radius_meters between 50 and 20000),
  armed boolean not null default false,
  ended boolean not null default false,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '1 hour'
);

create table if not exists public.safezone_participants (
  session_id uuid not null references public.safezone_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('watcher', 'sharer')),
  joined_at timestamptz not null default now(),
  primary key (session_id, role),
  unique (session_id, user_id)
);

create table if not exists public.safezone_join_rate_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_started_at timestamptz not null,
  attempt_count integer not null default 0
);

alter table public.safezone_sessions enable row level security;
alter table public.safezone_participants enable row level security;
alter table public.safezone_join_rate_limits enable row level security;
revoke all on public.safezone_sessions, public.safezone_participants from anon, authenticated;
revoke all on public.safezone_join_rate_limits from anon, authenticated;
grant select on public.safezone_sessions, public.safezone_participants to authenticated;

create policy "Participants can read their session metadata"
on public.safezone_sessions for select to authenticated
using (exists (
  select 1 from public.safezone_participants p
  where p.session_id = id and p.user_id = auth.uid()
));

create policy "Participants can read their membership"
on public.safezone_participants for select to authenticated
using (user_id = auth.uid());

create or replace function public.safezone_create_session(p_radius_meters integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_code text;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_radius_meters < 50 or p_radius_meters > 20000 then raise exception 'INVALID_RADIUS'; end if;

  delete from public.safezone_sessions where expires_at < now() or ended;
  loop
    select string_agg(substr('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', floor(random() * 32)::integer + 1, 1), '')
    into v_code from generate_series(1, 6);
    exit when not exists (select 1 from public.safezone_sessions s where s.code = v_code);
  end loop;

  insert into public.safezone_sessions (code, radius_meters)
  values (v_code, p_radius_meters) returning id into v_id;
  insert into public.safezone_participants (session_id, user_id, role)
  values (v_id, auth.uid(), 'watcher');

  return jsonb_build_object('code', v_code, 'sessionId', v_id, 'radiusMeters', p_radius_meters);
end $$;

create or replace function public.safezone_get_session(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_session public.safezone_sessions%rowtype;
begin
  select * into v_session from public.safezone_sessions
  where code = upper(trim(p_code)) and not ended and expires_at > now();
  if not found then raise exception 'SESSION_NOT_FOUND'; end if;
  return jsonb_build_object(
    'code', v_session.code,
    'radiusMeters', v_session.radius_meters,
    'hasSharer', exists(select 1 from public.safezone_participants p where p.session_id = v_session.id and p.role = 'sharer')
  );
end $$;

create or replace function public.safezone_join_session(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_session public.safezone_sessions%rowtype; v_attempts integer;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  insert into public.safezone_join_rate_limits (user_id, window_started_at, attempt_count)
  values (auth.uid(), now(), 1)
  on conflict (user_id) do update set
    attempt_count = case
      when public.safezone_join_rate_limits.window_started_at < now() - interval '10 minutes' then 1
      else public.safezone_join_rate_limits.attempt_count + 1
    end,
    window_started_at = case
      when public.safezone_join_rate_limits.window_started_at < now() - interval '10 minutes' then now()
      else public.safezone_join_rate_limits.window_started_at
    end
  returning attempt_count into v_attempts;
  if v_attempts > 30 then raise exception 'TOO_MANY_ATTEMPTS'; end if;
  select * into v_session from public.safezone_sessions
  where code = upper(trim(p_code)) and not ended and expires_at > now() for update;
  if not found then raise exception 'SESSION_NOT_FOUND'; end if;
  if exists(select 1 from public.safezone_participants p where p.session_id = v_session.id and p.role = 'sharer') then
    raise exception 'SESSION_FULL';
  end if;
  insert into public.safezone_participants (session_id, user_id, role)
  values (v_session.id, auth.uid(), 'sharer');
  return jsonb_build_object('code', v_session.code, 'radiusMeters', v_session.radius_meters);
end $$;

create or replace function public.safezone_get_session_state(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_session public.safezone_sessions%rowtype; v_role text;
begin
  select s, p.role into v_session, v_role
  from public.safezone_sessions s
  join public.safezone_participants p on p.session_id = s.id
  where s.code = upper(trim(p_code)) and p.user_id = auth.uid() and not s.ended and s.expires_at > now();
  if not found then raise exception 'SESSION_NOT_FOUND'; end if;
  return jsonb_build_object(
    'sessionId', v_session.id,
    'code', v_session.code,
    'role', v_role,
    'radiusMeters', v_session.radius_meters,
    'armed', v_session.armed,
    'hasSharer', exists(select 1 from public.safezone_participants p where p.session_id = v_session.id and p.role = 'sharer')
  );
end $$;

create or replace function public.safezone_set_radius(p_code text, p_radius_meters integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_radius_meters < 50 or p_radius_meters > 20000 then raise exception 'INVALID_RADIUS'; end if;
  update public.safezone_sessions s set radius_meters = p_radius_meters
  where s.code = upper(trim(p_code)) and not s.ended and exists (
    select 1 from public.safezone_participants p where p.session_id = s.id and p.user_id = auth.uid() and p.role = 'watcher'
  );
  if not found then raise exception 'SESSION_NOT_FOUND'; end if;
  return jsonb_build_object('radiusMeters', p_radius_meters);
end $$;

create or replace function public.safezone_arm_session(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  update public.safezone_sessions s set armed = true
  where s.code = upper(trim(p_code)) and not s.ended and exists (
    select 1 from public.safezone_participants p where p.session_id = s.id and p.user_id = auth.uid() and p.role = 'watcher'
  );
  if not found then raise exception 'SESSION_NOT_FOUND'; end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.safezone_dismiss_alarm(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.safezone_sessions s join public.safezone_participants p on p.session_id = s.id
    where s.code = upper(trim(p_code)) and not s.ended and p.user_id = auth.uid() and p.role = 'watcher'
  ) then raise exception 'SESSION_NOT_FOUND'; end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.safezone_end_session(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  update public.safezone_sessions s set ended = true
  where s.code = upper(trim(p_code)) and exists (
    select 1 from public.safezone_participants p where p.session_id = s.id and p.user_id = auth.uid()
  );
  if not found then raise exception 'SESSION_NOT_FOUND'; end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.safezone_create_session(integer) from public, anon;
revoke all on function public.safezone_get_session(text) from public, anon;
revoke all on function public.safezone_join_session(text) from public, anon;
revoke all on function public.safezone_get_session_state(text) from public, anon;
revoke all on function public.safezone_set_radius(text, integer) from public, anon;
revoke all on function public.safezone_arm_session(text) from public, anon;
revoke all on function public.safezone_dismiss_alarm(text) from public, anon;
revoke all on function public.safezone_end_session(text) from public, anon;
grant execute on function public.safezone_create_session(integer) to authenticated;
grant execute on function public.safezone_get_session(text) to authenticated;
grant execute on function public.safezone_join_session(text) to authenticated;
grant execute on function public.safezone_get_session_state(text) to authenticated;
grant execute on function public.safezone_set_radius(text, integer) to authenticated;
grant execute on function public.safezone_arm_session(text) to authenticated;
grant execute on function public.safezone_dismiss_alarm(text) to authenticated;
grant execute on function public.safezone_end_session(text) to authenticated;

create policy "SafeZone participants receive private broadcasts"
on realtime.messages for select to authenticated
using (
  extension = 'broadcast'
  and exists (
    select 1 from public.safezone_participants p
    join public.safezone_sessions s on s.id = p.session_id
    where p.user_id = auth.uid()
      and 'safezone:' || p.session_id::text = realtime.topic()
      and not s.ended and s.expires_at > now()
  )
);

create policy "SafeZone participants send private broadcasts"
on realtime.messages for insert to authenticated
with check (
  extension = 'broadcast'
  and exists (
    select 1 from public.safezone_participants p
    join public.safezone_sessions s on s.id = p.session_id
    where p.user_id = auth.uid()
      and 'safezone:' || p.session_id::text = realtime.topic()
      and not s.ended and s.expires_at > now()
  )
);

grant select, insert on realtime.messages to authenticated;
