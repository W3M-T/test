-- Growth tracking: where visitors and new accounts come from.
--
-- site_visits: one row per browser session on the website (sent once per tab session by the
--   VisitBeacon component). No cookie, no IP, no ID that follows a person between visits: just the
--   page they landed on, the name of the site that sent them (e.g. google.com) and any utm_* tags.
-- signup_sources: the same first-touch details, attached to an account once, right after it is
--   created (claimed from the browser that signed up). Mobile sign-ups record platform only.
--
-- Both tables are service-role only (read them from the admin tools or SQL). Writes go through the
-- two functions below, which clean every value and cap volume so a script can't flood them.

create table if not exists public.site_visits (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  path text not null,
  referrer_host text,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  signed_in boolean not null default false
);
create index if not exists site_visits_at_idx on public.site_visits (at);

create table if not exists public.signup_sources (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  platform text not null default 'web',
  landing_path text,
  referrer_host text,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  first_seen_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.site_visits enable row level security;
alter table public.signup_sources enable row level security;
revoke all on public.site_visits, public.signup_sources from anon, authenticated;

-- Lower-case, trimmed, at most n characters, null when empty.
create or replace function public._growth_clean(p text, n integer) returns text
language sql immutable set search_path = public as $$
  select nullif(left(lower(btrim(coalesce(p, ''))), n), '')
$$;

create or replace function public.record_visit(
  p_path text,
  p_referrer_host text default null,
  p_utm_source text default null,
  p_utm_medium text default null,
  p_utm_campaign text default null
) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  v_path text := left(btrim(coalesce(p_path, '')), 200);
  v_ref text := public._growth_clean(p_referrer_host, 120);
begin
  if v_path = '' or left(v_path, 1) <> '/' then return; end if;
  -- Our own domains are not a source.
  if v_ref is not null and (v_ref = 'poddn.com' or v_ref like '%.poddn.com') then v_ref := null; end if;
  if v_ref is not null and v_ref !~ '^[a-z0-9.-]+$' then v_ref := null; end if;
  -- Never let tracking hurt the site: past a generous hourly cap, visits are silently dropped.
  if (select count(*) from public.site_visits where at > now() - interval '1 hour') >= 20000 then return; end if;
  insert into public.site_visits (path, referrer_host, utm_source, utm_medium, utm_campaign, signed_in)
  values (v_path, v_ref, public._growth_clean(p_utm_source, 80), public._growth_clean(p_utm_medium, 80),
          public._growth_clean(p_utm_campaign, 120), auth.uid() is not null);
end $$;

-- Attaches first-touch details to the caller's account, once, within 3 days of the account being made.
create or replace function public.claim_signup_source(
  p_platform text default 'web',
  p_landing_path text default null,
  p_referrer_host text default null,
  p_utm_source text default null,
  p_utm_medium text default null,
  p_utm_campaign text default null,
  p_first_seen_at timestamptz default null
) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_ref text := public._growth_clean(p_referrer_host, 120);
  v_platform text := coalesce(public._growth_clean(p_platform, 16), 'web');
begin
  if v_uid is null then return false; end if;
  if not exists (select 1 from public.profiles where id = v_uid and created_at > now() - interval '3 days') then
    return false;
  end if;
  if v_platform not in ('web', 'ios', 'android') then v_platform := 'web'; end if;
  if v_ref is not null and (v_ref = 'poddn.com' or v_ref like '%.poddn.com' or v_ref !~ '^[a-z0-9.-]+$') then v_ref := null; end if;
  insert into public.signup_sources (user_id, platform, landing_path, referrer_host, utm_source, utm_medium, utm_campaign, first_seen_at)
  values (v_uid, v_platform, nullif(left(btrim(coalesce(p_landing_path, '')), 200), ''), v_ref,
          public._growth_clean(p_utm_source, 80), public._growth_clean(p_utm_medium, 80),
          public._growth_clean(p_utm_campaign, 120),
          case when p_first_seen_at between now() - interval '60 days' and now() + interval '1 hour' then p_first_seen_at end)
  on conflict (user_id) do nothing;
  return found;
end $$;

revoke execute on function public._growth_clean(text, integer) from public, anon, authenticated;
revoke execute on function public.record_visit(text, text, text, text, text) from public;
revoke execute on function public.claim_signup_source(text, text, text, text, text, text, timestamptz) from public, anon;
grant execute on function public.record_visit(text, text, text, text, text) to anon, authenticated, service_role;
grant execute on function public.claim_signup_source(text, text, text, text, text, text, timestamptz) to authenticated, service_role;
