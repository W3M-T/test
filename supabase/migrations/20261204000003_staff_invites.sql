-- Staff invites: grant a profile role (moderator/admin) to an email address before that person
-- signs up. The grant is applied when the auth user exists with a confirmed email, so it
-- belongs to whoever can read that inbox. Rows are added with SQL only (dashboard / service
-- role); the table is not reachable through the API.
--
--   insert into public.staff_invites (email, role) values ('someone@example.com', 'moderator');

create table public.staff_invites (
  email extensions.citext primary key,
  role text not null check (role in ('moderator', 'admin')),
  created_at timestamptz not null default now(),
  claimed_by uuid references auth.users (id) on delete set null,
  claimed_at timestamptz
);
alter table public.staff_invites enable row level security;
revoke all on public.staff_invites from anon, authenticated;

create or replace function public.apply_staff_invite() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_role text;
begin
  if new.email is null or new.email_confirmed_at is null then
    return new;
  end if;
  update public.staff_invites
     set claimed_by = new.id, claimed_at = now()
   where email = new.email::extensions.citext and claimed_by is null
  returning role into v_role;
  if v_role is not null then
    update public.profiles set role = v_role where id = new.id;
  end if;
  return new;
end $$;
revoke execute on function public.apply_staff_invite() from public, anon, authenticated;

-- Fires after on_auth_user_created (triggers run in name order), so the profile exists.
create trigger on_auth_user_staff_invite
  after insert or update of email_confirmed_at on auth.users
  for each row execute function public.apply_staff_invite();

-- Invites for people who already have a confirmed account apply immediately.
create or replace function public.apply_staff_invite_existing() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid;
begin
  select u.id into v_uid from auth.users u
   where u.email::extensions.citext = new.email and u.email_confirmed_at is not null
   limit 1;
  if v_uid is not null then
    update public.profiles set role = new.role where id = v_uid;
    new.claimed_by := v_uid;
    new.claimed_at := now();
  end if;
  return new;
end $$;
revoke execute on function public.apply_staff_invite_existing() from public, anon, authenticated;

create trigger staff_invites_apply_existing
  before insert on public.staff_invites
  for each row execute function public.apply_staff_invite_existing();
