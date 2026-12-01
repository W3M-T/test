-- Username rules, availability, changes and redirects.
create or replace function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, false);
$$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@example.com'),
  ('00000000-0000-0000-0000-0000000000a2', '..j@example.com'),
  ('00000000-0000-0000-0000-0000000000a3', 'sam@example.com'),
  ('00000000-0000-0000-0000-0000000000a4', 'kai@example.com');

do $$ begin
  assert (select handle::text from public.profiles where id = '00000000-0000-0000-0000-0000000000a1') ~ '^admin[0-9]{4}$', 'reserved email local-part gets a suffix';
  assert (select handle::text from public.profiles where id = '00000000-0000-0000-0000-0000000000a2') ~ '^voice([0-9]{4})?$', 'unusable local-part falls back';
end $$;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
set role authenticated;
do $$
declare r jsonb;
begin
  r := public.check_handle('Sam.Talks');
  assert (r ->> 'available')::boolean and r ->> 'handle' = 'sam.talks', 'available + normalized';
  assert (public.check_handle('sam') ->> 'available')::boolean, 'your own handle is available to you';
  r := public.check_handle('KAI');
  assert not (r ->> 'available')::boolean and r ->> 'reason' = 'That username is taken.', 'taken, case-insensitive';
  assert jsonb_array_length(r -> 'suggestions') between 1 and 3, 'suggestions offered';
  assert public.check_handle('admin') ->> 'reason' = 'That username is reserved.', 'reserved';
  assert public.check_handle('poddn_fan') ->> 'reason' = 'That username is reserved.', 'brand impersonation';
  assert public.check_handle('ab') ->> 'reason' like 'Use 3–24%', 'too short';
  assert public.check_handle('12345') ->> 'reason' = 'Include at least one letter.', 'needs a letter';
  assert public.check_handle('_sam') ->> 'reason' like 'Can’t start%', 'leading underscore';
  assert public.check_handle('sa..m') ->> 'reason' = 'No double periods.', 'double period';
  assert public.check_handle('sam!') ->> 'reason' like 'Use 3–24%', 'bad characters';

  -- Onboarding (complete_onboarding sets onboarded_at server-side), stored lowercase.
  r := public.complete_onboarding('Sam.Talks', 'Sam', array['technology'], '1995-05-05');
  assert (r ->> 'ok')::boolean and r ->> 'handle' = 'sam.talks', 'onboarded';
  assert (select handle::text from public.profiles where id = '00000000-0000-0000-0000-0000000000a3') = 'sam.talks', 'stored lowercase';
  -- Pre-onboarding renames leave no history: no hold, no redirect (B5).
  assert public.get_profile('sam') is null, 'pre-onboarding handle does not redirect';

  -- First change after onboarding is allowed and leaves history: the old name redirects.
  update public.profiles set handle = 'sam.speaks' where id = '00000000-0000-0000-0000-0000000000a3';
  assert public.get_profile('sam.talks') ->> 'handle' = 'sam.speaks'
    and public.get_profile('@sam.talks') ->> 'redirected_from' = 'sam.talks', 'old handle redirects';
  -- …and it stays available to its previous owner (the hold only blocks others).
  assert (public.check_handle('sam.talks') ->> 'available')::boolean, 'previous owner can take it back';

  begin
    update public.profiles set handle = 'kai' where id = '00000000-0000-0000-0000-0000000000a3';
    assert false, 'cannot take a taken handle';
  exception when check_violation then null; end;
  begin
    update public.profiles set handle = 'support' where id = '00000000-0000-0000-0000-0000000000a3';
    assert false, 'cannot take a reserved handle';
  exception when check_violation then null; end;
  -- onboarded_at is no longer client-writable, so the weekly cooldown can't be reset (B4).
  begin
    update public.profiles set onboarded_at = null where id = '00000000-0000-0000-0000-0000000000a3';
    assert false, 'onboarded_at must not be client-writable';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- After onboarding, one change per week.
update public.profiles set onboarded_at = now() - interval '1 day' where id = '00000000-0000-0000-0000-0000000000a4';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4');
set role authenticated;
update public.profiles set handle = 'kai.speaks' where id = '00000000-0000-0000-0000-0000000000a4';
do $$ begin
  begin
    update public.profiles set handle = 'kai.again' where id = '00000000-0000-0000-0000-0000000000a4';
    assert false, 'weekly limit';
  exception when check_violation then null; end;
  -- Case-only edits don't count as a change.
  update public.profiles set handle = 'KAI.SPEAKS' where id = '00000000-0000-0000-0000-0000000000a4';
end $$;
reset role;

-- The released handle is protected from other users for 30 days.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
do $$ begin
  assert public.check_handle('kai') ->> 'reason' like 'That username was just released%', 'released handle cooldown';
end $$;
reset role;

-- Handle burning (B5): a not-yet-onboarded account cycling through names leaves nothing behind,
-- and is capped at 5 renames.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a5', 'burner@example.com');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a5');
set role authenticated;
do $$ begin
  for i in 1..5 loop
    update public.profiles set handle = 'burn' || i || '.x' where id = '00000000-0000-0000-0000-0000000000a5';
  end loop;
  begin
    update public.profiles set handle = 'burn6.x' where id = '00000000-0000-0000-0000-0000000000a5';
    assert false, 'pre-onboarding rename cap';
  exception when check_violation then null; end;
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
do $$ begin
  assert public.get_profile('burn1.x') is null, 'burned name does not redirect to the burner';
  assert (public.check_handle('burn1.x') ->> 'available')::boolean, 'burned name is immediately claimable';
end $$;
reset role;

-- check_handle needs a signed-in user and is rate limited (B9).
select set_config('request.jwt.claims', '{"role":"anon"}', false);
set role anon;
do $$ begin
  begin
    perform public.check_handle('anything');
    assert false, 'anon cannot enumerate handles';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4');
set role authenticated;
do $$ begin
  for i in 1..60 loop perform public.check_handle('probe' || i); end loop;
  begin
    perform public.check_handle('probe61');
    assert false, 'check_handle rate limit';
  exception when sqlstate '53400' then null; end;
end $$;
reset role;

-- Service role (seeds/admin) may assign reserved handles.
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
set role service_role;
update public.profiles set handle = 'poddn' where id = '00000000-0000-0000-0000-0000000000a2';
reset role;
do $$ begin
  assert (select handle::text from public.profiles where id = '00000000-0000-0000-0000-0000000000a2') = 'poddn', 'service role bypass';
end $$;

\echo '  username assertions passed'
