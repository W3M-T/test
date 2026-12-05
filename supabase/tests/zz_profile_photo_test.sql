-- Profile photo + bio editing (20261205000003): people edit their own photo and bio; a photo must be
-- in their own avatars folder; a new photo or bio queues screening; removing a photo doesn't.
create or replace function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, false);
$$;
create or replace function pg_temp.rejected(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when insufficient_privilege or check_violation then
  return true;
end $$;
grant execute on all functions in schema pg_temp to authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
  ('a7000000-0000-0000-0000-000000000001', 'photo-a@example.com', '{}'),
  ('a7000000-0000-0000-0000-000000000002', 'photo-b@example.com', '{}');
update public.profiles set onboarded_at = now() where id::text like 'a7000000-%';
delete from public.jobs where type = 'moderate_profile';

select pg_temp.as_user('a7000000-0000-0000-0000-000000000001');
set role authenticated;
-- own bio and photo
update public.profiles set bio = 'Dad of three. Tired.' where id = 'a7000000-0000-0000-0000-000000000001';
update public.profiles set avatar_url = 'https://ref.supabase.co/storage/v1/object/public/avatars/a7000000-0000-0000-0000-000000000001/1733400000000.jpg'
  where id = 'a7000000-0000-0000-0000-000000000001';
do $$ begin
  assert pg_temp.rejected($q$update public.profiles set bio = repeat('x', 161) where id = 'a7000000-0000-0000-0000-000000000001'$q$), 'bio over 160 chars refused';
  assert pg_temp.rejected($q$update public.profiles set avatar_url = 'https://evil.example/pic.jpg' where id = 'a7000000-0000-0000-0000-000000000001'$q$), 'outside photo refused';
  assert pg_temp.rejected($q$update public.profiles set avatar_url = 'https://ref.supabase.co/storage/v1/object/public/avatars/a7000000-0000-0000-0000-000000000002/x.jpg' where id = 'a7000000-0000-0000-0000-000000000001'$q$), 'someone else''s folder refused';
end $$;
-- RLS: can't touch someone else's profile (0 rows updated)
update public.profiles set bio = 'hacked' where id = 'a7000000-0000-0000-0000-000000000002';
reset role;
do $$ begin
  assert (select bio from public.profiles where id = 'a7000000-0000-0000-0000-000000000002') is null, 'other profile untouched';
  assert (select bio from public.profiles where id = 'a7000000-0000-0000-0000-000000000001') = 'Dad of three. Tired.', 'own bio saved';
  assert (select count(*) from public.jobs where type = 'moderate_profile' and payload->>'profile_id' = 'a7000000-0000-0000-0000-000000000001') = 2,
    'bio change and photo change each queue screening';
end $$;

-- removing the photo needs no screening
select pg_temp.as_user('a7000000-0000-0000-0000-000000000001');
set role authenticated;
update public.profiles set avatar_url = null where id = 'a7000000-0000-0000-0000-000000000001';
reset role;
do $$ begin
  assert (select avatar_url from public.profiles where id = 'a7000000-0000-0000-0000-000000000001') is null, 'photo removed';
  assert (select count(*) from public.jobs where type = 'moderate_profile' and payload->>'profile_id' = 'a7000000-0000-0000-0000-000000000001') = 2,
    'removing a photo queues nothing';
end $$;
