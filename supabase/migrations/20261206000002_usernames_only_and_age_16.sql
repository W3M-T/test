-- Poddn names people by their username only, and is for people 16 and older.
--
-- 1. Display names are usernames. Nobody's real name is shown anywhere, so profiles.display_name
--    always equals the handle (kept as a column because cards, exports and older app builds read it).
-- 2. Minimum age 16 (was 13). Anonymous posting stays 18+.

-- 1. Display name = username ------------------------------------------------------------------------
create or replace function public.display_name_is_handle() returns trigger
language plpgsql set search_path = public as $$
begin
  new.display_name := left(new.handle::text, 50);
  return new;
end $$;
revoke execute on function public.display_name_is_handle() from public, anon, authenticated;

-- Named to sort after profiles_enforce_handle (same-timing triggers run alphabetically), so it
-- copies the handle after that trigger has normalized it ("KAI.Speaks" → "kai.speaks").
drop trigger if exists profiles_zz_display_name_is_handle on public.profiles;
create trigger profiles_zz_display_name_is_handle before insert or update of display_name, handle on public.profiles
  for each row execute function public.display_name_is_handle();

update public.profiles set display_name = handle::text where display_name is distinct from handle::text;

-- 2. Minimum age 16 -----------------------------------------------------------------------------------
create or replace function public.user_status_problem(p_uid uuid, p_needs_onboarding boolean default false) returns text
language plpgsql stable security definer set search_path = public as $$
declare p public.profiles;
begin
  if p_uid is null then return 'Sign in to do that.'; end if;
  select * into p from public.profiles where id = p_uid;
  if p.id is null then return 'Account not found.'; end if;
  if p.deleted_at is not null then return 'This account is being deleted.'; end if;
  if p.suspension_reason = 'age' then return 'You need to be 16 or older to use Poddn.'; end if;
  if p.banned_at is not null then return 'This account was suspended for breaking the community guidelines.'; end if;
  if p.suspended_until is not null and p.suspended_until > now() then
    return 'Your account is suspended until ' || to_char(p.suspended_until at time zone 'UTC', 'Mon FMDD, YYYY') || '.';
  end if;
  if p_needs_onboarding and not exists (
    select 1 from public.user_private u where u.user_id = p_uid and u.age_confirmed_at is not null
  ) then
    return 'Finish setting up your account first.';
  end if;
  return null;
end $$;

-- p_display_name stays in the signature for older clients; it's ignored (the name is the username).
create or replace function public.complete_onboarding(
  p_handle text, p_display_name text, p_topics text[], p_birthdate date
) returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  v_uid uuid := auth.uid();
  v_existing public.user_private;
  v_age integer;
  v_topics text[];
  problem text;
  underage constant text := 'You need to be 16 or older to use Poddn.';
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  problem := public.user_status_problem(v_uid);
  if problem = underage then
    return jsonb_build_object('ok', false, 'code', 'underage', 'error', underage);
  end if;
  if problem is not null then raise exception '%', problem using errcode = '42501'; end if;

  select * into v_existing from public.user_private where user_id = v_uid;
  -- A confirmed birthdate can't be changed later (no retrying the age gate).
  if v_existing.age_confirmed_at is not null then p_birthdate := v_existing.birthdate; end if;
  if p_birthdate is null or p_birthdate > current_date or p_birthdate < (current_date - interval '120 years')::date then
    raise exception 'Enter a valid date of birth.' using errcode = '22023';
  end if;
  v_age := extract(year from age(current_date, p_birthdate))::integer;

  if v_age < 16 then
    -- Persist the block (so the gate can't be retried with another date) and return an error
    -- object instead of raising, which would roll the block back.
    insert into public.user_private (user_id, birthdate, age_confirmed_at) values (v_uid, p_birthdate, null)
      on conflict (user_id) do update set birthdate = excluded.birthdate;
    update public.profiles set suspended_until = 'infinity', suspension_reason = 'age' where id = v_uid;
    update public.blurbs set author_hidden = true where author_id = v_uid;
    return jsonb_build_object('ok', false, 'code', 'underage', 'error', underage);
  end if;

  insert into public.user_private (user_id, birthdate, age_confirmed_at) values (v_uid, p_birthdate, now())
    on conflict (user_id) do update set birthdate = excluded.birthdate,
      age_confirmed_at = coalesce(public.user_private.age_confirmed_at, now());

  -- Interests are tags (#Newborns, #Toddlers, …); unknown ones are dropped.
  select coalesce(array_agg(t order by t), '{}') into v_topics
  from (select distinct t from unnest(coalesce(p_topics, '{}')) t where exists (select 1 from public.tags where slug = t)) s;

  update public.profiles set
    handle = coalesce(nullif(lower(trim(p_handle)), ''), handle),
    topics = v_topics,
    onboarded_at = coalesce(onboarded_at, now())
  where id = v_uid;

  return public.get_profile(v_uid::text, v_uid) || jsonb_build_object('ok', true);
end $$;
