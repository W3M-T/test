-- Parent launch: every pod gets one main category (Venting, Tips or Wins) and up to 5 tags
-- (#Newborns, #Toddlers, #Teens, #Dads, #Moms, plus the old general topics).
--
-- * The category lives in blurbs.topic (FK to public.topics), so every existing reader of
--   "topic" (feeds, cards, voice commands, tints) now works with categories.
-- * Tags live in blurbs.tags, checked against public.tags by a trigger (≤ 5, known, no repeats).
-- * profiles.topics (the interests picked at signup) now holds tags.
-- * get_anonymous_status() lets the recorder say up front whether someone can post anonymously;
--   create_blurb() uses the same rules (18+, account at least 3 days old, 3 anonymous pods a day).
--
-- This migration only adds: the 20 old topics stay valid categories until
-- 20261205000005_categories_only.sql, applied once the worker and apps use the new ones.

-- 1. Categories ------------------------------------------------------------------------------------
insert into public.topics (slug, name, hue, sort) values
  ('venting', 'Venting', 345, 1),
  ('tips', 'Tips', 175, 2),
  ('wins', 'Wins', 42, 3)
on conflict (slug) do update set name = excluded.name, hue = excluded.hue, sort = excluded.sort;

-- 2. Tags --------------------------------------------------------------------------------------------
create table if not exists public.tags (
  slug text primary key check (slug ~ '^[a-z0-9-]{2,24}$'),
  name text not null,
  sort smallint not null default 0
);
alter table public.tags enable row level security;
drop policy if exists tags_read on public.tags;
create policy tags_read on public.tags for select using (true);
grant select on public.tags to anon, authenticated, service_role;

-- Same list as TAGS in packages/core/src/topics.ts.
insert into public.tags (slug, name, sort) values
  ('newborns', 'Newborns', 1), ('toddlers', 'Toddlers', 2), ('teens', 'Teens', 3), ('dads', 'Dads', 4), ('moms', 'Moms', 5),
  ('technology', 'Technology', 11), ('business', 'Business', 12), ('money', 'Money', 13),
  ('relationships', 'Relationships', 14), ('politics', 'Politics', 15), ('culture', 'Culture', 16),
  ('storytime', 'Storytime', 17), ('comedy', 'Comedy', 18), ('sports', 'Sports', 19),
  ('music', 'Music', 20), ('health', 'Health', 21), ('science', 'Science', 22),
  ('career', 'Career', 23), ('parenting', 'Parenting', 24), ('faith', 'Faith', 25),
  ('gaming', 'Gaming', 26), ('food', 'Food', 27), ('travel', 'Travel', 28),
  ('learning', 'Learning', 29), ('news', 'News', 30)
on conflict (slug) do update set name = excluded.name, sort = excluded.sort;

alter table public.blurbs add column if not exists tags text[] not null default '{}';
alter table public.blurbs drop constraint if exists blurbs_tags_max;
alter table public.blurbs add constraint blurbs_tags_max check (cardinality(tags) <= 5);
create index if not exists blurbs_ready_tags_idx on public.blurbs using gin (tags) where status = 'ready';

-- Lower-cases, drops blanks and repeats (keeping the author's order), and rejects unknown tags.
create or replace function public.clean_blurb_tags() returns trigger
language plpgsql set search_path = public as $$
declare
  v text[];
  bad text;
begin
  select coalesce(array_agg(s.tag order by s.first), '{}') into v from (
    select lower(trim(u.t)) as tag, min(u.o) as first
    from unnest(coalesce(new.tags, '{}')) with ordinality as u(t, o)
    where nullif(trim(u.t), '') is not null
    group by 1
  ) s;
  select x into bad from unnest(v) as x where not exists (select 1 from public.tags g where g.slug = x) limit 1;
  if bad is not null then raise exception 'unknown tag %', bad using errcode = '22023'; end if;
  if cardinality(v) > 5 then raise exception 'A pod can have up to 5 tags.' using errcode = '22023'; end if;
  new.tags := v;
  return new;
end $$;
revoke execute on function public.clean_blurb_tags() from public, anon, authenticated;

drop trigger if exists blurbs_clean_tags on public.blurbs;
create trigger blurbs_clean_tags before insert or update of tags on public.blurbs
  for each row execute function public.clean_blurb_tags();

-- 3. Cards carry tags ------------------------------------------------------------------------------
alter type public.blurb_card add attribute tags text[];

create or replace function public.blurb_cards(p_ids uuid[], p_viewer uuid) returns setof public.blurb_card
language sql stable security definer set search_path = public as $$
  select
    b.id, b.kind, b.status, b.duration_ms, case when b.audio_bucket = 'audio' then b.audio_url end, b.waveform, b.title,
    b.caption, b.transcript, b.transcript_segments, b.topic, b.is_anonymous, b.is_duet, b.parent_id, b.root_id,
    coalesce(b.published_at, b.created_at),
    b.listen_count, b.like_count, b.reply_count, b.comment_count, b.share_count, b.save_count,
    case when b.is_anonymous and b.author_id is distinct from p_viewer
      then jsonb_build_object('id', null, 'handle', 'anonymous', 'display_name', 'Anonymous', 'avatar_url', null, 'is_verified', false)
      else jsonb_build_object('id', p.id, 'handle', p.handle, 'display_name', p.display_name, 'avatar_url', p.avatar_url, 'is_verified', p.is_verified)
    end,
    case
      when par.id is null then null
      when not public.can_view_blurb(par, p_viewer)
        then jsonb_build_object('id', par.id, 'title', null, 'author_handle', null, 'unavailable', true)
      else jsonb_build_object('id', par.id, 'title', par.title,
        'author_handle', case when par.is_anonymous then 'anonymous' else pp.handle::text end)
    end,
    jsonb_build_object(
      'liked', p_viewer is not null and exists (select 1 from public.likes l where l.blurb_id = b.id and l.user_id = p_viewer),
      'saved', p_viewer is not null and exists (select 1 from public.saves s where s.blurb_id = b.id and s.user_id = p_viewer),
      'following', p_viewer is not null and not b.is_anonymous
        and exists (select 1 from public.follows f where f.follower_id = p_viewer and f.followee_id = b.author_id),
      'is_author', p_viewer is not null and b.author_id = p_viewer
    ),
    b.tags
  from unnest(p_ids) with ordinality as ids(id, ord)
  join public.blurbs b on b.id = ids.id
  join public.profiles p on p.id = b.author_id
  left join public.blurbs par on par.id = b.parent_id
  left join public.profiles pp on pp.id = par.author_id
  order by ids.ord
$$;

-- 4. Feed: filter by tag; signup interests (now tags) give a boost ------------------------------
drop function if exists public.get_feed(text, text, integer, uuid[], timestamptz, uuid);
create function public.get_feed(
  p_mode text default 'for_you',
  p_topic text default null,
  p_limit integer default 10,
  p_exclude uuid[] default '{}',
  p_before timestamptz default null,
  p_viewer uuid default null,
  p_tag text default null
) returns setof public.blurb_card
language plpgsql stable security definer set search_path = public as $$
declare
  v_viewer uuid := public.effective_viewer(p_viewer);
  v_key text := v_viewer::text;
  v_limit integer := least(greatest(coalesce(p_limit, 10), 1), 50);
  v_exclude uuid[] := coalesce(p_exclude, '{}');
  v_interests text[] := (select pr.topics from public.profiles pr where pr.id = v_viewer);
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
      where b.status = 'ready' and not b.author_hidden and not b.is_anonymous and (b.parent_id is null or b.is_duet)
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
      where b.status = 'ready' and not b.author_hidden and b.visibility = 'public' and (b.parent_id is null or b.is_duet)
        and (p_topic is null or b.topic = p_topic)
        and (p_tag is null or p_tag = any (b.tags))
        and not (b.id = any (v_exclude))
        and not public.hidden_by_block(b, v_viewer)
        and coalesce(b.published_at, b.created_at) > now() - interval '7 days'
      order by b.trending_score desc, b.score desc
      limit v_limit
    ) s;
    return query select * from public.blurb_cards(v_ids, v_viewer);
    return;
  end if;

  with aff as (
    -- What the viewer finishes listening to, by category.
    select b.topic, least(1.5, count(*)::real / nullif(sum(count(*)) over (), 0) * 1.5)::real as affinity
    from public.listens l join public.blurbs b on b.id = l.blurb_id
    where v_viewer is not null and l.user_id = v_viewer and l.completed
      and l.created_at > now() - interval '30 days' and b.topic is not null
    group by b.topic
  ), cand as (
    select b.id, b.topic, b.score, b.listen_count, coalesce(b.published_at, b.created_at) as ts,
      coalesce((select max(a.affinity) from aff a where a.topic = b.topic), 0)
        -- Tags the viewer picked as interests.
        + case when b.tags && v_interests then 0.5 else 0 end as affinity,
      exists (select 1 from public.follows f where f.follower_id = v_viewer and f.followee_id = b.author_id and not b.is_anonymous) as followed
    from public.blurbs b
    where b.status = 'ready' and not b.author_hidden and b.visibility = 'public' and (b.parent_id is null or b.is_duet)
      and (p_topic is null or b.topic = p_topic)
      and (p_tag is null or p_tag = any (b.tags))
      and (v_viewer is null or b.author_id <> v_viewer)
      and not (b.id = any (v_exclude))
      and coalesce(b.published_at, b.created_at) > now() - interval '60 days'
      and not public.hidden_by_block(b, v_viewer)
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
      select id, score from cand where affinity = 0 and p_topic is null and p_tag is null
      order by score desc limit v_limit) x), '{}')
  into v_ranked, v_emerging, v_explore;

  v_ids := public.mix_feed(v_ranked, v_emerging, v_explore, v_limit);
  return query select * from public.blurb_cards(v_ids, v_viewer);
end $$;
grant execute on function public.get_feed(text, text, integer, uuid[], timestamptz, uuid, text) to anon, authenticated, service_role;

-- 5. Anonymous posting rules, in one place ---------------------------------------------------------
-- Null when the person can post anonymously; otherwise {code, reason, available_at}.
create or replace function public.anonymous_problem(p_uid uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_joined timestamptz;
  v_used integer;
  v_oldest timestamptz;
begin
  if coalesce(public.user_age(p_uid), 0) < 18 then
    return jsonb_build_object('code', 'age', 'reason', 'Anonymous posting is for people 18 and older.', 'available_at', null);
  end if;
  select created_at into v_joined from public.profiles where id = p_uid;
  if v_joined is null or v_joined > now() - interval '3 days' then
    return jsonb_build_object('code', 'new_account', 'reason', 'Anonymous posting unlocks 3 days after you join.',
      'available_at', coalesce(v_joined, now()) + interval '3 days');
  end if;
  select count(*), min(created_at) into v_used, v_oldest from public.blurbs
  where author_id = p_uid and is_anonymous and created_at > now() - interval '24 hours';
  if v_used >= 3 then
    return jsonb_build_object('code', 'daily_limit', 'reason', 'You can post 3 anonymous pods a day.',
      'available_at', v_oldest + interval '24 hours');
  end if;
  return null;
end $$;
revoke execute on function public.anonymous_problem(uuid) from public, anon, authenticated;

create or replace function public.get_anonymous_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_problem jsonb;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  v_problem := public.anonymous_problem(v_uid);
  if v_problem is not null then return v_problem || jsonb_build_object('allowed', false); end if;
  return jsonb_build_object('allowed', true, 'remaining_today', 3 - (
    select count(*) from public.blurbs where author_id = v_uid and is_anonymous and created_at > now() - interval '24 hours'));
end $$;
revoke execute on function public.get_anonymous_status() from public, anon;
grant execute on function public.get_anonymous_status() to authenticated, service_role;

-- 6. create_blurb takes tags (last, so positional callers keep working) ----------------------------
drop function if exists public.create_blurb(uuid, text, integer, text, text, boolean, uuid, boolean, public.visibility);
create function public.create_blurb(
  p_id uuid,
  p_raw_path text,
  p_duration_ms integer,
  p_caption text default null,
  p_topic text default null,
  p_is_anonymous boolean default false,
  p_parent_id uuid default null,
  p_is_duet boolean default false,
  p_visibility public.visibility default 'public',
  p_tags text[] default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_parent public.blurbs;
  v_root uuid;
  v_problem jsonb;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if p_raw_path is null or split_part(p_raw_path, '/', 1) <> v_uid::text then
    raise exception 'raw_path must be inside your own uploads folder' using errcode = '42501';
  end if;
  if p_duration_ms < 3000 or p_duration_ms > 180000 then
    raise exception 'duration must be between 3 seconds and 3 minutes' using errcode = '22023';
  end if;
  if p_topic is not null and not exists (select 1 from public.topics where slug = p_topic) then
    raise exception 'unknown category %', p_topic using errcode = '22023';
  end if;
  -- Idempotent retries: the same id from the same author is a no-op success.
  if exists (select 1 from public.blurbs where id = p_id and author_id = v_uid) then return p_id; end if;
  if p_parent_id is not null then
    select * into v_parent from public.blurbs where id = p_parent_id;
    if v_parent.id is null or not public.can_view_blurb(v_parent, v_uid) then
      raise exception 'You can’t reply to that pod.' using errcode = '42501';
    end if;
    v_root := coalesce(v_parent.root_id, v_parent.id);
  end if;
  perform public.guard_action(v_uid, 'blurb', 30, interval '1 hour', true);
  if coalesce(p_is_anonymous, false) then
    v_problem := public.anonymous_problem(v_uid);
    if v_problem is not null then
      raise exception '%', v_problem ->> 'reason'
        using errcode = case when v_problem ->> 'code' = 'daily_limit' then '53400' else '42501' end;
    end if;
  end if;

  insert into public.blurbs (id, author_id, parent_id, root_id, is_duet, status, visibility, is_anonymous,
    raw_path, duration_ms, kind, caption, topic, tags)
  values (p_id, v_uid, p_parent_id, v_root, coalesce(p_is_duet, false) and p_parent_id is not null, 'processing',
    coalesce(p_visibility, 'public'), coalesce(p_is_anonymous, false), p_raw_path, p_duration_ms,
    public.kind_for_duration(p_duration_ms), nullif(trim(p_caption), ''), p_topic, coalesce(p_tags, '{}'));
  return p_id;
end $$;
revoke execute on function public.create_blurb(uuid, text, integer, text, text, boolean, uuid, boolean, public.visibility, text[]) from public, anon;
grant execute on function public.create_blurb(uuid, text, integer, text, text, boolean, uuid, boolean, public.visibility, text[]) to authenticated, service_role;

-- 7. Signup interests are tags ---------------------------------------------------------------------
create or replace function public.complete_onboarding(
  p_handle text, p_display_name text, p_topics text[], p_birthdate date
) returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  v_uid uuid := auth.uid();
  v_existing public.user_private;
  v_age integer;
  v_topics text[];
  problem text;
  underage constant text := 'You need to be 13 or older to use Poddn.';
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  problem := public.user_status_problem(v_uid);
  if problem = underage then
    return jsonb_build_object('ok', false, 'code', 'underage', 'error', underage);
  end if;
  if problem is not null then raise exception '%', problem using errcode = '42501'; end if;

  select * into v_existing from public.user_private where user_id = v_uid;
  -- A confirmed birthdate can't be changed later (no retrying the age gate).
  if v_existing.age_confirmed_at is not null then p_birthdate := v_existing.birthdate; end if;
  if p_birthdate is null or p_birthdate > current_date or p_birthdate < (current_date - interval '120 years')::date then
    raise exception 'Enter a valid date of birth.' using errcode = '22023';
  end if;
  v_age := extract(year from age(current_date, p_birthdate))::integer;

  if v_age < 13 then
    -- Persist the block (so the gate can't be retried with another date) and return an error
    -- object instead of raising, which would roll the block back.
    insert into public.user_private (user_id, birthdate, age_confirmed_at) values (v_uid, p_birthdate, null)
      on conflict (user_id) do update set birthdate = excluded.birthdate;
    update public.profiles set suspended_until = 'infinity', suspension_reason = 'age' where id = v_uid;
    update public.blurbs set author_hidden = true where author_id = v_uid;
    return jsonb_build_object('ok', false, 'code', 'underage', 'error', underage);
  end if;

  insert into public.user_private (user_id, birthdate, age_confirmed_at) values (v_uid, p_birthdate, now())
    on conflict (user_id) do update set birthdate = excluded.birthdate,
      age_confirmed_at = coalesce(public.user_private.age_confirmed_at, now());

  -- Interests are tags (#Newborns, #Toddlers, …); unknown ones are dropped.
  select coalesce(array_agg(t order by t), '{}') into v_topics
  from (select distinct t from unnest(coalesce(p_topics, '{}')) t where exists (select 1 from public.tags where slug = t)) s;

  update public.profiles set
    handle = coalesce(nullif(lower(trim(p_handle)), ''), handle),
    display_name = left(coalesce(nullif(trim(p_display_name), ''), handle::text), 50),
    topics = v_topics,
    onboarded_at = coalesce(onboarded_at, now())
  where id = v_uid;

  return public.get_profile(v_uid::text, v_uid) || jsonb_build_object('ok', true);
end $$;

-- 8. Data export includes tags ---------------------------------------------------------------------
create or replace function public.export_my_data() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v jsonb;
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  perform public.rate_limit(v_uid, 'export', 5, interval '1 day');
  select jsonb_build_object(
    'exported_at', now(),
    'profile', (select jsonb_build_object('id', p.id, 'handle', p.handle, 'display_name', p.display_name, 'bio', p.bio,
        'avatar_url', p.avatar_url, 'topics', to_jsonb(p.topics), 'created_at', p.created_at, 'onboarded_at', p.onboarded_at,
        'follower_count', p.follower_count, 'following_count', p.following_count)
      from public.profiles p where p.id = v_uid),
    'birthdate', (select birthdate from public.user_private where user_id = v_uid),
    'settings', (select settings from public.user_settings where user_id = v_uid),
    'blurbs', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'created_at', b.created_at, 'status', b.status,
        'title', b.title, 'caption', b.caption, 'transcript', b.transcript, 'topic', b.topic, 'tags', to_jsonb(b.tags),
        'is_anonymous', b.is_anonymous,
        'duration_ms', b.duration_ms, 'audio_url', case when b.audio_bucket = 'audio' then b.audio_url end,
        'parent_id', b.parent_id, 'listen_count', b.listen_count, 'like_count', b.like_count) order by b.created_at)
      from public.blurbs b where b.author_id = v_uid), '[]'::jsonb),
    'comments', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'blurb_id', c.blurb_id, 'body', c.body,
        'created_at', c.created_at, 'hidden', c.hidden_at is not null) order by c.created_at)
      from public.comments c where c.author_id = v_uid), '[]'::jsonb),
    'likes', coalesce((select jsonb_agg(jsonb_build_object('blurb_id', blurb_id, 'created_at', created_at) order by created_at)
      from public.likes where user_id = v_uid), '[]'::jsonb),
    'saves', coalesce((select jsonb_agg(jsonb_build_object('blurb_id', blurb_id, 'created_at', created_at) order by created_at)
      from public.saves where user_id = v_uid), '[]'::jsonb),
    'following', coalesce((select jsonb_agg(jsonb_build_object('handle', p.handle, 'since', f.created_at) order by f.created_at)
      from public.follows f join public.profiles p on p.id = f.followee_id where f.follower_id = v_uid), '[]'::jsonb),
    'devices', coalesce((select jsonb_agg(jsonb_build_object('kind', device_kind, 'label', device_label,
        'created_at', created_at, 'revoked_at', revoked_at) order by created_at)
      from public.device_tokens where user_id = v_uid), '[]'::jsonb),
    'reports_filed', coalesce((select jsonb_agg(jsonb_build_object('target_type', target_type, 'reason', reason,
        'status', status, 'created_at', created_at) order by created_at)
      from public.reports where reporter_id = v_uid), '[]'::jsonb),
    'moderation_notices', coalesce((select jsonb_agg(jsonb_build_object('message', message, 'created_at', created_at) order by created_at)
      from public.notifications where user_id = v_uid and type = 'moderation'), '[]'::jsonb)
  ) into v;
  return v;
end $$;
