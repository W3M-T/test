-- Share videos (20261206000003, owner-only in 20261207000006): render queueing, the worker
-- hand-off, pod_video(), privacy.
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
create or replace function pg_temp.renders(p_id uuid) returns integer language sql as $$
  select count(*)::integer from public.jobs where type = 'render_video' and blurb_id = p_id and status in ('queued', 'running');
$$;
grant execute on all functions in schema pg_temp to anon, authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
  ('aa000000-0000-0000-0000-000000000001', 'video-author@example.com', '{}'),
  ('aa000000-0000-0000-0000-000000000002', 'video-viewer@example.com', '{}');
update public.profiles set handle = 'video.author', onboarded_at = now() where id = 'aa000000-0000-0000-0000-000000000001';
update public.profiles set handle = 'video.viewer', onboarded_at = now() where id = 'aa000000-0000-0000-0000-000000000002';

-- b1 named public, b2 anonymous, b3 followers-only.
insert into public.blurbs (id, author_id, status, is_anonymous, visibility, duration_ms) values
  ('aa000000-0000-0000-0000-0000000000b1', 'aa000000-0000-0000-0000-000000000001', 'processing', false, 'public', 30000),
  ('aa000000-0000-0000-0000-0000000000b2', 'aa000000-0000-0000-0000-000000000001', 'processing', true, 'public', 30000),
  ('aa000000-0000-0000-0000-0000000000b3', 'aa000000-0000-0000-0000-000000000001', 'processing', false, 'followers', 30000);

-- Going live queues one render (slightly delayed so new pods are processed first).
update public.blurbs set status = 'ready', title = 'Bedtime', topic = 'venting', audio_bucket = 'audio',
  audio_path = 'blurbs/' || id || '.m4a', audio_url = 'https://cdn/blurbs/' || id || '.m4a'
where id::text like 'aa000000-%';
do $$ begin
  assert pg_temp.renders('aa000000-0000-0000-0000-0000000000b1') = 1, 'named pod: render queued';
  assert pg_temp.renders('aa000000-0000-0000-0000-0000000000b2') = 1, 'anonymous pod: render queued';
  assert pg_temp.renders('aa000000-0000-0000-0000-0000000000b3') = 0, 'followers-only pod: no public video';
  assert (select run_after > now() from public.jobs where type = 'render_video' and blurb_id = 'aa000000-0000-0000-0000-0000000000b1'),
    'render runs after a short delay';
end $$;

-- A second change while a render is queued doesn't queue another.
update public.blurbs set title = 'Bedtime, again' where id = 'aa000000-0000-0000-0000-0000000000b1';
do $$ begin
  assert pg_temp.renders('aa000000-0000-0000-0000-0000000000b1') = 1, 'still one render';
end $$;

-- Worker: what to render; anonymous pods carry no username.
do $$
declare s jsonb := public.video_source('aa000000-0000-0000-0000-0000000000b1');
declare a jsonb := public.video_source('aa000000-0000-0000-0000-0000000000b2');
begin
  assert (s ->> 'eligible')::boolean and s ->> 'handle' = 'video.author' and s ->> 'title' = 'Bedtime, again', 'source: ' || s::text;
  assert (a ->> 'eligible')::boolean and a ->> 'handle' is null, 'anonymous source has no handle: ' || a::text;
  assert not (public.video_source('aa000000-0000-0000-0000-0000000000b3') ->> 'eligible')::boolean, 'followers-only not eligible';
  assert public.video_source(gen_random_uuid()) is null, 'unknown pod: null';
  -- A stale key is refused; the current one is stored.
  assert not public.finish_video('aa000000-0000-0000-0000-0000000000b1', 'stale', 'blurbs/x/stale.mp4', 'https://cdn/stale.mp4'), 'stale key refused';
  assert public.finish_video('aa000000-0000-0000-0000-0000000000b1', s ->> 'key', 'blurbs/aa000000-0000-0000-0000-0000000000b1/' || (s ->> 'key') || '.mp4',
    'https://cdn/v1.mp4'), 'current key stored';
end $$;
update public.jobs set status = 'done' where type = 'render_video';

-- Only the pod's owner gets the video; visitors (signed in or not) are told to share the link.
-- No new render while it's current.
select pg_temp.as_user('aa000000-0000-0000-0000-000000000001');
set role authenticated;
do $$
declare r jsonb := public.pod_video('aa000000-0000-0000-0000-0000000000b1');
begin
  assert r ->> 'status' = 'ready' and r ->> 'url' = 'https://cdn/v1.mp4', 'the owner gets the video: ' || r::text;
  assert public.pod_video('aa000000-0000-0000-0000-0000000000b3') ->> 'status' = 'unavailable', 'followers-only: no video, even for the owner';
end $$;
reset role;
select pg_temp.as_user('aa000000-0000-0000-0000-000000000002');
set role authenticated;
do $$
declare r jsonb := public.pod_video('aa000000-0000-0000-0000-0000000000b1');
begin
  assert r ->> 'status' = 'owner_only' and r ->> 'url' is null, 'a signed-in visitor gets no video: ' || r::text;
end $$;
reset role;
select pg_temp.as_anon();
set role anon;
do $$
declare r jsonb := public.pod_video('aa000000-0000-0000-0000-0000000000b1');
begin
  assert r ->> 'status' = 'owner_only' and r ->> 'url' is null, 'a signed-out visitor gets no video: ' || r::text;
  assert public.pod_video(gen_random_uuid()) ->> 'status' = 'unavailable', 'unknown pod: unavailable';
  assert pg_temp.denied($q$select public.video_source('aa000000-0000-0000-0000-0000000000b1')$q$), 'anon cannot read the source';
  assert pg_temp.denied($q$select public.finish_video('aa000000-0000-0000-0000-0000000000b1', 'k', 'p', 'u')$q$), 'anon cannot store a video';
  assert pg_temp.denied($q$select public.request_video_render(b) from public.blurbs b limit 1$q$), 'anon cannot queue renders directly';
end $$;
reset role;
do $$ begin
  assert pg_temp.renders('aa000000-0000-0000-0000-0000000000b1') = 0, 'no render for a current video';
end $$;

-- What the video shows changes → it's out of date: pod_video asks for a render, once.
update public.blurbs set topic = 'tips' where id = 'aa000000-0000-0000-0000-0000000000b1';
update public.jobs set status = 'done' where type = 'render_video';
select pg_temp.as_user('aa000000-0000-0000-0000-000000000001');
set role authenticated;
do $$ begin
  assert public.pod_video('aa000000-0000-0000-0000-0000000000b1') ->> 'status' = 'rendering', 'stale video: rendering';
  assert public.pod_video('aa000000-0000-0000-0000-0000000000b1') ->> 'status' = 'rendering', 'still rendering';
end $$;
reset role;
do $$ begin
  assert pg_temp.renders('aa000000-0000-0000-0000-0000000000b1') = 1, 'one render for the stale video';
end $$;
update public.jobs set status = 'done' where type = 'render_video';

-- A new username re-renders named pods only.
update public.profiles set handle = 'video.renamed' where id = 'aa000000-0000-0000-0000-000000000001';
do $$ begin
  assert pg_temp.renders('aa000000-0000-0000-0000-0000000000b1') = 1, 'rename: named pod re-rendered';
  assert pg_temp.renders('aa000000-0000-0000-0000-0000000000b2') = 0, 'rename: anonymous pod untouched';
end $$;

-- A render that keeps failing isn't retried on every request.
update public.jobs set status = 'failed', updated_at = now() where type = 'render_video';
update public.blurbs set title = 'Bedtime, third try' where id = 'aa000000-0000-0000-0000-0000000000b1';
select pg_temp.as_user('aa000000-0000-0000-0000-000000000001');
do $$ begin
  assert pg_temp.renders('aa000000-0000-0000-0000-0000000000b1') = 0, 'recently failed: not re-queued';
  assert public.pod_video('aa000000-0000-0000-0000-0000000000b1') ->> 'status' = 'unavailable', 'recently failed: unavailable';
end $$;

-- Blocked viewers don't get it (they're not the owner either).
insert into public.blocks (blocker_id, blocked_id) values ('aa000000-0000-0000-0000-000000000001', 'aa000000-0000-0000-0000-000000000002');
select pg_temp.as_user('aa000000-0000-0000-0000-000000000002');
set role authenticated;
do $$ begin
  assert public.pod_video('aa000000-0000-0000-0000-0000000000b2') ->> 'status' in ('owner_only', 'unavailable'), 'blocked viewer: no video';
  assert public.pod_video('aa000000-0000-0000-0000-0000000000b2') ->> 'url' is null, 'blocked viewer: no url';
end $$;
reset role;

-- Removed pods: unavailable, and finish_video refuses a render that lands after removal.
update public.blurbs set status = 'removed', removed_reason = 'author' where id = 'aa000000-0000-0000-0000-0000000000b2';
select pg_temp.as_user('aa000000-0000-0000-0000-000000000001');
do $$
declare k text := public.video_source('aa000000-0000-0000-0000-0000000000b2') ->> 'key';
begin
  assert public.pod_video('aa000000-0000-0000-0000-0000000000b2') ->> 'status' = 'unavailable', 'removed: unavailable';
  assert not public.finish_video('aa000000-0000-0000-0000-0000000000b2', k, 'p', 'u'), 'removed: render not stored';
end $$;

-- Account deletion finds every version of their videos (paths are by pod, not by user).
insert into storage.objects (bucket_id, name) values
  ('videos', 'blurbs/aa000000-0000-0000-0000-0000000000b1/old.mp4'),
  ('videos', 'blurbs/aa000000-0000-0000-0000-0000000000b1/new.mp4'),
  ('videos', 'blurbs/aa000000-0000-0000-0000-0000000000b2/anon.mp4'),
  ('videos', 'blurbs/someone-else/x.mp4');
do $$
declare v jsonb := public.account_storage_paths('aa000000-0000-0000-0000-000000000001') -> 'videos';
begin
  assert jsonb_array_length(v) = 3 and not v ? 'blurbs/someone-else/x.mp4', 'videos: ' || v::text;
  assert jsonb_array_length(public.account_storage_paths('aa000000-0000-0000-0000-000000000002') -> 'videos') = 0, 'viewer has none';
end $$;
