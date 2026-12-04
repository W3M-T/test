-- Public launch hardening.
--
-- 1. profiles: anyone could read every column through the REST API (moderation state, strikes,
--    suspension reasons, deletion timestamps). Limit direct SELECT to the public profile columns.
--    onboarded_at stays readable: the web login and the mobile app check it on the user's own row.
--    Everything else is served through security-definer RPCs (get_profile, get_my_settings, …).
-- 2. is_blocked_between / can_view_blurb(_id) took arbitrary user ids, so any caller could probe
--    who blocked whom. RLS insert policies now use self-scoped wrappers that only take auth.uid();
--    the general helpers stay callable by security-definer functions and the service role.
-- 3. Trigger functions are never called directly: revoke EXECUTE from API roles
--    (EXECUTE is checked at CREATE TRIGGER, not when the trigger fires).
-- 4. Pin search_path on the pure ranking helpers (Supabase advisor: function_search_path_mutable).

-- 1. profiles column privileges ------------------------------------------------------------------
revoke select on public.profiles from anon, authenticated;
grant select (
  id, handle, display_name, bio, avatar_url, is_verified, topics,
  follower_count, following_count, blurb_count, created_at, onboarded_at
) on public.profiles to anon, authenticated;

-- 2. self-scoped helpers for RLS ------------------------------------------------------------------
create or replace function public.blocked_with_me(p_other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_blocked_between((select auth.uid()), p_other)
$$;

create or replace function public.can_i_view_blurb(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.can_view_blurb_id(p_id, (select auth.uid()))
$$;

revoke execute on function public.blocked_with_me(uuid) from public, anon;
revoke execute on function public.can_i_view_blurb(uuid) from public, anon;
grant execute on function public.blocked_with_me(uuid) to authenticated, service_role;
grant execute on function public.can_i_view_blurb(uuid) to authenticated, service_role;

drop policy if exists follows_insert on public.follows;
create policy follows_insert on public.follows for insert to authenticated
  with check (follower_id = (select auth.uid()) and not public.blocked_with_me(followee_id));

drop policy if exists likes_insert on public.likes;
create policy likes_insert on public.likes for insert to authenticated
  with check (user_id = (select auth.uid()) and public.can_i_view_blurb(blurb_id));

drop policy if exists saves_insert on public.saves;
create policy saves_insert on public.saves for insert to authenticated
  with check (user_id = (select auth.uid()) and public.can_i_view_blurb(blurb_id));

drop policy if exists comments_insert on public.comments;
create policy comments_insert on public.comments for insert to authenticated
  with check (author_id = (select auth.uid()) and source = 'app' and public.can_i_view_blurb(blurb_id));

revoke execute on function public.is_blocked_between(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.can_view_blurb(public.blurbs, uuid) from public, anon, authenticated;
revoke execute on function public.can_view_blurb_id(uuid, uuid) from public, anon, authenticated;
grant execute on function public.is_blocked_between(uuid, uuid) to service_role;
grant execute on function public.can_view_blurb(public.blurbs, uuid) to service_role;
grant execute on function public.can_view_blurb_id(uuid, uuid) to service_role;

-- 3. trigger functions ----------------------------------------------------------------------------
revoke execute on function public.on_block_insert() from public, anon, authenticated;
revoke execute on function public.on_blurb_insert() from public, anon, authenticated;
revoke execute on function public.on_blurb_status() from public, anon, authenticated;
revoke execute on function public.on_comment_change() from public, anon, authenticated;
revoke execute on function public.on_follow_change() from public, anon, authenticated;
revoke execute on function public.on_like_change() from public, anon, authenticated;
revoke execute on function public.on_save_change() from public, anon, authenticated;
revoke execute on function public.on_share_insert() from public, anon, authenticated;

-- 4. search_path on pure helpers ------------------------------------------------------------------
alter function public.tier_for(integer, real) set search_path = public;
alter function public.quality_score(integer, integer, integer, integer, integer, integer, integer, integer) set search_path = public;
alter function public.half_life_hours(public.blurb_kind) set search_path = public;
alter function public.kind_for_duration(integer) set search_path = public;
alter function public.mix_feed(uuid[], uuid[], uuid[], integer) set search_path = public;
