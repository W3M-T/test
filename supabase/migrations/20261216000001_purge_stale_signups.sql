-- Sign-ups that never confirmed their email within a day are deleted.
--
-- Why: bots were filling in the web sign-up form with strangers' email addresses (to flood those
-- inboxes). Each one left an unconfirmed account behind that can never be used, and they piled up
-- as "members" on the admin dashboard. A real person who comes back later simply signs up again,
-- which already replaces a pending sign-up.
--
-- The web app calls this on each sign-up (service role only). Belt and braces: an account is only
-- deleted if it has never confirmed, never signed in, never finished its profile, isn't staff and
-- has no activity at all.

create or replace function public.purge_stale_signups() returns integer
language plpgsql volatile security definer set search_path = public, auth as $$
declare
  v_n integer;
begin
  with stale as (
    select u.id
    from auth.users u
    left join public.profiles p on p.id = u.id
    where u.email_confirmed_at is null
      and u.phone_confirmed_at is null
      and u.last_sign_in_at is null
      and coalesce(u.is_anonymous, false) = false
      and u.created_at < now() - interval '24 hours'
      and p.onboarded_at is null
      and coalesce(p.role, 'user') = 'user'
      and not exists (select 1 from public.blurbs b where b.author_id = u.id)
      and not exists (select 1 from public.comments c where c.author_id = u.id)
      and not exists (select 1 from public.listens l where l.user_id = u.id)
      and not exists (select 1 from wwtb.members m where m.user_id = u.id)
    limit 500
  ), gone as (
    delete from auth.users where id in (select id from stale) returning 1
  )
  select count(*) into v_n from gone;
  return v_n;
end $$;

revoke all on function public.purge_stale_signups() from public, anon, authenticated;
grant execute on function public.purge_stale_signups() to service_role;
