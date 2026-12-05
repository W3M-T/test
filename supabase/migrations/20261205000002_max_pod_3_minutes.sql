-- Pods are capped at 3 minutes (was 5), so every pod fits as one video on TikTok, Reels and
-- Shorts. Matches MAX_BLURB_MS in packages/core/src/formats.ts. Memberships will raise the limit
-- per plan later. The function is otherwise unchanged from 20261205000001_max_pod_5_minutes.sql.
create or replace function public.create_blurb(
  p_id uuid,
  p_raw_path text,
  p_duration_ms integer,
  p_caption text default null,
  p_topic text default null,
  p_is_anonymous boolean default false,
  p_parent_id uuid default null,
  p_is_duet boolean default false,
  p_visibility public.visibility default 'public'
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_parent public.blurbs;
  v_root uuid;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if p_raw_path is null or split_part(p_raw_path, '/', 1) <> v_uid::text then
    raise exception 'raw_path must be inside your own uploads folder' using errcode = '42501';
  end if;
  if p_duration_ms < 3000 or p_duration_ms > 180000 then
    raise exception 'duration must be between 3 seconds and 3 minutes' using errcode = '22023';
  end if;
  if p_topic is not null and not exists (select 1 from public.topics where slug = p_topic) then
    raise exception 'unknown topic %', p_topic using errcode = '22023';
  end if;
  -- Idempotent retries: the same id from the same author is a no-op success.
  if exists (select 1 from public.blurbs where id = p_id and author_id = v_uid) then return p_id; end if;
  if p_parent_id is not null then
    select * into v_parent from public.blurbs where id = p_parent_id;
    if v_parent.id is null or not public.can_view_blurb(v_parent, v_uid) then
      raise exception 'cannot reply to that blurb' using errcode = '42501';
    end if;
    v_root := coalesce(v_parent.root_id, v_parent.id);
  end if;
  perform public.guard_action(v_uid, 'blurb', 30, interval '1 hour', true);
  if coalesce(p_is_anonymous, false) then
    if coalesce(public.user_age(v_uid), 0) < 18 then
      raise exception 'Anonymous posting is for people 18 and older.' using errcode = '42501';
    end if;
    if (select created_at from public.profiles where id = v_uid) > now() - interval '3 days' then
      raise exception 'Anonymous posting unlocks 3 days after you join.' using errcode = '42501';
    end if;
    if (select count(*) from public.blurbs where author_id = v_uid and is_anonymous and created_at > now() - interval '24 hours') >= 3 then
      raise exception 'You can post 3 anonymous blurbs a day.' using errcode = '53400';
    end if;
  end if;

  insert into public.blurbs (id, author_id, parent_id, root_id, is_duet, status, visibility, is_anonymous,
    raw_path, duration_ms, kind, caption, topic)
  values (p_id, v_uid, p_parent_id, v_root, coalesce(p_is_duet, false) and p_parent_id is not null, 'processing',
    coalesce(p_visibility, 'public'), coalesce(p_is_anonymous, false), p_raw_path, p_duration_ms,
    public.kind_for_duration(p_duration_ms), nullif(trim(p_caption), ''), p_topic);
  return p_id;
end $$;
