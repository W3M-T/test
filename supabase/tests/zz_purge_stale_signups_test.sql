-- Stale sign-ups (20261216000001): unconfirmed accounts older than a day with no activity are
-- deleted; anything confirmed, recent, signed in, onboarded, staff or active is kept.
insert into auth.users (id, email, created_at, email_confirmed_at, last_sign_in_at, raw_user_meta_data) values
  ('1e000000-0000-0000-0000-000000000001', 'purge-stale@example.com',     now() - interval '2 days', null,  null,  '{}'),
  ('1e000000-0000-0000-0000-000000000002', 'purge-recent@example.com',    now() - interval '1 hour', null,  null,  '{}'),
  ('1e000000-0000-0000-0000-000000000003', 'purge-confirmed@example.com', now() - interval '2 days', now(), null,  '{}'),
  ('1e000000-0000-0000-0000-000000000004', 'purge-signedin@example.com',  now() - interval '2 days', null,  now(), '{}'),
  ('1e000000-0000-0000-0000-000000000005', 'purge-onboarded@example.com', now() - interval '2 days', null,  null,  '{}'),
  ('1e000000-0000-0000-0000-000000000006', 'purge-staff@example.com',     now() - interval '2 days', null,  null,  '{}');
update public.profiles set onboarded_at = now() where id = '1e000000-0000-0000-0000-000000000005';
update public.profiles set role = 'moderator' where id = '1e000000-0000-0000-0000-000000000006';

do $$
declare n integer;
begin
  n := public.purge_stale_signups();
  assert n = 1, format('exactly the stale sign-up is purged (got %s)', n);
  assert not exists (select 1 from auth.users where id = '1e000000-0000-0000-0000-000000000001'), 'stale one gone';
  assert (select count(*) from auth.users where id::text like '1e000000-%') = 5, 'the other five are kept';
  assert not exists (select 1 from public.profiles where id = '1e000000-0000-0000-0000-000000000001'), 'its profile went with it';
  assert public.purge_stale_signups() = 0, 'a second run finds nothing';
  assert not has_function_privilege('anon', 'public.purge_stale_signups()', 'execute'), 'anon can''t call it';
  assert not has_function_privilege('authenticated', 'public.purge_stale_signups()', 'execute'), 'signed-in users can''t call it';
end $$;

delete from auth.users where id::text like '1e000000-%';
