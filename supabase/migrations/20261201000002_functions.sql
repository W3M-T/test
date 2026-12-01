-- Poddn functions: triggers, counters, notifications, feed + ranking, devices, jobs.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();
create trigger blurbs_touch before update on public.blurbs for each row execute function public.touch_updated_at();
create trigger jobs_touch before update on public.jobs for each row execute function public.touch_updated_at();

-- The effective viewer. Service-role callers (the Vercel device API, the worker) may act
-- on behalf of a user by passing p_viewer; everyone else is auth.uid().
create or replace function public.effective_viewer(p_viewer uuid) returns uuid
language sql stable set search_path = public as $$
  select case when coalesce(auth.role(), '') = 'service_role' then coalesce(p_viewer, auth.uid()) else auth.uid() end
$$;

create or replace function public.is_blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select a is not null and b is not null and exists (
    select 1 from public.blocks
    where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a)
  )
$$;

create or replace function public.can_view_blurb(p_blurb public.blurbs, p_viewer uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select
    (p_blurb.author_id = p_viewer)
    or (
      p_blurb.status = 'ready'
      and not public.is_blocked_between(p_blurb.author_id, p_viewer)
      and (
        p_blurb.visibility = 'public'
        or exists (select 1 from public.follows f where f.follower_id = p_viewer and f.followee_id = p_blurb.author_id)
      )
    )
$$;

-- For RLS policies: a policy subquery would itself be filtered by blurbs RLS, so look the
-- row up with definer rights instead.
create or replace function public.can_view_blurb_id(p_id uuid, p_viewer uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select public.can_view_blurb(b, p_viewer) from public.blurbs b where b.id = p_id), false)
$$;

-- Mirrors tierFor() in packages/core/src/ranking.ts
create or replace function public.tier_for(p_listens integer, p_quality real) returns smallint
language plpgsql immutable as $$
declare
  t smallint := 0;
begin
  if p_listens >= 50 and p_quality >= 0.45 then t := 1; end if;
  if t = 1 and p_listens >= 500 and p_quality >= 0.55 then t := 2; end if;
  if t = 2 and p_listens >= 5000 and p_quality >= 0.62 then t := 3; end if;
  return t;
end $$;

-- Mirrors qualityScore() in packages/core/src/ranking.ts
create or replace function public.quality_score(
  p_listens integer, p_completions integer, p_replays integer, p_likes integer,
  p_saves integer, p_shares integer, p_voice_replies integer, p_follows_from integer
) returns real
language sql immutable as $$
  select greatest(0, least(1,
    0.65 * ((p_completions + 5)::real / (p_listens + 10))
    + 0.35 * least(1, (1.5 * p_replays + 2 * p_likes + 3 * p_saves + 4 * p_shares + 6 * p_voice_replies + 8 * p_follows_from)::real / (p_listens + 10))
  ))::real
$$;

create or replace function public.half_life_hours(p_kind public.blurb_kind) returns real
language sql immutable as $$
  select case p_kind when 'extended' then 48 when 'deep_dive' then 96 else 18 end::real
$$;

create or replace function public.kind_for_duration(p_ms integer) returns public.blurb_kind
language sql immutable as $$
  select case
    when p_ms <= 30000 then 'thought'
    when p_ms <= 90000 then 'blurb'
    when p_ms <= 300000 then 'extended'
    else 'deep_dive' end::public.blurb_kind
$$;

-- ---------------------------------------------------------------------------
-- New users → profile + settings
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  base text;
  candidate text;
  n integer := 0;
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  base := lower(regexp_replace(coalesce(meta ->> 'handle', split_part(coalesce(new.email, ''), '@', 1), ''), '[^a-zA-Z0-9_.]', '', 'g'));
  base := left(base, 18);
  if char_length(base) < 3 then base := 'voice'; end if;
  candidate := base;
  while exists (select 1 from public.profiles where handle = candidate::citext) loop
    n := n + 1;
    candidate := base || (floor(random() * 9000) + 1000)::int::text;
    exit when n > 20;
  end loop;
  insert into public.profiles (id, handle, display_name)
  values (new.id, candidate, left(coalesce(meta ->> 'display_name', meta ->> 'full_name', base), 50));
  insert into public.user_settings (user_id) values (new.id);
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------
create or replace function public.notify(p_user uuid, p_actor uuid, p_type public.notification_type, p_blurb uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_user is null or p_user = p_actor then return; end if;
  if public.is_blocked_between(p_user, p_actor) then return; end if;
  -- Collapse duplicate like/follow notifications within an hour (un-like/re-like spam).
  if p_type in ('like', 'follow') and exists (
    select 1 from public.notifications
    where user_id = p_user and actor_id = p_actor and type = p_type
      and blurb_id is not distinct from p_blurb and created_at > now() - interval '1 hour'
  ) then return; end if;
  insert into public.notifications (user_id, actor_id, type, blurb_id) values (p_user, p_actor, p_type, p_blurb);
end $$;

-- ---------------------------------------------------------------------------
-- Counter triggers
-- ---------------------------------------------------------------------------
create or replace function public.on_like_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_author uuid;
begin
  if tg_op = 'INSERT' then
    update public.blurbs set like_count = like_count + 1 where id = new.blurb_id returning author_id into v_author;
    perform public.notify(v_author, new.user_id, 'like', new.blurb_id);
    return new;
  else
    update public.blurbs set like_count = greatest(0, like_count - 1) where id = old.blurb_id;
    return old;
  end if;
end $$;
create trigger likes_count after insert or delete on public.likes for each row execute function public.on_like_change();

create or replace function public.on_save_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update public.blurbs set save_count = save_count + 1 where id = new.blurb_id;
    return new;
  else
    update public.blurbs set save_count = greatest(0, save_count - 1) where id = old.blurb_id;
    return old;
  end if;
end $$;
create trigger saves_count after insert or delete on public.saves for each row execute function public.on_save_change();

create or replace function public.on_share_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.blurbs set share_count = share_count + 1 where id = new.blurb_id;
  return new;
end $$;
create trigger shares_count after insert on public.shares for each row execute function public.on_share_insert();

create or replace function public.on_comment_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_author uuid;
begin
  if tg_op = 'INSERT' then
    update public.blurbs set comment_count = comment_count + 1 where id = new.blurb_id returning author_id into v_author;
    perform public.notify(v_author, new.author_id, 'comment', new.blurb_id);
    return new;
  else
    update public.blurbs set comment_count = greatest(0, comment_count - 1) where id = old.blurb_id;
    return old;
  end if;
end $$;
create trigger comments_count after insert or delete on public.comments for each row execute function public.on_comment_change();

create or replace function public.on_follow_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update public.profiles set follower_count = follower_count + 1 where id = new.followee_id;
    update public.profiles set following_count = following_count + 1 where id = new.follower_id;
    if new.source_blurb_id is not null then
      update public.blurbs set follow_from_count = follow_from_count + 1 where id = new.source_blurb_id;
    end if;
    perform public.notify(new.followee_id, new.follower_id, 'follow', null);
    return new;
  else
    update public.profiles set follower_count = greatest(0, follower_count - 1) where id = old.followee_id;
    update public.profiles set following_count = greatest(0, following_count - 1) where id = old.follower_id;
    return old;
  end if;
end $$;
create trigger follows_count after insert or delete on public.follows for each row execute function public.on_follow_change();

-- Blocking someone also removes follows in both directions.
create or replace function public.on_block_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.follows
  where (follower_id = new.blocker_id and followee_id = new.blocked_id)
     or (follower_id = new.blocked_id and followee_id = new.blocker_id);
  return new;
end $$;
create trigger blocks_unfollow after insert on public.blocks for each row execute function public.on_block_insert();

-- ---------------------------------------------------------------------------
-- Blurb lifecycle
-- ---------------------------------------------------------------------------
create or replace function public.on_blurb_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'processing' then
    insert into public.jobs (type, blurb_id) values ('process_audio', new.id);
  end if;
  return new;
end $$;
create trigger blurbs_enqueue after insert on public.blurbs for each row execute function public.on_blurb_insert();

create or replace function public.on_blurb_status() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_parent_author uuid;
begin
  if new.status = 'ready' and old.status is distinct from 'ready' then
    new.published_at := coalesce(new.published_at, now());
    new.kind := public.kind_for_duration(new.duration_ms);
    new.quality := public.quality_score(new.listen_count, new.completion_count, new.replay_count, new.like_count,
      new.save_count, new.share_count, new.reply_count, new.follow_from_count);
    new.score := new.quality;
    new.tier := public.tier_for(new.listen_count, new.quality);
    if not new.is_anonymous then
      update public.profiles set blurb_count = blurb_count + 1 where id = new.author_id;
    end if;
    if new.parent_id is not null then
      update public.blurbs set reply_count = reply_count + 1 where id = new.parent_id returning author_id into v_parent_author;
      perform public.notify(v_parent_author, case when new.is_anonymous then null else new.author_id end,
        case when new.is_duet then 'duet' else 'reply' end::public.notification_type, new.id);
    end if;
  elsif old.status = 'ready' and new.status in ('removed', 'failed') then
    if not new.is_anonymous then
      update public.profiles set blurb_count = greatest(0, blurb_count - 1) where id = new.author_id;
    end if;
    if new.parent_id is not null then
      update public.blurbs set reply_count = greatest(0, reply_count - 1) where id = new.parent_id;
    end if;
  end if;
  return new;
end $$;
create trigger blurbs_status before update of status on public.blurbs
  for each row execute function public.on_blurb_status();

-- Client entry point after uploading raw audio to storage: uploads/{uid}/{blurb_id}.{ext}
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
  if p_duration_ms < 3000 or p_duration_ms > 900000 then
    raise exception 'duration must be between 3 seconds and 15 minutes' using errcode = '22023';
  end if;
  if p_topic is not null and not exists (select 1 from public.topics where slug = p_topic) then
    raise exception 'unknown topic %', p_topic using errcode = '22023';
  end if;
  if p_parent_id is not null then
    select * into v_parent from public.blurbs where id = p_parent_id;
    if v_parent.id is null or not public.can_view_blurb(v_parent, v_uid) then
      raise exception 'cannot reply to that blurb' using errcode = '42501';
    end if;
    v_root := coalesce(v_parent.root_id, v_parent.id);
  end if;
  -- Light rate limit: 30 posts per hour.
  if (select count(*) from public.blurbs where author_id = v_uid and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'slow down — too many posts this hour' using errcode = '53400';
  end if;

  insert into public.blurbs (id, author_id, parent_id, root_id, is_duet, status, visibility, is_anonymous,
    raw_path, duration_ms, kind, caption, topic)
  values (p_id, v_uid, p_parent_id, v_root, coalesce(p_is_duet, false) and p_parent_id is not null, 'processing',
    coalesce(p_visibility, 'public'), coalesce(p_is_anonymous, false), p_raw_path, p_duration_ms,
    public.kind_for_duration(p_duration_ms), nullif(trim(p_caption), ''), p_topic);
  return p_id;
end $$;

create or replace function public.update_blurb(p_id uuid, p_caption text default null, p_title text default null, p_topic text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.blurbs set
    caption = coalesce(nullif(trim(p_caption), ''), caption),
    title = coalesce(nullif(trim(p_title), ''), title),
    topic = coalesce(p_topic, topic)
  where id = p_id and author_id = auth.uid();
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
end $$;

create or replace function public.delete_blurb(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.blurbs set status = 'removed', removed_reason = 'author'
  where id = p_id and author_id = auth.uid() and status <> 'removed';
  if found then
    insert into public.jobs (type, blurb_id) values ('delete_audio', p_id);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Cards: the one place a blurb is turned into what clients render.
-- ---------------------------------------------------------------------------
create type public.blurb_card as (
  id uuid,
  kind public.blurb_kind,
  status public.blurb_status,
  duration_ms integer,
  audio_url text,
  waveform real[],
  title text,
  caption text,
  transcript text,
  transcript_segments jsonb,
  topic text,
  is_anonymous boolean,
  is_duet boolean,
  parent_id uuid,
  root_id uuid,
  created_at timestamptz,
  listen_count integer,
  like_count integer,
  reply_count integer,
  comment_count integer,
  share_count integer,
  save_count integer,
  author jsonb,
  parent jsonb,
  viewer jsonb
);

-- Internal: no visibility checks here, callers filter first.
create or replace function public.blurb_cards(p_ids uuid[], p_viewer uuid) returns setof public.blurb_card
language sql stable security definer set search_path = public as $$
  select
    b.id, b.kind, b.status, b.duration_ms, b.audio_url, b.waveform, b.title, b.caption, b.transcript,
    b.transcript_segments, b.topic, b.is_anonymous, b.is_duet, b.parent_id, b.root_id,
    coalesce(b.published_at, b.created_at),
    b.listen_count, b.like_count, b.reply_count, b.comment_count, b.share_count, b.save_count,
    case when b.is_anonymous and b.author_id is distinct from p_viewer
      then jsonb_build_object('id', null, 'handle', 'anonymous', 'display_name', 'Anonymous', 'avatar_url', null, 'is_verified', false)
      else jsonb_build_object('id', p.id, 'handle', p.handle, 'display_name', p.display_name, 'avatar_url', p.avatar_url, 'is_verified', p.is_verified)
    end,
    case when par.id is null then null
      else jsonb_build_object('id', par.id, 'title', par.title,
        'author_handle', case when par.is_anonymous then 'anonymous' else pp.handle::text end)
    end,
    jsonb_build_object(
      'liked', p_viewer is not null and exists (select 1 from public.likes l where l.blurb_id = b.id and l.user_id = p_viewer),
      'saved', p_viewer is not null and exists (select 1 from public.saves s where s.blurb_id = b.id and s.user_id = p_viewer),
      'following', p_viewer is not null and not b.is_anonymous
        and exists (select 1 from public.follows f where f.follower_id = p_viewer and f.followee_id = b.author_id),
      'is_author', p_viewer is not null and b.author_id = p_viewer
    )
  from unnest(p_ids) with ordinality as ids(id, ord)
  join public.blurbs b on b.id = ids.id
  join public.profiles p on p.id = b.author_id
  left join public.blurbs par on par.id = b.parent_id
  left join public.profiles pp on pp.id = par.author_id
  order by ids.ord
$$;

-- Mirrors mixFeed()/slotFor() in packages/core/src/ranking.ts (70% ranked / 20% emerging / 10% explore).
create or replace function public.mix_feed(p_ranked uuid[], p_emerging uuid[], p_explore uuid[], p_limit integer)
returns uuid[] language plpgsql immutable as $$
declare
  result uuid[] := '{}';
  cur integer[] := array[1, 1, 1];
  lens integer[] := array[coalesce(cardinality(p_ranked), 0), coalesce(cardinality(p_emerging), 0), coalesce(cardinality(p_explore), 0)];
  i integer := 0;
  slot integer;
  order_try integer[];
  k integer;
  pool integer;
  pick uuid;
  candidate uuid;
begin
  while coalesce(cardinality(result), 0) < p_limit loop
    slot := case when i % 10 in (3, 7) then 2 when i % 10 = 9 then 3 else 1 end;
    order_try := array[slot, 1, 2, 3];
    pick := null;
    foreach pool in array order_try loop
      while cur[pool] <= lens[pool] loop
        candidate := case pool when 1 then p_ranked[cur[pool]] when 2 then p_emerging[cur[pool]] else p_explore[cur[pool]] end;
        cur[pool] := cur[pool] + 1;
        if candidate is not null and not (candidate = any (result)) then
          pick := candidate;
          exit;
        end if;
      end loop;
      exit when pick is not null;
    end loop;
    exit when pick is null;
    result := result || pick;
    i := i + 1;
  end loop;
  return result;
end $$;

-- ---------------------------------------------------------------------------
-- Feeds
-- ---------------------------------------------------------------------------
create or replace function public.get_feed(
  p_mode text default 'for_you',
  p_topic text default null,
  p_limit integer default 10,
  p_exclude uuid[] default '{}',
  p_before timestamptz default null,
  p_viewer uuid default null
) returns setof public.blurb_card
language plpgsql stable security definer set search_path = public as $$
declare
  v_viewer uuid := public.effective_viewer(p_viewer);
  v_key text := v_viewer::text;
  v_limit integer := least(greatest(coalesce(p_limit, 10), 1), 50);
  v_exclude uuid[] := coalesce(p_exclude, '{}');
  v_ids uuid[];
  v_ranked uuid[];
  v_emerging uuid[];
  v_explore uuid[];
begin
  if p_mode = 'following' then
    if v_viewer is null then return; end if;
    select coalesce(array_agg(s.id order by s.ts desc), '{}') into v_ids from (
      select b.id, coalesce(b.published_at, b.created_at) as ts
      from public.blurbs b
      join public.follows f on f.followee_id = b.author_id and f.follower_id = v_viewer
      where b.status = 'ready' and not b.is_anonymous and (b.parent_id is null or b.is_duet)
        and (p_before is null or coalesce(b.published_at, b.created_at) < p_before)
        and not (b.id = any (v_exclude))
      order by ts desc
      limit v_limit
    ) s;
    return query select * from public.blurb_cards(v_ids, v_viewer);
    return;
  end if;

  if p_mode = 'trending' then
    select coalesce(array_agg(s.id order by s.trending_score desc, s.score desc), '{}') into v_ids from (
      select b.id, b.trending_score, b.score
      from public.blurbs b
      where b.status = 'ready' and b.visibility = 'public' and (b.parent_id is null or b.is_duet)
        and (p_topic is null or b.topic = p_topic)
        and not (b.id = any (v_exclude))
        and not public.is_blocked_between(b.author_id, v_viewer)
        and coalesce(b.published_at, b.created_at) > now() - interval '7 days'
      order by b.trending_score desc, b.score desc
      limit v_limit
    ) s;
    return query select * from public.blurb_cards(v_ids, v_viewer);
    return;
  end if;

  -- for_you / topic: candidate pool + affinity + 70/20/10 mix
  with aff_listen as (
    select b.topic, count(*)::real as n
    from public.listens l join public.blurbs b on b.id = l.blurb_id
    where v_viewer is not null and l.user_id = v_viewer and l.completed
      and l.created_at > now() - interval '30 days' and b.topic is not null
    group by b.topic
  ), aff as (
    select topic, least(1.5, n / nullif(sum(n) over (), 0) * 1.5)::real as affinity from aff_listen
    union all
    -- Onboarding interests seed affinity until real listening history exists.
    select t as topic, 0.5::real from public.profiles pr, unnest(pr.topics) t
    where pr.id = v_viewer and not exists (select 1 from aff_listen)
  ), cand as (
    select b.id, b.topic, b.score, b.listen_count, coalesce(b.published_at, b.created_at) as ts,
      coalesce((select max(a.affinity) from aff a where a.topic = b.topic), 0) as affinity,
      exists (select 1 from public.follows f where f.follower_id = v_viewer and f.followee_id = b.author_id and not b.is_anonymous) as followed
    from public.blurbs b
    where b.status = 'ready' and b.visibility = 'public' and (b.parent_id is null or b.is_duet)
      and (p_topic is null or b.topic = p_topic)
      and (v_viewer is null or b.author_id <> v_viewer)
      and not (b.id = any (v_exclude))
      and coalesce(b.published_at, b.created_at) > now() - interval '60 days'
      and not public.is_blocked_between(b.author_id, v_viewer)
      and not exists (
        select 1 from public.listens l where v_key is not null and l.listener_key = v_key and l.blurb_id = b.id and l.completed
      )
  )
  select
    coalesce((select array_agg(id order by ps desc) from (
      select id, score * (1 + affinity) * (case when followed then 1.15 else 1 end) as ps from cand
      order by ps desc limit v_limit * 2) r), '{}'),
    coalesce((select array_agg(id order by rnd desc) from (
      select id, random() * (1 + affinity) as rnd from cand
      where listen_count < 50 and ts > now() - interval '72 hours'
      order by rnd desc limit v_limit) e), '{}'),
    coalesce((select array_agg(id order by score desc) from (
      select id, score from cand where affinity = 0 and p_topic is null
      order by score desc limit v_limit) x), '{}')
  into v_ranked, v_emerging, v_explore;

  v_ids := public.mix_feed(v_ranked, v_emerging, v_explore, v_limit);
  return query select * from public.blurb_cards(v_ids, v_viewer);
end $$;

create or replace function public.get_blurb(p_id uuid, p_viewer uuid default null) returns setof public.blurb_card
language plpgsql stable security definer set search_path = public as $$
declare
  v_viewer uuid := public.effective_viewer(p_viewer);
  v_blurb public.blurbs;
begin
  select * into v_blurb from public.blurbs where id = p_id;
  if v_blurb.id is null or v_blurb.status = 'removed' or not public.can_view_blurb(v_blurb, v_viewer) then return; end if;
  return query select * from public.blurb_cards(array[p_id], v_viewer);
end $$;

-- Voice replies under a blurb, oldest first (reads like a conversation).
create or replace function public.get_replies(p_id uuid, p_limit integer default 30, p_after timestamptz default null, p_viewer uuid default null)
returns setof public.blurb_card
language plpgsql stable security definer set search_path = public as $$
declare
  v_viewer uuid := public.effective_viewer(p_viewer);
  v_ids uuid[];
begin
  select coalesce(array_agg(s.id order by s.ts), '{}') into v_ids from (
    select b.id, coalesce(b.published_at, b.created_at) as ts from public.blurbs b
    where b.parent_id = p_id and public.can_view_blurb(b, v_viewer) and b.status = 'ready'
      and (p_after is null or coalesce(b.published_at, b.created_at) > p_after)
    order by ts limit least(greatest(coalesce(p_limit, 30), 1), 100)
  ) s;
  return query select * from public.blurb_cards(v_ids, v_viewer);
end $$;

create or replace function public.get_profile(p_handle text, p_viewer uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_viewer uuid := public.effective_viewer(p_viewer);
  v jsonb;
begin
  select jsonb_build_object(
    'id', p.id, 'handle', p.handle, 'display_name', p.display_name, 'bio', p.bio, 'avatar_url', p.avatar_url,
    'is_verified', p.is_verified, 'follower_count', p.follower_count, 'following_count', p.following_count,
    'blurb_count', p.blurb_count, 'topics', to_jsonb(p.topics), 'created_at', p.created_at,
    'viewer_follows', v_viewer is not null and exists (select 1 from public.follows f where f.follower_id = v_viewer and f.followee_id = p.id),
    'viewer_is_self', v_viewer is not null and p.id = v_viewer
  ) into v
  from public.profiles p
  where (p.handle = p_handle::extensions.citext or p.id::text = p_handle)
    and not public.is_blocked_between(p.id, v_viewer);
  return v;
end $$;

create or replace function public.get_profile_blurbs(
  p_profile_id uuid, p_tab text default 'blurbs', p_limit integer default 20, p_before timestamptz default null, p_viewer uuid default null
) returns setof public.blurb_card
language plpgsql stable security definer set search_path = public as $$
declare
  v_viewer uuid := public.effective_viewer(p_viewer);
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_ids uuid[];
begin
  if p_tab = 'saved' then
    if v_viewer is null or v_viewer <> p_profile_id then return; end if;
    select coalesce(array_agg(s.blurb_id order by s.created_at desc), '{}') into v_ids from (
      select sv.blurb_id, sv.created_at from public.saves sv join public.blurbs b on b.id = sv.blurb_id
      where sv.user_id = v_viewer and b.status = 'ready' and (p_before is null or sv.created_at < p_before)
      order by sv.created_at desc limit v_limit
    ) s;
  else
    select coalesce(array_agg(s.id order by s.ts desc), '{}') into v_ids from (
      select b.id, coalesce(b.published_at, b.created_at) as ts from public.blurbs b
      where b.author_id = p_profile_id
        and (p_tab <> 'replies' or b.parent_id is not null)
        and (p_tab <> 'blurbs' or b.parent_id is null or b.is_duet)
        -- Anonymous posts never show on a public profile; the author sees them in their own list.
        and (not b.is_anonymous or b.author_id = v_viewer)
        and (b.status = 'ready' or (b.author_id = v_viewer and b.status in ('processing', 'failed')))
        and public.can_view_blurb(b, v_viewer)
        and (p_before is null or coalesce(b.published_at, b.created_at) < p_before)
      order by ts desc limit v_limit
    ) s;
  end if;
  return query select * from public.blurb_cards(v_ids, v_viewer);
end $$;

create or replace function public.search_blurbs(p_query text, p_limit integer default 20, p_viewer uuid default null)
returns setof public.blurb_card
language plpgsql stable security definer set search_path = public as $$
declare
  v_viewer uuid := public.effective_viewer(p_viewer);
  v_q tsquery := websearch_to_tsquery('english', coalesce(p_query, ''));
  v_ids uuid[];
begin
  if coalesce(trim(p_query), '') = '' then return; end if;
  select coalesce(array_agg(s.id order by s.rank desc), '{}') into v_ids from (
    select b.id, ts_rank(b.search, v_q) * (0.5 + b.quality) as rank
    from public.blurbs b
    where b.search @@ v_q and b.status = 'ready' and b.visibility = 'public'
      and not public.is_blocked_between(b.author_id, v_viewer)
    order by rank desc limit least(greatest(coalesce(p_limit, 20), 1), 50)
  ) s;
  return query select * from public.blurb_cards(v_ids, v_viewer);
end $$;

create or replace function public.search_profiles(p_query text, p_limit integer default 20)
returns table (id uuid, handle text, display_name text, bio text, avatar_url text, is_verified boolean,
  follower_count integer, following_count integer, blurb_count integer, topics text[], created_at timestamptz)
language sql stable security definer set search_path = public, extensions as $$
  select p.id, p.handle::text, p.display_name, p.bio, p.avatar_url, p.is_verified,
    p.follower_count, p.following_count, p.blurb_count, p.topics, p.created_at
  from public.profiles p
  where coalesce(trim(p_query), '') <> ''
    and (p.handle::text ilike '%' || trim(p_query) || '%' or p.display_name ilike '%' || trim(p_query) || '%')
    and not public.is_blocked_between(p.id, auth.uid())
  order by greatest(similarity(p.handle::text, p_query), similarity(p.display_name, p_query)) desc, p.follower_count desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50)
$$;

create or replace function public.get_comments(p_blurb_id uuid, p_limit integer default 50, p_before timestamptz default null, p_viewer uuid default null)
returns table (id uuid, blurb_id uuid, body text, source text, created_at timestamptz, author jsonb)
language plpgsql stable security definer set search_path = public as $$
declare
  v_viewer uuid := public.effective_viewer(p_viewer);
  v_blurb public.blurbs;
begin
  select * into v_blurb from public.blurbs b where b.id = p_blurb_id;
  if v_blurb.id is null or not public.can_view_blurb(v_blurb, v_viewer) then return; end if;
  return query
    select c.id, c.blurb_id, c.body, c.source, c.created_at,
      jsonb_build_object('id', p.id, 'handle', p.handle, 'display_name', p.display_name, 'avatar_url', p.avatar_url, 'is_verified', p.is_verified)
    from public.comments c join public.profiles p on p.id = c.author_id
    where c.blurb_id = p_blurb_id and (p_before is null or c.created_at < p_before)
      and not public.is_blocked_between(c.author_id, v_viewer)
    order by c.created_at desc
    limit least(greatest(coalesce(p_limit, 50), 1), 100);
end $$;

create or replace function public.get_notifications(p_limit integer default 50, p_before timestamptz default null)
returns table (id uuid, type public.notification_type, created_at timestamptz, read_at timestamptz, actor jsonb, blurb jsonb)
language sql stable security definer set search_path = public as $$
  select n.id, n.type, n.created_at, n.read_at,
    case when a.id is null then null else jsonb_build_object('id', a.id, 'handle', a.handle, 'display_name', a.display_name, 'avatar_url', a.avatar_url, 'is_verified', a.is_verified) end,
    case when b.id is null then null else jsonb_build_object('id', b.id, 'title', b.title) end
  from public.notifications n
  left join public.profiles a on a.id = n.actor_id
  left join public.blurbs b on b.id = n.blurb_id
  where n.user_id = auth.uid() and (p_before is null or n.created_at < p_before)
  order by n.created_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 100)
$$;

create or replace function public.mark_notifications_read() returns void
language sql security definer set search_path = public as $$
  update public.notifications set read_at = now() where user_id = auth.uid() and read_at is null
$$;

-- ---------------------------------------------------------------------------
-- Signals
-- ---------------------------------------------------------------------------
create or replace function public.record_listen(
  p_blurb_id uuid,
  p_listened_ms integer,
  p_completed boolean default false,
  p_replay boolean default false,
  p_source text default 'feed',
  p_listener_key text default null,
  p_user_id uuid default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := public.effective_viewer(p_user_id);
  v_key text := coalesce(v_user::text, nullif(trim(p_listener_key), ''), 'anon');
  v_duration integer;
  v_listened integer := greatest(0, coalesce(p_listened_ms, 0));
  v_completed boolean;
  v_prev boolean;
  v_prev_completed boolean;
begin
  select duration_ms into v_duration from public.blurbs where id = p_blurb_id and status = 'ready';
  if v_duration is null then return; end if;
  v_listened := least(v_listened, v_duration);
  v_completed := coalesce(p_completed, false)
    or (v_duration > 90000 and v_listened >= 90000)
    or (v_duration <= 90000 and v_listened >= v_duration * 0.9);
  -- Ignore bursts (double-fired events, scripted spam): one event per listener per blurb per 5s.
  if v_key <> 'anon' and exists (
    select 1 from public.listens where listener_key = v_key and blurb_id = p_blurb_id and created_at > now() - interval '5 seconds'
  ) then return; end if;

  select bool_or(true), bool_or(completed) into v_prev, v_prev_completed
  from public.listens where listener_key = v_key and blurb_id = p_blurb_id and v_key <> 'anon';

  insert into public.listens (blurb_id, user_id, listener_key, listened_ms, completed, is_replay, source)
  values (p_blurb_id, v_user, v_key, v_listened, v_completed, coalesce(p_replay, false) or coalesce(v_prev, false), coalesce(p_source, 'feed'));

  update public.blurbs set
    listen_count = listen_count + case when coalesce(v_prev, false) then 0 else 1 end,
    replay_count = replay_count + case when coalesce(v_prev, false) or coalesce(p_replay, false) then 1 else 0 end,
    completion_count = completion_count + case when v_completed and not coalesce(v_prev_completed, false) then 1 else 0 end
  where id = p_blurb_id;
end $$;

create or replace function public.record_share(p_blurb_id uuid, p_channel text default 'link', p_user_id uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.blurbs where id = p_blurb_id and status = 'ready') then return; end if;
  insert into public.shares (blurb_id, user_id, channel)
  values (p_blurb_id, public.effective_viewer(p_user_id), left(coalesce(p_channel, 'link'), 30));
end $$;

-- ---------------------------------------------------------------------------
-- Ranking refresh (called by the Railway worker every few minutes)
-- ---------------------------------------------------------------------------
create or replace function public.refresh_blurb_scores() returns integer
language plpgsql security definer set search_path = public as $$
declare v_count integer;
begin
  with recent as (
    select b.id,
      coalesce((select count(*) from public.listens l where l.blurb_id = b.id and l.created_at > now() - interval '24 hours'), 0) as l24,
      coalesce((select count(*) from public.likes k where k.blurb_id = b.id and k.created_at > now() - interval '24 hours'), 0) as k24,
      coalesce((select count(*) from public.shares s where s.blurb_id = b.id and s.created_at > now() - interval '24 hours'), 0) as s24,
      coalesce((select count(*) from public.blurbs r where r.parent_id = b.id and r.status = 'ready' and r.published_at > now() - interval '24 hours'), 0) as r24
    from public.blurbs b
    where b.status = 'ready' and (coalesce(b.published_at, b.created_at) > now() - interval '60 days' or b.score > 0.0001)
  ), q as (
    select b.id,
      public.quality_score(b.listen_count, b.completion_count, b.replay_count, b.like_count, b.save_count,
        b.share_count, b.reply_count, b.follow_from_count) as quality,
      extract(epoch from now() - coalesce(b.published_at, b.created_at)) / 3600.0 as age_h,
      public.half_life_hours(b.kind) as hl,
      r.l24 * 0.2 + r.k24 + r.s24 * 3 + r.r24 * 4 as trending
    from public.blurbs b join recent r on r.id = b.id
  )
  update public.blurbs b set
    quality = q.quality,
    score = (q.quality * power(0.5, greatest(0, q.age_h) / q.hl))::real,
    tier = public.tier_for(b.listen_count, q.quality),
    trending_score = q.trending::real,
    scored_at = now()
  from q where q.id = b.id;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- ---------------------------------------------------------------------------
-- Jobs (worker queue)
-- ---------------------------------------------------------------------------
create or replace function public.claim_job(p_worker text, p_types text[] default array['process_audio', 'delete_audio'])
returns setof public.jobs
language plpgsql security definer set search_path = public as $$
begin
  return query
  update public.jobs j set status = 'running', locked_by = p_worker, locked_at = now(), attempts = j.attempts + 1
  where j.id = (
    select id from public.jobs
    where type = any (p_types)
      and ((status = 'queued' and run_after <= now())
        or (status = 'running' and locked_at < now() - interval '10 minutes'))
    order by run_after, id
    limit 1
    for update skip locked
  )
  returning j.*;
end $$;

create or replace function public.complete_job(p_id bigint) returns void
language sql security definer set search_path = public as $$
  update public.jobs set status = 'done', last_error = null where id = p_id
$$;

create or replace function public.fail_job(p_id bigint, p_error text) returns void
language plpgsql security definer set search_path = public as $$
declare v_job public.jobs;
begin
  select * into v_job from public.jobs where id = p_id;
  if v_job.id is null then return; end if;
  if v_job.attempts >= v_job.max_attempts then
    update public.jobs set status = 'failed', last_error = left(p_error, 2000) where id = p_id;
    if v_job.type = 'process_audio' then
      update public.blurbs set status = 'failed', processing_error = left(p_error, 500) where id = v_job.blurb_id and status = 'processing';
    end if;
  else
    update public.jobs set status = 'queued', last_error = left(p_error, 2000), locked_by = null,
      run_after = now() + make_interval(secs => 30 * power(v_job.attempts, 2))
    where id = p_id;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Devices
-- ---------------------------------------------------------------------------
-- Service role (device API): create a pending pairing code.
create or replace function public.start_device_link(
  p_kind public.device_kind, p_label text, p_poll_secret_hash text, p_device_ref text default null
) returns table (link_id uuid, code text, expires_at timestamptz)
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_code text;
  v_id uuid;
  v_expires timestamptz;
  tries integer := 0;
begin
  update public.device_links set status = 'expired' where status = 'pending' and device_links.expires_at < now();
  loop
    v_code := lpad((('x' || encode(gen_random_bytes(4), 'hex'))::bit(32)::bigint % 1000000)::text, 6, '0');
    begin
      insert into public.device_links (code, poll_secret_hash, device_kind, device_label, device_ref)
      values (v_code, p_poll_secret_hash, p_kind, left(coalesce(nullif(trim(p_label), ''), 'Device'), 60), p_device_ref)
      returning id, device_links.expires_at into v_id, v_expires;
      exit;
    exception when unique_violation then
      tries := tries + 1;
      if tries > 10 then raise; end if;
    end;
  end loop;
  return query select v_id, v_code, v_expires;
end $$;

-- Signed-in user (phone app or /link page): claim a code shown/spoken by a device.
create or replace function public.claim_device_link(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_link public.device_links;
  v_code text := regexp_replace(coalesce(p_code, ''), '[^0-9]', '', 'g');
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if (select count(*) from public.device_link_attempts
      where user_id = v_uid and not succeeded and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'too many attempts, try again later' using errcode = '53400';
  end if;
  select * into v_link from public.device_links
  where code = v_code and status = 'pending' and expires_at > now()
  for update;
  if v_link.id is null then
    insert into public.device_link_attempts (user_id, succeeded) values (v_uid, false);
    return jsonb_build_object('ok', false, 'error', 'That code is wrong or has expired.');
  end if;
  update public.device_links set status = 'linked', user_id = v_uid, linked_at = now() where id = v_link.id;
  -- One active token per physical device (e.g. per Alexa account).
  if v_link.device_ref is not null then
    update public.device_tokens set revoked_at = now()
    where device_kind = v_link.device_kind and device_ref = v_link.device_ref and revoked_at is null;
  end if;
  insert into public.device_tokens (user_id, link_id, device_kind, device_label, device_ref)
  values (v_uid, v_link.id, v_link.device_kind, v_link.device_label, v_link.device_ref);
  insert into public.device_link_attempts (user_id, succeeded) values (v_uid, true);
  return jsonb_build_object('ok', true, 'device_kind', v_link.device_kind, 'device_label', v_link.device_label);
end $$;

-- Service role: device polls; when linked, bind the token hash and hand back the user.
create or replace function public.poll_device_link(p_link_id uuid, p_poll_secret_hash text, p_token_hash text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_link public.device_links;
  v_user jsonb;
begin
  select * into v_link from public.device_links where id = p_link_id and poll_secret_hash = p_poll_secret_hash for update;
  if v_link.id is null then return jsonb_build_object('status', 'expired'); end if;
  if v_link.status = 'pending' and v_link.expires_at <= now() then
    update public.device_links set status = 'expired' where id = v_link.id;
    return jsonb_build_object('status', 'expired');
  end if;
  if v_link.status <> 'linked' then
    return jsonb_build_object('status', case when v_link.status = 'pending' then 'pending' else 'expired' end);
  end if;
  update public.device_tokens set token_hash = p_token_hash where link_id = v_link.id and revoked_at is null;
  update public.device_links set status = 'consumed' where id = v_link.id;
  select jsonb_build_object('id', p.id, 'handle', p.handle, 'display_name', p.display_name, 'avatar_url', p.avatar_url)
    into v_user from public.profiles p where p.id = v_link.user_id;
  return jsonb_build_object('status', 'linked', 'user', v_user);
end $$;

-- Service role: resolve a device token (sha256 hex) or a device ref (Alexa userId) to a user.
create or replace function public.resolve_device(p_token_hash text default null, p_kind public.device_kind default null, p_device_ref text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_user uuid; v_id uuid;
begin
  if p_token_hash is not null then
    select id, user_id into v_id, v_user from public.device_tokens where token_hash = p_token_hash and revoked_at is null;
  elsif p_kind is not null and p_device_ref is not null then
    select id, user_id into v_id, v_user from public.device_tokens
    where device_kind = p_kind and device_ref = p_device_ref and revoked_at is null;
  end if;
  if v_id is not null then
    update public.device_tokens set last_used_at = now() where id = v_id;
  end if;
  return v_user;
end $$;

create or replace function public.list_my_devices()
returns table (id uuid, device_kind public.device_kind, device_label text, created_at timestamptz, last_used_at timestamptz)
language sql stable security definer set search_path = public as $$
  select id, device_kind, device_label, created_at, last_used_at from public.device_tokens
  where user_id = auth.uid() and revoked_at is null order by created_at desc
$$;

create or replace function public.revoke_device(p_id uuid) returns void
language sql security definer set search_path = public as $$
  update public.device_tokens set revoked_at = now() where id = p_id and user_id = auth.uid() and revoked_at is null
$$;
