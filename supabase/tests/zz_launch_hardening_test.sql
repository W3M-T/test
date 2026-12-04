-- Public launch hardening (20261204000002): profile column privileges, self-scoped RLS helpers,
-- trigger/helper functions not callable through the API.
create or replace function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, false);
$$;
create or replace function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', '{"role":"anon"}', false);
$$;
create or replace function pg_temp.denied(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when insufficient_privilege then
  return true;
end $$;
create or replace function pg_temp.rejected(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when insufficient_privilege or check_violation then
  return true;
end $$;
grant execute on all functions in schema pg_temp to anon, authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
  ('50000000-0000-0000-0000-000000000001', 'launch-a@example.com', '{}'),
  ('50000000-0000-0000-0000-000000000002', 'launch-b@example.com', '{}');
update public.profiles set onboarded_at = now() where id::text like '50000000-%';
insert into public.user_private (user_id, birthdate, age_confirmed_at)
  select id, '1990-01-01', now() from public.profiles where id::text like '50000000-%'
  on conflict (user_id) do update set age_confirmed_at = excluded.age_confirmed_at;
insert into public.blurbs (id, author_id, status)
  values ('50000000-0000-0000-0000-0000000000b1', '50000000-0000-0000-0000-000000000002', 'ready');

-- signed in: own public columns readable, moderation columns not
select pg_temp.as_user('50000000-0000-0000-0000-000000000001');
set role authenticated;
do $$ begin
  assert (select onboarded_at is not null from public.profiles where id = '50000000-0000-0000-0000-000000000001'),
    'own onboarded_at readable (login flow)';
  assert pg_temp.denied('select role from public.profiles limit 1'), 'role hidden';
  assert pg_temp.denied('select strikes, suspension_reason, banned_at from public.profiles limit 1'), 'moderation state hidden';
  assert pg_temp.denied('select * from public.profiles limit 1'), 'select * refused';
  assert pg_temp.denied($q$select public.is_blocked_between('50000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002')$q$),
    'block probe refused';
  assert pg_temp.denied($q$select public.can_view_blurb_id('50000000-0000-0000-0000-0000000000b1', '50000000-0000-0000-0000-000000000002')$q$),
    'visibility probe refused';
end $$;
insert into public.likes (user_id, blurb_id) values ('50000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-0000000000b1');
insert into public.saves (user_id, blurb_id) values ('50000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-0000000000b1');
insert into public.comments (author_id, blurb_id, body, source)
  values ('50000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-0000000000b1', 'hello', 'app');
insert into public.follows (follower_id, followee_id) values ('50000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002');
reset role;

-- after a block, the self-scoped policies still refuse interaction
insert into public.blocks (blocker_id, blocked_id) values ('50000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000001');
select pg_temp.as_user('50000000-0000-0000-0000-000000000001');
set role authenticated;
do $$ begin
  assert pg_temp.rejected($q$insert into public.follows (follower_id, followee_id)
    values ('50000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002')$q$), 'follow refused after block';
  assert pg_temp.rejected($q$insert into public.comments (author_id, blurb_id, body, source)
    values ('50000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-0000000000b1', 'again', 'app')$q$), 'comment refused after block';
end $$;
reset role;

-- signed out: public columns and public RPCs only
select pg_temp.as_anon();
set role anon;
do $$ begin
  assert (select count(*) from public.profiles where id::text like '50000000-%') = 2, 'anon reads public profile columns';
  assert pg_temp.denied('select strikes from public.profiles limit 1'), 'anon cannot read strikes';
  assert pg_temp.denied($q$select public.can_i_view_blurb('50000000-0000-0000-0000-0000000000b1')$q$), 'anon cannot call RLS helper';
  assert pg_temp.denied('select public.on_like_change()'), 'trigger functions not callable';
  assert (public.get_profile('50000000-0000-0000-0000-000000000002', null)) is not null, 'get_profile still public';
end $$;
reset role;
