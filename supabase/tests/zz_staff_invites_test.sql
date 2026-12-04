-- Staff invites (20261204000003): a role granted to an email applies on confirmed sign-up only.
insert into public.staff_invites (email, role) values ('Founder@Example.com', 'moderator');

-- unconfirmed sign-up (code sent, not yet entered): no role
insert into auth.users (id, email) values ('60000000-0000-0000-0000-000000000001', 'founder@example.com');
do $$ begin
  assert (select role from public.profiles where id = '60000000-0000-0000-0000-000000000001') = 'user', 'unconfirmed user gets no role';
end $$;

-- code entered: email confirmed → moderator, invite claimed
update auth.users set email_confirmed_at = now() where id = '60000000-0000-0000-0000-000000000001';
do $$ begin
  assert (select role from public.profiles where id = '60000000-0000-0000-0000-000000000001') = 'moderator', 'confirmed user gets invited role';
  assert public.is_moderator('60000000-0000-0000-0000-000000000001'), 'is_moderator';
  assert (select claimed_by from public.staff_invites where lower(email::text) = 'founder@example.com') = '60000000-0000-0000-0000-000000000001', 'invite claimed';
end $$;

-- other users are unaffected; invites for existing confirmed accounts apply immediately
insert into auth.users (id, email, email_confirmed_at) values ('60000000-0000-0000-0000-000000000002', 'later@example.com', now());
do $$ begin
  assert (select role from public.profiles where id = '60000000-0000-0000-0000-000000000002') = 'user', 'uninvited user stays user';
end $$;
insert into public.staff_invites (email, role) values ('later@example.com', 'admin');
do $$ begin
  assert (select role from public.profiles where id = '60000000-0000-0000-0000-000000000002') = 'admin', 'existing account promoted on invite';
end $$;

-- not reachable through the API
select set_config('request.jwt.claims', json_build_object('sub', '60000000-0000-0000-0000-000000000002', 'role', 'authenticated')::text, false);
set role authenticated;
do $$
begin
  begin
    perform 1 from public.staff_invites;
    assert false, 'staff_invites readable by API roles';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.staff_invites (email, role) values ('me@example.com', 'admin');
    assert false, 'staff_invites writable by API roles';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
