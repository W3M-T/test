-- For You order for a signed-in viewer (20261207000007): new pods first, then pods they've heard
-- to the end, then their own. Nothing is dropped.
insert into auth.users (id, email) values
  ('fe000000-0000-0000-0000-000000000001', 'feed-viewer@example.com'),
  ('fe000000-0000-0000-0000-000000000002', 'feed-author@example.com');
update public.profiles set onboarded_at = now() where id in ('fe000000-0000-0000-0000-000000000001', 'fe000000-0000-0000-0000-000000000002');
insert into public.blurbs (id, author_id, status, visibility, duration_ms, topic, published_at, score) values
  ('fe000000-0000-0000-0000-0000000000a1', 'fe000000-0000-0000-0000-000000000002', 'ready', 'public', 30000, 'tips', now() - interval '1 hour', 1),   -- new to the viewer
  ('fe000000-0000-0000-0000-0000000000a2', 'fe000000-0000-0000-0000-000000000002', 'ready', 'public', 30000, 'tips', now() - interval '1 hour', 100), -- heard (best score)
  ('fe000000-0000-0000-0000-0000000000a3', 'fe000000-0000-0000-0000-000000000001', 'ready', 'public', 30000, 'tips', now() - interval '1 hour', 50);  -- the viewer's own
insert into public.listens (blurb_id, user_id, listener_key, listened_ms, completed)
  values ('fe000000-0000-0000-0000-0000000000a2', 'fe000000-0000-0000-0000-000000000001', 'fe000000-0000-0000-0000-000000000001', 30000, true);

select set_config('request.jwt.claims', json_build_object('sub', 'fe000000-0000-0000-0000-000000000001', 'role', 'authenticated')::text, false);
set role authenticated;
do $$
declare ids uuid[] := (select array_agg(id) from public.get_feed('for_you', null, 50) where id::text like 'fe000000-%');
begin
  assert ids = array['fe000000-0000-0000-0000-0000000000a1', 'fe000000-0000-0000-0000-0000000000a2', 'fe000000-0000-0000-0000-0000000000a3']::uuid[],
    'new, then heard, then own: ' || coalesce(ids::text, 'none');
end $$;
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', false);
set role anon;
do $$ begin
  assert (select count(*) from public.get_feed('for_you', null, 50) where id::text like 'fe000000-%') = 3, 'signed out: all three';
  raise notice 'feed order assertions passed';
end $$;
reset role;
