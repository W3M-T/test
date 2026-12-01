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

  -- Onboarding change (not rate limited), stored lowercase.
  update public.profiles set handle = 'Sam.Talks', onboarded_at = now() where id = '00000000-0000-0000-0000-0000000000a3';
  assert (select handle::text from public.profiles where id = '00000000-0000-0000-0000-0000000000a3') = 'sam.talks', 'stored lowercase';

  -- Old handle redirects; it can't be grabbed by someone else for 30 days.
  assert public.get_profile('sam') ->> 'handle' = 'sam.talks' and public.get_profile('@sam') ->> 'redirected_from' = 'sam', 'old handle redirects';

  -- Second change right after onboarding is fine (history predates onboarding)…
  perform pg_sleep(0.01);
  begin
    update public.profiles set handle = 'kai' where id = '00000000-0000-0000-0000-0000000000a3';
    assert false, 'cannot take a taken handle';
  exception when check_violation then null; end;
  begin
    update public.profiles set handle = 'support' where id = '00000000-0000-0000-0000-0000000000a3';
    assert false, 'cannot take a reserved handle';
  exception when check_violation then null; end;
end $$;
reset role;

-- After onboarding, one change per week.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4');
set role authenticated;
update public.profiles set onboarded_at = now() - interval '1 day' where id = '00000000-0000-0000-0000-0000000000a4';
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

-- Service role (seeds/admin) may assign reserved handles.
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
set role service_role;
update public.profiles set handle = 'poddn' where id = '00000000-0000-0000-0000-0000000000a2';
reset role;
do $$ begin
  assert (select handle::text from public.profiles where id = '00000000-0000-0000-0000-0000000000a2') = 'poddn', 'service role bypass';
end $$;

\echo '  username assertions passed'
