-- Usernames: format rules, reserved names, live availability, change history + redirects.
--
-- Rules (enforced in the database, mirrored in the app for instant feedback):
--   * 3–24 characters: letters, numbers, underscores, periods; stored lowercase
--   * must contain a letter; can't start/end with . or _; no ".."
--   * not reserved (system words, brand/impersonation names)
--   * unique, case-insensitive
--   * after onboarding, can be changed once every 7 days
--   * an old username keeps redirecting to the new one for 30 days and can't be claimed by
--     someone else during that time

create table public.reserved_handles (
  handle extensions.citext primary key,
  reason text not null default 'system'
);

insert into public.reserved_handles (handle, reason) values
  ('poddn', 'brand'), ('podden', 'brand'), ('poddnapp', 'brand'), ('poddnofficial', 'brand'), ('poddnhq', 'brand'),
  ('poddnsupport', 'brand'), ('poddnteam', 'brand'), ('teampoddn', 'brand'),
  ('admin', 'system'), ('administrator', 'system'), ('root', 'system'), ('system', 'system'), ('support', 'system'),
  ('help', 'system'), ('helpdesk', 'system'), ('official', 'system'), ('staff', 'system'), ('team', 'system'),
  ('moderator', 'system'), ('moderators', 'system'), ('mod', 'system'), ('mods', 'system'), ('security', 'system'),
  ('safety', 'system'), ('trust', 'system'), ('trustandsafety', 'system'), ('abuse', 'system'), ('legal', 'system'),
  ('privacy', 'system'), ('terms', 'system'), ('copyright', 'system'), ('dmca', 'system'), ('press', 'system'),
  ('api', 'route'), ('www', 'route'), ('app', 'route'), ('apps', 'route'), ('auth', 'route'), ('login', 'route'),
  ('logout', 'route'), ('signin', 'route'), ('signup', 'route'), ('register', 'route'), ('settings', 'route'),
  ('account', 'route'), ('accounts', 'route'), ('profile', 'route'), ('me', 'route'), ('you', 'route'),
  ('home', 'route'), ('feed', 'route'), ('listen', 'route'), ('link', 'route'), ('discover', 'route'),
  ('search', 'route'), ('explore', 'route'), ('trending', 'route'), ('following', 'route'), ('foryou', 'route'),
  ('inbox', 'route'), ('notifications', 'route'), ('record', 'route'), ('topic', 'route'), ('topics', 'route'),
  ('blurb', 'route'), ('blurbs', 'route'), ('devices', 'route'), ('device', 'route'), ('alexa', 'route'),
  ('download', 'route'), ('about', 'route'), ('blog', 'route'), ('jobs', 'route'), ('careers', 'route'),
  ('status', 'route'), ('docs', 'route'), ('developer', 'route'), ('developers', 'route'), ('static', 'route'),
  ('assets', 'route'), ('demo', 'route'), ('null', 'system'), ('undefined', 'system'), ('anonymous', 'system'),
  ('anon', 'system'), ('everyone', 'system'), ('here', 'system'), ('nobody', 'system'), ('someone', 'system')
on conflict do nothing;

create table public.handle_history (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  old_handle extensions.citext not null,
  changed_at timestamptz not null default now()
);
create index handle_history_old_idx on public.handle_history (old_handle, changed_at desc);
create index handle_history_profile_idx on public.handle_history (profile_id, changed_at desc);

alter table public.reserved_handles enable row level security;
alter table public.handle_history enable row level security;
revoke all on public.reserved_handles, public.handle_history from anon, authenticated;

-- Returns a human-readable problem, or null when the handle is usable by p_self.
create or replace function public.handle_problem(p_handle text, p_self uuid default null) returns text
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  h text := lower(trim(coalesce(p_handle, '')));
begin
  if h !~ '^[a-z0-9_.]{3,24}$' then
    return 'Use 3–24 letters, numbers, underscores or periods.';
  end if;
  if h !~ '[a-z]' then return 'Include at least one letter.'; end if;
  if h ~ '^[._]' or h ~ '[._]$' then return 'Can’t start or end with a period or underscore.'; end if;
  if h ~ '\.\.' then return 'No double periods.'; end if;
  if exists (select 1 from public.reserved_handles r where r.handle = h::citext)
     or h ~ '^(poddn|podden)' or h ~ '(official|_admin|\.admin|support)$' then
    return 'That username is reserved.';
  end if;
  if exists (select 1 from public.profiles p where p.handle = h::citext and p.id is distinct from p_self) then
    return 'That username is taken.';
  end if;
  if exists (
    select 1 from public.handle_history hh
    where hh.old_handle = h::citext and hh.changed_at > now() - interval '30 days' and hh.profile_id is distinct from p_self
  ) then
    return 'That username was just released. Try again in a few weeks.';
  end if;
  return null;
end $$;

-- Live availability check for sign-up / edit profile, with suggestions when taken.
create or replace function public.check_handle(p_handle text) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  h text := lower(trim(coalesce(p_handle, '')));
  problem text := public.handle_problem(h, auth.uid());
  base text;
  suggestions text[] := '{}';
  candidate text;
  i integer := 0;
begin
  if problem is null then
    return jsonb_build_object('handle', h, 'available', true, 'reason', null, 'suggestions', '[]'::jsonb);
  end if;
  base := left(regexp_replace(regexp_replace(h, '[^a-z0-9_.]', '', 'g'), '^[._]+|[._]+$', '', 'g'), 18);
  if base !~ '[a-z]' then base := 'voice' || base; end if;
  if char_length(base) < 3 then base := base || 'pod'; end if;
  foreach candidate in array array[
    base || '.voice', base || '_talks', 'its' || base, base || '.fm',
    base || (floor(random() * 90) + 10)::int::text, base || (floor(random() * 900) + 100)::int::text
  ] loop
    exit when cardinality(suggestions) >= 3;
    if char_length(candidate) <= 24 and public.handle_problem(candidate, auth.uid()) is null then
      suggestions := suggestions || candidate;
    end if;
  end loop;
  return jsonb_build_object('handle', h, 'available', false, 'reason', problem, 'suggestions', to_jsonb(suggestions));
end $$;

-- Enforce the rules on every write (service role — seeds, admin tools — may bypass them).
create or replace function public.enforce_handle() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  problem text;
begin
  new.handle := lower(new.handle::text);
  if tg_op = 'UPDATE' and new.handle = old.handle then return new; end if;
  if coalesce(auth.role(), '') <> 'service_role' and tg_op = 'UPDATE' then
    problem := public.handle_problem(new.handle, new.id);
    if problem is not null then
      raise exception '%', problem using errcode = '23514';
    end if;
    if old.onboarded_at is not null and exists (
      select 1 from public.handle_history hh
      where hh.profile_id = new.id and hh.changed_at > greatest(now() - interval '7 days', old.onboarded_at)
    ) then
      raise exception 'You can change your username once a week.' using errcode = '23514';
    end if;
  end if;
  if tg_op = 'UPDATE' then
    insert into public.handle_history (profile_id, old_handle) values (old.id, old.handle);
  end if;
  return new;
end $$;

create trigger profiles_enforce_handle before insert or update of handle on public.profiles
  for each row execute function public.enforce_handle();

-- New accounts: generate a handle that passes every rule (e.g. admin@… → admin4821).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  base text;
  candidate text;
  n integer := 0;
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  base := lower(regexp_replace(coalesce(meta ->> 'handle', split_part(coalesce(new.email, ''), '@', 1), ''), '[^a-zA-Z0-9_.]', '', 'g'));
  base := regexp_replace(regexp_replace(base, '\.\.+', '.', 'g'), '^[._]+|[._]+$', '', 'g');
  base := left(base, 18);
  if char_length(base) < 3 or base !~ '[a-z]' then base := 'voice'; end if;
  candidate := base;
  while public.handle_problem(candidate, new.id) is not null loop
    n := n + 1;
    candidate := base || (floor(random() * 9000) + 1000)::int::text;
    if n > 25 then
      candidate := 'voice' || substr(replace(new.id::text, '-', ''), 1, 10);
      exit;
    end if;
  end loop;
  insert into public.profiles (id, handle, display_name)
  values (new.id, candidate, left(coalesce(meta ->> 'display_name', meta ->> 'full_name', base), 50));
  insert into public.user_settings (user_id) values (new.id);
  return new;
end $$;

-- Profiles resolve old usernames for 90 days so shared links keep working.
create or replace function public.get_profile(p_handle text, p_viewer uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_viewer uuid := public.effective_viewer(p_viewer);
  v_key text := lower(regexp_replace(coalesce(p_handle, ''), '^@', ''));
  v_id uuid;
  v_redirected boolean := false;
  v jsonb;
begin
  select p.id into v_id from public.profiles p where p.handle = v_key::citext or p.id::text = v_key;
  if v_id is null then
    select hh.profile_id into v_id from public.handle_history hh
    where hh.old_handle = v_key::citext and hh.changed_at > now() - interval '90 days'
    order by hh.changed_at desc limit 1;
    v_redirected := v_id is not null;
  end if;
  if v_id is null or public.is_blocked_between(v_id, v_viewer) then return null; end if;
  select jsonb_build_object(
    'id', p.id, 'handle', p.handle, 'display_name', p.display_name, 'bio', p.bio, 'avatar_url', p.avatar_url,
    'is_verified', p.is_verified, 'follower_count', p.follower_count, 'following_count', p.following_count,
    'blurb_count', p.blurb_count, 'topics', to_jsonb(p.topics), 'created_at', p.created_at,
    'viewer_follows', v_viewer is not null and exists (select 1 from public.follows f where f.follower_id = v_viewer and f.followee_id = p.id),
    'viewer_is_self', v_viewer is not null and p.id = v_viewer,
    'redirected_from', case when v_redirected then v_key else null end,
    'handle_changed_at', (select max(changed_at) from public.handle_history hh where hh.profile_id = p.id)
  ) into v
  from public.profiles p where p.id = v_id;
  return v;
end $$;

revoke execute on function public.handle_problem(text, uuid) from public, anon, authenticated;
revoke execute on function public.enforce_handle() from public, anon, authenticated;
grant execute on function public.check_handle(text) to anon, authenticated, service_role;
grant execute on function public.get_profile(text, uuid) to anon, authenticated, service_role;
