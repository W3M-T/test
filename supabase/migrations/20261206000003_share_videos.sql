-- Share videos: every public pod can be shared as a captioned vertical MP4.
--
-- The worker renders it (render_video job) as soon as a pod goes live, and again whenever what
-- the video shows changes (title, category, anonymity, the author's username). Videos live in a
-- public `videos` bucket at blurbs/{blurb id}/{key}.mp4. The path never contains the author's id,
-- so an anonymous pod's video can't be traced back to its author, and the key changes with the
-- content, so a CDN never serves a stale version.

-- 1. Storage ---------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('videos', 'videos', true, 52428800, array['video/mp4'])
on conflict (id) do nothing;

-- 2. Columns ---------------------------------------------------------------------------------------
alter table public.blurbs
  add column if not exists video_path text,
  add column if not exists video_url text,
  -- video_key(blurb) at render time; differs from the live value when the video is out of date.
  add column if not exists video_key text;

-- What the video shows, hashed. Bump 'v1' to re-render every video after a design change.
create or replace function public.video_key(p_blurb public.blurbs) returns text
language sql stable security definer set search_path = public as $$
  select left(md5(concat_ws('|', 'v1', p_blurb.audio_path, p_blurb.duration_ms, p_blurb.title, p_blurb.topic,
    p_blurb.is_anonymous,
    case when p_blurb.is_anonymous then '' else (select handle::text from public.profiles where id = p_blurb.author_id) end)), 16)
$$;

-- Public pods only: the bucket is public, so followers-only or hidden pods never get a video.
create or replace function public.video_eligible(p_blurb public.blurbs) returns boolean
language sql stable security definer set search_path = public as $$
  select p_blurb.status = 'ready' and p_blurb.visibility = 'public' and not p_blurb.author_hidden
    and p_blurb.audio_bucket = 'audio' and p_blurb.audio_path is not null
$$;

-- Queue a render unless one is already waiting. Returns true if a job is queued or running.
create or replace function public.request_video_render(p_blurb public.blurbs, p_delay interval default interval '0') returns boolean
language plpgsql volatile security definer set search_path = public as $$
begin
  if exists (select 1 from public.jobs where type = 'render_video' and blurb_id = p_blurb.id and status in ('queued', 'running')) then
    return true;
  end if;
  -- A pod whose render keeps failing isn't retried more than once an hour.
  if exists (select 1 from public.jobs where type = 'render_video' and blurb_id = p_blurb.id and status = 'failed'
             and updated_at > now() - interval '1 hour') then
    return false;
  end if;
  -- Bounded queue: renders never crowd out new pods being processed.
  if (select count(*) from public.jobs where type = 'render_video' and status = 'queued') >= 200 then
    return false;
  end if;
  insert into public.jobs (type, blurb_id, run_after) values ('render_video', p_blurb.id, now() + p_delay);
  return true;
end $$;

-- 3. Render when a pod goes live or what its video shows changes ------------------------------------
create or replace function public.on_blurb_video() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.video_eligible(new) and new.video_key is distinct from public.video_key(new) then
    -- A short delay lets the job that just published the pod finish, and new pods go first.
    perform public.request_video_render(new, interval '15 seconds');
  end if;
  return null;
end $$;

drop trigger if exists blurbs_video on public.blurbs;
create trigger blurbs_video after update of status, title, topic, is_anonymous, visibility, author_hidden, audio_bucket
  on public.blurbs for each row execute function public.on_blurb_video();

-- A new username changes the videos of their named (not anonymous) pods.
create or replace function public.on_profile_handle_video() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.handle is distinct from old.handle then
    perform public.request_video_render(b, interval '30 seconds') from public.blurbs b
      where b.author_id = new.id and not b.is_anonymous and public.video_eligible(b);
  end if;
  return null;
end $$;

drop trigger if exists profiles_video on public.profiles;
create trigger profiles_video after update of handle on public.profiles
  for each row execute function public.on_profile_handle_video();

-- 4. Worker: what to render, and recording the result ----------------------------------------------
create or replace function public.video_source(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when b.id is null then null else jsonb_build_object(
    'id', b.id,
    'eligible', public.video_eligible(b),
    'key', public.video_key(b),
    'current_key', b.video_key,
    'current_path', b.video_path,
    'title', b.title,
    'topic', b.topic,
    'is_anonymous', b.is_anonymous,
    'handle', case when b.is_anonymous then null else (select handle::text from public.profiles where id = b.author_id) end,
    'duration_ms', b.duration_ms,
    'audio_path', b.audio_path,
    'waveform', to_jsonb(b.waveform),
    'transcript_segments', b.transcript_segments
  ) end
  from (select 1) one left join public.blurbs b on b.id = p_id
$$;

-- Store the rendered video if the pod is still eligible and still shows what was rendered.
-- Returns false (and stores nothing) otherwise; the worker then deletes the file it uploaded.
create or replace function public.finish_video(p_id uuid, p_key text, p_path text, p_url text) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare v_blurb public.blurbs;
begin
  select * into v_blurb from public.blurbs where id = p_id for update;
  if v_blurb.id is null or not public.video_eligible(v_blurb) or public.video_key(v_blurb) <> p_key then
    return false;
  end if;
  update public.blurbs set video_path = p_path, video_url = p_url, video_key = p_key where id = p_id;
  return true;
end $$;

-- 5. Clients: get the video, or ask for it ---------------------------------------------------------
-- {status: 'ready', url} | {status: 'rendering'} | {status: 'unavailable'}
create or replace function public.pod_video(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_blurb public.blurbs;
begin
  select * into v_blurb from public.blurbs where id = p_id;
  if v_blurb.id is null or not public.video_eligible(v_blurb) or not public.can_view_blurb(v_blurb, auth.uid()) then
    return jsonb_build_object('status', 'unavailable');
  end if;
  if v_blurb.video_url is not null and v_blurb.video_key = public.video_key(v_blurb) then
    return jsonb_build_object('status', 'ready', 'url', v_blurb.video_url);
  end if;
  if public.request_video_render(v_blurb) then
    return jsonb_build_object('status', 'rendering');
  end if;
  return jsonb_build_object('status', 'unavailable');
end $$;

-- 6. Account deletion also removes videos -----------------------------------------------------------
create or replace function public.account_storage_paths(p_user_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'audio', coalesce((select jsonb_agg(distinct audio_path) from public.blurbs
      where author_id = p_user_id and audio_path is not null), '[]'::jsonb),
    'uploads', coalesce((select jsonb_agg(name) from storage.objects
      where bucket_id = 'uploads' and name like p_user_id::text || '/%'), '[]'::jsonb),
    'avatars', coalesce((select jsonb_agg(name) from storage.objects
      where bucket_id = 'avatars' and name like p_user_id::text || '/%'), '[]'::jsonb),
    -- Every version of every video of theirs (by blurb id: video paths don't contain the user id).
    'videos', coalesce((select jsonb_agg(o.name) from storage.objects o
      join public.blurbs b on o.name like 'blurbs/' || b.id::text || '/%'
      where o.bucket_id = 'videos' and b.author_id = p_user_id), '[]'::jsonb)
  )
$$;

-- 7. Privileges ------------------------------------------------------------------------------------
revoke execute on function public.video_key(public.blurbs) from public, anon, authenticated;
revoke execute on function public.video_eligible(public.blurbs) from public, anon, authenticated;
revoke execute on function public.request_video_render(public.blurbs, interval) from public, anon, authenticated;
revoke execute on function public.on_blurb_video() from public, anon, authenticated;
revoke execute on function public.on_profile_handle_video() from public, anon, authenticated;
revoke execute on function public.video_source(uuid) from public, anon, authenticated;
revoke execute on function public.finish_video(uuid, text, text, text) from public, anon, authenticated;
revoke execute on function public.account_storage_paths(uuid) from public, anon, authenticated;
revoke execute on function public.pod_video(uuid) from public;
grant execute on function public.video_source(uuid) to service_role;
grant execute on function public.finish_video(uuid, text, text, text) to service_role;
grant execute on function public.account_storage_paths(uuid) to service_role;
grant execute on function public.pod_video(uuid) to anon, authenticated, service_role;

-- 8. Pods already live get a video ------------------------------------------------------------------
select public.request_video_render(b, make_interval(secs => 15 + 5 * (row_number() over (order by b.published_at))::int))
from public.blurbs b where public.video_eligible(b);
