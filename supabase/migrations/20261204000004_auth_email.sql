-- Server-sent auth email (sign-up codes, password resets) goes through our own templates and
-- Resend instead of Supabase's built-in mailer. These helpers back the /api/auth/* routes and
-- are callable by the service role only: they read auth.users, which the API never exposes.

-- Throttle for outgoing auth email and username logins, keyed by hashes (no raw emails or IPs).
create table public.auth_attempts (
  id bigserial primary key,
  kind text not null check (kind in ('signup', 'recovery', 'login')),
  key_hash text not null,
  ip_hash text,
  created_at timestamptz not null default now()
);
create index auth_attempts_key_idx on public.auth_attempts (kind, key_hash, created_at desc);
create index auth_attempts_ip_idx on public.auth_attempts (kind, ip_hash, created_at desc);
alter table public.auth_attempts enable row level security;
revoke all on public.auth_attempts from anon, authenticated;

-- Records the attempt and returns true, or returns false (records nothing) when either limit for
-- the past hour is reached.
create or replace function public.auth_attempt_allowed(
  p_kind text, p_key_hash text, p_ip_hash text, p_per_key integer, p_per_ip integer
) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.auth_attempts
      where kind = p_kind and key_hash = p_key_hash and created_at > now() - interval '1 hour') >= p_per_key then
    return false;
  end if;
  if p_ip_hash is not null and (select count(*) from public.auth_attempts
      where kind = p_kind and ip_hash = p_ip_hash and created_at > now() - interval '1 hour') >= p_per_ip then
    return false;
  end if;
  insert into public.auth_attempts (kind, key_hash, ip_hash) values (p_kind, p_key_hash, p_ip_hash);
  delete from public.auth_attempts where created_at < now() - interval '2 days';
  return true;
end $$;

-- Does an account exist for this email, is it confirmed, and which username does it hold?
create or replace function public.auth_account_status(p_email text)
returns table (user_id uuid, confirmed boolean, handle text)
language sql stable security definer set search_path = public, extensions as $$
  select u.id, u.email_confirmed_at is not null, p.handle::text
  from auth.users u
  left join public.profiles p on p.id = u.id
  where lower(u.email) = lower(trim(p_email))
  limit 1
$$;

-- Username login: the email behind a (current) username, for the server to sign in with.
create or replace function public.auth_email_for_handle(p_handle text) returns text
language sql stable security definer set search_path = public, extensions as $$
  select u.email::text
  from public.profiles p
  join auth.users u on u.id = p.id
  where lower(p.handle::text) = lower(regexp_replace(trim(coalesce(p_handle, '')), '^@', ''))
  limit 1
$$;

revoke execute on function public.auth_attempt_allowed(text, text, text, integer, integer) from public, anon, authenticated;
revoke execute on function public.auth_account_status(text) from public, anon, authenticated;
revoke execute on function public.auth_email_for_handle(text) from public, anon, authenticated;
grant execute on function public.auth_attempt_allowed(text, text, text, integer, integer) to service_role;
grant execute on function public.auth_account_status(text) to service_role;
grant execute on function public.auth_email_for_handle(text) to service_role;
