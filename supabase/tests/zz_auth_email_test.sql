-- Auth email helpers (20261204000004): status lookup, username → email, throttle; service role only.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
values ('70000000-0000-0000-0000-000000000001', 'Talker@Example.com', now(), '{"handle":"talker"}');
insert into auth.users (id, email) values ('70000000-0000-0000-0000-000000000002', 'pending@example.com');

set role service_role;
do $$
declare r record;
begin
  select * into r from public.auth_account_status(' talker@example.com ');
  assert r.user_id = '70000000-0000-0000-0000-000000000001' and r.confirmed and r.handle = 'talker', 'status: confirmed account with handle';
  select * into r from public.auth_account_status('pending@example.com');
  assert r.user_id is not null and not r.confirmed, 'status: unconfirmed account';
  select * into r from public.auth_account_status('nobody@example.com');
  assert r.user_id is null, 'status: unknown email';

  assert public.auth_email_for_handle('@Talker') = 'Talker@Example.com', 'handle → email (case, @)';
  assert public.auth_email_for_handle('ghost') is null, 'unknown handle';

  for i in 1..3 loop
    assert public.auth_attempt_allowed('signup', 'k1', 'ip1', 3, 10), 'under per-key limit';
  end loop;
  assert not public.auth_attempt_allowed('signup', 'k1', 'ip1', 3, 10), 'per-key limit';
  assert public.auth_attempt_allowed('recovery', 'k1', 'ip1', 3, 10), 'limits are per kind';
  assert public.auth_attempt_allowed('signup', 'k2', 'ip1', 3, 4), 'other key, same ip';
  assert not public.auth_attempt_allowed('signup', 'k3', 'ip1', 3, 4), 'per-ip limit';
  assert public.auth_attempt_allowed('signup', 'k3', null, 3, 4), 'no ip: per-key only';
end $$;
reset role;

-- not callable through the API
select set_config('request.jwt.claims', json_build_object('sub', '70000000-0000-0000-0000-000000000001', 'role', 'authenticated')::text, false);
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    execute format('set role %I', r);
    begin
      perform public.auth_email_for_handle('talker');
      assert false, 'auth_email_for_handle callable by ' || r;
    exception when insufficient_privilege then null;
    end;
    begin
      perform * from public.auth_account_status('talker@example.com');
      assert false, 'auth_account_status callable by ' || r;
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.auth_attempt_allowed('login', 'x', null, 5, 5);
      assert false, 'auth_attempt_allowed callable by ' || r;
    exception when insufficient_privilege then null;
    end;
    begin
      perform 1 from public.auth_attempts;
      assert false, 'auth_attempts readable by ' || r;
    exception when insufficient_privilege then null;
    end;
    reset role;
  end loop;
end $$;
select set_config('request.jwt.claims', '', false);
