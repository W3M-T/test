-- Usernames only (display_name = handle) and minimum age 16 (20261206000002).
create or replace function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, false);
$$;
grant execute on all functions in schema pg_temp to anon, authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
  ('a9000000-0000-0000-0000-000000000001', 'u16-fifteen@example.com', '{}'),
  ('a9000000-0000-0000-0000-000000000002', 'u16-sixteen@example.com', '{}');

-- 15 is too young; the block sticks.
select pg_temp.as_user('a9000000-0000-0000-0000-000000000001');
set role authenticated;
do $$
declare r jsonb := public.complete_onboarding('fifteen.yo', 'Real Name', '{}', (current_date - interval '15 years 11 months')::date);
begin
  assert not (r ->> 'ok')::boolean and r ->> 'code' = 'underage' and r ->> 'error' = 'You need to be 16 or older to use Poddn.', '15 rejected: ' || r::text;
  r := public.complete_onboarding('fifteen.yo', 'Real Name', '{}', '1990-01-01');
  assert r ->> 'code' = 'underage', 'no retrying with another date';
end $$;
reset role;
do $$ begin
  assert public.user_status_problem('a9000000-0000-0000-0000-000000000001') = 'You need to be 16 or older to use Poddn.', 'status says 16';
end $$;

-- 16 today is fine; the name typed is ignored, the username is the name.
select pg_temp.as_user('a9000000-0000-0000-0000-000000000002');
set role authenticated;
do $$
declare r jsonb := public.complete_onboarding('sixteen.yo', 'Jane Realname', array['teens'], (current_date - interval '16 years')::date);
begin
  assert (r ->> 'ok')::boolean, '16 accepted: ' || r::text;
  assert r ->> 'display_name' = 'sixteen.yo', 'display name is the username: ' || (r ->> 'display_name');
end $$;
-- Trying to set a display name directly doesn't stick.
update public.profiles set display_name = 'Jane Realname' where id = 'a9000000-0000-0000-0000-000000000002';
reset role;
do $$ begin
  assert (select display_name from public.profiles where id = 'a9000000-0000-0000-0000-000000000002') = 'sixteen.yo', 'display name stays the username';
end $$;
-- A username change carries over.
update public.profiles set handle = 'sixteen.renamed' where id = 'a9000000-0000-0000-0000-000000000002';
do $$ begin
  assert (select display_name from public.profiles where id = 'a9000000-0000-0000-0000-000000000002') = 'sixteen.renamed', 'follows handle changes';
  assert not exists (select 1 from public.profiles where display_name is distinct from handle::text), 'every profile: display_name = handle; offenders: ' || coalesce((select string_agg(handle || '=' || display_name, ', ') from public.profiles where display_name is distinct from handle::text), '');
end $$;
