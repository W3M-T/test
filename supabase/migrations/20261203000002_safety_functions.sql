-- Phase 0 safety, integrity and account lifecycle — part 2: functions, triggers, grants.
-- Contract: docs/SAFETY_API.md, packages/core/src/safety.ts.

-- ===========================================================================
-- Helpers
-- ===========================================================================
create or replace function public.is_moderator(p_uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_uid is not null and exists (
    select 1 from public.profiles where id = p_uid and role in ('moderator', 'admin') and deleted_at is null and banned_at is null
  )
$$;

create or replace function public.am_i_moderator() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_moderator(auth.uid())
$$;

create or replace function public.require_moderator() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v uuid := auth.uid();
begin
  if not public.is_moderator(v) then
    raise exception 'Moderators only.' using errcode = '42501';
  end if;
  return v;
end $$;

-- Age in whole years from the confirmed birthdate, or null.
create or replace function public.user_age(p_uid uuid) returns integer
language sql stable security definer set search_path = public as $$
  select extract(year from age(current_date, birthdate))::integer
  from public.user_private where user_id = p_uid and age_confirmed_at is not null and birthdate is not null
$$;

-- Why this user can't act right now (null = fine). Messages are shown to users verbatim.
create or replace function public.user_status_problem(p_uid uuid, p_needs_onboarding boolean default false) returns text
language plpgsql stable security definer set search_path = public as $$
declare p public.profiles;
begin
  if p_uid is null then return 'Sign in to do that.'; end if;
  select * into p from public.profiles where id = p_uid;
  if p.id is null then return 'Account not found.'; end if;
  if p.deleted_at is not null then return 'This account is being deleted.'; end if;
  if p.suspension_reason = 'age' then return 'You need to be 13 or older to use Poddn.'; end if;
  if p.banned_at is not null then return 'This account was suspended for breaking the community guidelines.'; end if;
  if p.suspended_until is not null and p.suspended_until > now() then
    return 'Your account is suspended until ' || to_char(p.suspended_until at time zone 'UTC', 'Mon FMDD, YYYY') || '.';
  end if;
  if p_needs_onboarding and not exists (
    select 1 from public.user_private u where u.user_id = p_uid and u.age_confirmed_at is not null
  ) then
    return 'Finish setting up your account first.';
  end if;
  return null;
end $$;

-- Sliding-window limiter keyed by user + action. Raises 53400 when over the limit.
create or replace function public.rate_limit(p_uid uuid, p_action text, p_limit integer, p_window interval) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if p_uid is null then return; end if;
  if (select count(*) from public.rate_events
      where user_id = p_uid and action = p_action and created_at > now() - p_window) >= p_limit then
    raise exception 'You’re doing that too fast. Try again in a little while.' using errcode = '53400';
  end if;
  insert into public.rate_events (user_id, action) values (p_uid, p_action);
end $$;

-- Status check (42501 with a user-facing message) + rate limit, for every user action.
create or replace function public.guard_action(
  p_uid uuid, p_action text, p_limit integer, p_window interval, p_needs_onboarding boolean default false
) returns void
language plpgsql volatile security definer set search_path = public as $$
declare problem text := public.user_status_problem(p_uid, p_needs_onboarding);
begin
  if problem is not null then
    raise exception '%', problem using errcode = '42501';
  end if;
  perform public.rate_limit(p_uid, p_action, p_limit, p_window);
end $$;

create or replace function public.notify_moderation(p_user uuid, p_message text, p_blurb uuid default null) returns void
language sql volatile security definer set search_path = public as $$
  insert into public.notifications (user_id, actor_id, type, blurb_id, message)
  select p_user, null, 'moderation', p_blurb, p_message where p_user is not null and p_message is not null
$$;

-- The account a piece of content belongs to.
create or replace function public.content_subject(p_target_type text, p_target_id uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select case p_target_type
    when 'blurb' then (select author_id from public.blurbs where id = p_target_id)
    when 'comment' then (select author_id from public.comments where id = p_target_id)
    when 'profile' then (select id from public.profiles where id = p_target_id)
  end
$$;

-- ===========================================================================
-- Visibility (B3, B8, held, bans)
-- ===========================================================================
-- Profile blocks only hide *named* content; anonymous blocks only hide that author's
-- *anonymous* posts. Neither can be used to learn who an anonymous author is.
create or replace function public.hidden_by_block(p_blurb public.blurbs, p_viewer uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_viewer is not null and p_blurb.author_id <> p_viewer and case
    when p_blurb.is_anonymous then exists (
      select 1 from public.anon_blocks ab where ab.blocker_id = p_viewer and ab.author_id = p_blurb.author_id)
    else public.is_blocked_between(p_blurb.author_id, p_viewer)
  end
$$;

create or replace function public.can_view_blurb(p_blurb public.blurbs, p_viewer uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(p_viewer is not null and p_blurb.author_id = p_viewer, false)
    or coalesce(
      p_blurb.status = 'ready'
      and not p_blurb.author_hidden
      and not public.hidden_by_block(p_blurb, p_viewer)
      and (
        p_blurb.visibility = 'public'
        or exists (select 1 from public.follows f where f.follower_id = p_viewer and f.followee_id = p_blurb.author_id)
      ),
      false)
$$;

-- Cards: a parent the viewer can't see is reduced to a stub (B3).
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
    )
  from unnest(p_ids) with ordinality as ids(id, ord)
  join public.blurbs b on b.id = ids.id
  join public.profiles p on p.id = b.author_id
  left join public.blurbs par on par.id = b.parent_id
  left join public.profiles pp on pp.id = par.author_id
  order by ids.ord
$$;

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
        and not (b.id = any (v_exclude))
        and not public.hidden_by_block(b, v_viewer)
        and coalesce(b.published_at, b.created_at) > now() - interval '7 days'
      order by b.trending_score desc, b.score desc
      limit v_limit
    ) s;
    return query select * from public.blurb_cards(v_ids, v_viewer);
    return;
  end if;

  with aff_listen as (
    select b.topic, count(*)::real as n
    from public.listens l join public.blurbs b on b.id = l.blurb_id
    where v_viewer is not null and l.user_id = v_viewer and l.completed
      and l.created_at > now() - interval '30 days' and b.topic is not null
    group by b.topic
  ), aff as (
    select topic, least(1.5, n / nullif(sum(n) over (), 0) * 1.5)::real as affinity from aff_listen
    union all
    select t as topic, 0.5::real from public.profiles pr, unnest(pr.topics) t
    where pr.id = v_viewer and not exists (select 1 from aff_listen)
  ), cand as (
    select b.id, b.topic, b.score, b.listen_count, coalesce(b.published_at, b.created_at) as ts,
      coalesce((select max(a.affinity) from aff a where a.topic = b.topic), 0) as affinity,
      exists (select 1 from public.follows f where f.follower_id = v_viewer and f.followee_id = b.author_id and not b.is_anonymous) as followed
    from public.blurbs b
    where b.status = 'ready' and not b.author_hidden and b.visibility = 'public' and (b.parent_id is null or b.is_duet)
      and (p_topic is null or b.topic = p_topic)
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

create or replace function public.get_replies(p_id uuid, p_limit integer default 30, p_after timestamptz default null, p_viewer uuid default null)
returns setof public.blurb_card
language plpgsql stable security definer set search_path = public as $$
declare
  v_viewer uuid := public.effective_viewer(p_viewer);
  v_parent public.blurbs;
  v_ids uuid[];
begin
  select * into v_parent from public.blurbs where id = p_id;
  if v_parent.id is null or not public.can_view_blurb(v_parent, v_viewer) then return; end if;
  select coalesce(array_agg(s.id order by s.ts), '{}') into v_ids from (
    select b.id, coalesce(b.published_at, b.created_at) as ts from public.blurbs b
    where b.parent_id = p_id and b.status = 'ready' and public.can_view_blurb(b, v_viewer)
      and (p_after is null or coalesce(b.published_at, b.created_at) > p_after)
    order by ts limit least(greatest(coalesce(p_limit, 30), 1), 100)
  ) s;
  return query select * from public.blurb_cards(v_ids, v_viewer);
end $$;

create or replace function public.get_profile(p_handle text, p_viewer uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_viewer uuid := public.effective_viewer(p_viewer);
  v_key text := lower(regexp_replace(coalesce(p_handle, ''), '^@', ''));
  v_id uuid;
  v_redirected boolean := false;
  v jsonb;
begin
  select p.id into v_id from public.profiles p where p.handle = v_key::citext or p.id::text = v_key;
  if v_id is null then
    select hh.profile_id into v_id from public.handle_history hh
    where hh.old_handle = v_key::citext and hh.changed_at > now() - interval '90 days'
    order by hh.changed_at desc limit 1;
    v_redirected := v_id is not null;
  end if;
  if v_id is null or public.is_blocked_between(v_id, v_viewer) then return null; end if;
  -- Deleted, banned and under-age accounts are invisible to everyone else.
  if v_id is distinct from v_viewer and exists (
    select 1 from public.profiles p
    where p.id = v_id and (p.deleted_at is not null or p.banned_at is not null or p.suspension_reason = 'age')
  ) then return null; end if;
  select jsonb_build_object(
    'id', p.id, 'handle', p.handle, 'display_name', p.display_name, 'bio', p.bio, 'avatar_url', p.avatar_url,
    'is_verified', p.is_verified, 'follower_count', p.follower_count, 'following_count', p.following_count,
    'blurb_count', p.blurb_count, 'topics', to_jsonb(p.topics), 'created_at', p.created_at,
    'viewer_follows', v_viewer is not null and exists (select 1 from public.follows f where f.follower_id = v_viewer and f.followee_id = p.id),
    'viewer_is_self', v_viewer is not null and p.id = v_viewer,
    'redirected_from', case when v_redirected then v_key else null end,
    'handle_changed_at', (select max(changed_at) from public.handle_history hh where hh.profile_id = p.id)
  ) into v
  from public.profiles p where p.id = v_id;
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
      where sv.user_id = v_viewer and public.can_view_blurb(b, v_viewer) and b.status = 'ready'
        and (p_before is null or sv.created_at < p_before)
      order by sv.created_at desc limit v_limit
    ) s;
  else
    select coalesce(array_agg(s.id order by s.ts desc), '{}') into v_ids from (
      select b.id, coalesce(b.published_at, b.created_at) as ts from public.blurbs b
      where b.author_id = p_profile_id
        and (p_tab <> 'replies' or b.parent_id is not null)
        and (p_tab <> 'blurbs' or b.parent_id is null or b.is_duet)
        and (not b.is_anonymous or b.author_id = v_viewer)
        -- The author also sees their own blurbs that are processing, held for review or failed.
        and (b.status = 'ready' or (b.author_id = v_viewer and b.status in ('processing', 'held', 'failed')))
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
    where b.search @@ v_q and b.status = 'ready' and not b.author_hidden and b.visibility = 'public'
      and not public.hidden_by_block(b, v_viewer)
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
    and p.deleted_at is null and p.banned_at is null and p.suspension_reason is distinct from 'age'
    and not public.is_blocked_between(p.id, auth.uid())
  order by greatest(similarity(p.handle::text, p_query), similarity(p.display_name, p_query)) desc, p.follower_count desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50)
$$;

-- Comments: hidden ones are only returned to their author (with hidden = true).
drop function public.get_comments(uuid, integer, timestamptz, uuid);
create function public.get_comments(p_blurb_id uuid, p_limit integer default 50, p_before timestamptz default null, p_viewer uuid default null)
returns table (id uuid, blurb_id uuid, body text, source text, created_at timestamptz, author jsonb, hidden boolean)
language plpgsql stable security definer set search_path = public as $$
declare
  v_viewer uuid := public.effective_viewer(p_viewer);
  v_blurb public.blurbs;
begin
  select * into v_blurb from public.blurbs b where b.id = p_blurb_id;
  if v_blurb.id is null or not public.can_view_blurb(v_blurb, v_viewer) then return; end if;
  return query
    select c.id, c.blurb_id, c.body, c.source, c.created_at,
      jsonb_build_object('id', p.id, 'handle', p.handle, 'display_name', p.display_name, 'avatar_url', p.avatar_url, 'is_verified', p.is_verified),
      c.hidden_at is not null
    from public.comments c join public.profiles p on p.id = c.author_id
    where c.blurb_id = p_blurb_id and (p_before is null or c.created_at < p_before)
      and (c.hidden_at is null or (v_viewer is not null and c.author_id = v_viewer))
      and p.deleted_at is null and (p.banned_at is null or p.id = v_viewer)
      and not public.is_blocked_between(c.author_id, v_viewer)
    order by c.created_at desc
    limit least(greatest(coalesce(p_limit, 50), 1), 100);
end $$;

drop function public.get_notifications(integer, timestamptz);
create function public.get_notifications(p_limit integer default 50, p_before timestamptz default null)
returns table (id uuid, type public.notification_type, message text, created_at timestamptz, read_at timestamptz, actor jsonb, blurb jsonb)
language sql stable security definer set search_path = public as $$
  select n.id, n.type, n.message, n.created_at, n.read_at,
    case when a.id is null then null else jsonb_build_object('id', a.id, 'handle', a.handle, 'display_name', a.display_name, 'avatar_url', a.avatar_url, 'is_verified', a.is_verified) end,
    case when b.id is null then null else jsonb_build_object('id', b.id, 'title', b.title) end
  from public.notifications n
  left join public.profiles a on a.id = n.actor_id
  left join public.blurbs b on b.id = n.blurb_id
  where n.user_id = auth.uid() and (p_before is null or n.created_at < p_before)
  order by n.created_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 100)
$$;

-- ===========================================================================
-- Listening signals (B6)
-- ===========================================================================
-- Ranked counters only move for signed-in listeners (or the service role acting for a linked
-- device user). Everyone else bumps anon_play_count, which the algorithm never reads.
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
  v_key text;
  v_duration integer;
  v_listened integer := greatest(0, coalesce(p_listened_ms, 0));
  v_completed boolean;
  v_prev boolean;
  v_prev_completed boolean;
  v_recent bigint;
begin
  select duration_ms into v_duration from public.blurbs where id = p_blurb_id and status = 'ready';
  if v_duration is null then return; end if;

  if v_user is null or public.user_status_problem(v_user) is not null then
    update public.blurbs set anon_play_count = anon_play_count + 1 where id = p_blurb_id;
    return;
  end if;

  v_key := v_user::text;
  v_listened := least(v_listened, v_duration);
  -- Plausibility: one person can't report more than ~2.2× wall-clock listening in 10 minutes
  -- (2× is the fastest playback speed).
  select coalesce(sum(listened_ms), 0) into v_recent from public.listens
  where listener_key = v_key and created_at > now() - interval '10 minutes';
  if v_recent + v_listened > 1320000 then return; end if;

  v_completed := coalesce(p_completed, false)
    or (v_duration > 90000 and v_listened >= 90000)
    or (v_duration <= 90000 and v_listened >= v_duration * 0.9);
  if exists (
    select 1 from public.listens where listener_key = v_key and blurb_id = p_blurb_id and created_at > now() - interval '5 seconds'
  ) then return; end if;

  select bool_or(true), bool_or(completed) into v_prev, v_prev_completed
  from public.listens where listener_key = v_key and blurb_id = p_blurb_id;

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
declare v_user uuid := public.effective_viewer(p_user_id);
begin
  if v_user is null or public.user_status_problem(v_user) is not null then return; end if;
  if not exists (select 1 from public.blurbs where id = p_blurb_id and status = 'ready') then return; end if;
  -- One counted share per person per blurb per hour.
  if exists (select 1 from public.shares where user_id = v_user and blurb_id = p_blurb_id and created_at > now() - interval '1 hour') then
    return;
  end if;
  insert into public.shares (blurb_id, user_id, channel) values (p_blurb_id, v_user, left(coalesce(p_channel, 'link'), 30));
end $$;

-- ===========================================================================
-- Ranking refresh: leader-only (B11)
-- ===========================================================================
create or replace function public.refresh_blurb_scores() returns integer
language plpgsql security definer set search_path = public as $$
declare v_count integer;
begin
  -- Only one replica refreshes at a time; the others get -1 and skip.
  if not pg_try_advisory_xact_lock(hashtext('poddn.refresh_blurb_scores')) then return -1; end if;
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
  -- Housekeeping piggybacks on the leader.
  delete from public.rate_events where created_at < now() - interval '2 days';
  return v_count;
end $$;

-- ===========================================================================
-- Usernames (B4, B5, B9)
-- ===========================================================================
-- Before onboarding: at most 5 changes, and they leave no history (so no 30-day hold and no
-- redirect a squatter could exploit). After onboarding: one change a week, with history.
create or replace function public.enforce_handle() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  problem text;
begin
  new.handle := lower(new.handle::text);
  if tg_op = 'UPDATE' and new.handle = old.handle then return new; end if;
  if tg_op = 'UPDATE' and coalesce(auth.role(), '') <> 'service_role' then
    problem := public.handle_problem(new.handle, new.id);
    if problem is not null then
      raise exception '%', problem using errcode = '23514';
    end if;
    if old.onboarded_at is null then
      if old.pre_onboarding_handle_changes >= 5 then
        raise exception 'Too many username changes. Finish setting up your account first.' using errcode = '23514';
      end if;
      new.pre_onboarding_handle_changes := old.pre_onboarding_handle_changes + 1;
      return new;
    end if;
    if exists (
      select 1 from public.handle_history hh
      where hh.profile_id = new.id and hh.changed_at > greatest(now() - interval '7 days', old.onboarded_at)
    ) then
      raise exception 'You can change your username once a week.' using errcode = '23514';
    end if;
  end if;
  if tg_op = 'UPDATE' and old.onboarded_at is not null then
    insert into public.handle_history (profile_id, old_handle) values (old.id, old.handle);
  end if;
  return new;
end $$;

create or replace function public.check_handle(p_handle text) returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  h text := lower(trim(coalesce(p_handle, '')));
  problem text;
  base text;
  suggestions text[] := '{}';
  candidate text;
begin
  if auth.uid() is null and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Sign in to check usernames.' using errcode = '28000';
  end if;
  perform public.rate_limit(auth.uid(), 'check_handle', 60, interval '10 minutes');
  problem := public.handle_problem(h, auth.uid());
  if problem is null then
    return jsonb_build_object('handle', h, 'available', true, 'reason', null, 'suggestions', '[]'::jsonb);
  end if;
  base := left(regexp_replace(regexp_replace(h, '[^a-z0-9_.]', '', 'g'), '^[._]+|[._]+$', '', 'g'), 18);
  if base !~ '[a-z]' then base := 'voice' || base; end if;
  if char_length(base) < 3 then base := base || 'pod'; end if;
  foreach candidate in array array[
    base || '.voice', base || '_talks', 'its' || base, base || '.fm',
    base || (floor(random() * 90) + 10)::int::text, base || (floor(random() * 900) + 100)::int::text
  ] loop
    exit when cardinality(suggestions) >= 3;
    if char_length(candidate) <= 24 and public.handle_problem(candidate, auth.uid()) is null then
      suggestions := suggestions || candidate;
    end if;
  end loop;
  return jsonb_build_object('handle', h, 'available', false, 'reason', problem, 'suggestions', to_jsonb(suggestions));
end $$;

-- Profile photos must be files we host in avatars/<own uid>/ (B7). Set
-- `alter database postgres set app.settings.storage_host = '<ref>.supabase.co'` in production to
-- also pin the host.
create or replace function public.guard_avatar_url() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_host text := nullif(current_setting('app.settings.storage_host', true), '');
begin
  if new.avatar_url is null or coalesce(auth.role(), '') = 'service_role' then return new; end if;
  if tg_op = 'UPDATE' and new.avatar_url is not distinct from old.avatar_url then return new; end if;
  if new.avatar_url !~ ('^https?://[A-Za-z0-9.-]+(:[0-9]+)?/storage/v1/object/public/avatars/' || new.id::text || '/[A-Za-z0-9._-]{1,128}$')
     or (v_host is not null and split_part(regexp_replace(new.avatar_url, '^https?://', ''), '/', 1) <> v_host) then
    raise exception 'Profile photos must be uploaded through Poddn.' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger profiles_guard_avatar before insert or update of avatar_url on public.profiles
  for each row execute function public.guard_avatar_url();

-- onboarded_at is now set only by complete_onboarding() (B4).
revoke update (onboarded_at) on public.profiles from authenticated;

-- ===========================================================================
-- Onboarding + age gate
-- ===========================================================================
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

  select coalesce(array_agg(t order by t), '{}') into v_topics
  from (select distinct t from unnest(coalesce(p_topics, '{}')) t where exists (select 1 from public.topics where slug = t)) s;

  update public.profiles set
    handle = coalesce(nullif(lower(trim(p_handle)), ''), handle),
    display_name = left(coalesce(nullif(trim(p_display_name), ''), handle::text), 50),
    topics = v_topics,
    onboarded_at = coalesce(onboarded_at, now())
  where id = v_uid;

  return public.get_profile(v_uid::text, v_uid) || jsonb_build_object('ok', true);
end $$;

-- ===========================================================================
-- Posting rules
-- ===========================================================================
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

-- Caption/title can only be edited before publication (they are screened with the audio);
-- the topic can change any time.
create or replace function public.update_blurb(p_id uuid, p_caption text default null, p_title text default null, p_topic text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_status public.blurb_status;
begin
  select status into v_status from public.blurbs where id = p_id and author_id = auth.uid();
  if v_status is null then raise exception 'not found' using errcode = 'P0002'; end if;
  if p_topic is not null and not exists (select 1 from public.topics where slug = p_topic) then
    raise exception 'unknown topic %', p_topic using errcode = '22023';
  end if;
  if (nullif(trim(p_caption), '') is not null or nullif(trim(p_title), '') is not null) and v_status not in ('processing') then
    raise exception 'Captions and titles can’t be edited after a blurb is published.' using errcode = '42501';
  end if;
  update public.blurbs set
    caption = coalesce(nullif(trim(p_caption), ''), caption),
    title = coalesce(nullif(trim(p_title), ''), title),
    topic = coalesce(p_topic, topic)
  where id = p_id and author_id = auth.uid();
end $$;

-- ===========================================================================
-- Action guards (suspension/ban/rate limits on every write path, incl. service role)
-- ===========================================================================
create or replace function public.guard_like() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.guard_action(new.user_id, 'like', 300, interval '1 hour');
  return new;
end $$;
create trigger likes_guard before insert on public.likes for each row execute function public.guard_like();

create or replace function public.guard_save() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.guard_action(new.user_id, 'save', 500, interval '1 hour');
  return new;
end $$;
create trigger saves_guard before insert on public.saves for each row execute function public.guard_save();

create or replace function public.guard_follow() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.guard_action(new.follower_id, 'follow', 120, interval '1 hour');
  return new;
end $$;
create trigger follows_guard before insert on public.follows for each row execute function public.guard_follow();

create or replace function public.guard_comment() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.guard_action(new.author_id, 'comment', 20, interval '10 minutes', true);
  return new;
end $$;
create trigger comments_guard before insert on public.comments for each row execute function public.guard_comment();

-- Every new comment and every profile text change is screened by the worker.
create or replace function public.enqueue_comment_moderation() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.jobs (type, payload) values ('moderate_comment', jsonb_build_object('comment_id', new.id));
  return new;
end $$;
create trigger comments_moderate after insert on public.comments for each row execute function public.enqueue_comment_moderation();

create or replace function public.enqueue_profile_moderation() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') <> 'service_role'
     and (new.display_name is distinct from old.display_name or new.bio is distinct from old.bio) then
    insert into public.jobs (type, payload) values ('moderate_profile', jsonb_build_object('profile_id', new.id));
  end if;
  return new;
end $$;
create trigger profiles_moderate after update of display_name, bio on public.profiles
  for each row execute function public.enqueue_profile_moderation();

-- ===========================================================================
-- Reporting + blocking
-- ===========================================================================
create or replace function public.report_content(p_target_type text, p_target_id uuid, p_reason text, p_details text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_blurb uuid;
  v_comment uuid;
  v_profile uuid;
begin
  if v_uid is null then raise exception 'Sign in to report.' using errcode = '28000'; end if;
  if p_reason is null or p_reason not in ('spam', 'harassment', 'hate', 'violence', 'sexual', 'child_safety', 'self_harm',
      'impersonation', 'misinformation', 'copyright', 'illegal', 'other') then
    raise exception 'Choose a reason for the report.' using errcode = '22023';
  end if;
  case p_target_type
    when 'blurb' then select id into v_blurb from public.blurbs where id = p_target_id;
    when 'comment' then select id into v_comment from public.comments where id = p_target_id;
    when 'profile' then select id into v_profile from public.profiles where id = p_target_id;
    else raise exception 'Unknown report target.' using errcode = '22023';
  end case;
  if coalesce(v_blurb, v_comment, v_profile) is null then
    raise exception 'That content no longer exists.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.reports where reporter_id = v_uid and target_type = p_target_type
             and target_id = p_target_id and status = 'open') then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;
  perform public.guard_action(v_uid, 'report', 30, interval '1 day');
  begin
    insert into public.reports (reporter_id, blurb_id, comment_id, profile_id, target_type, target_id, reason, details)
    values (v_uid, v_blurb, v_comment, v_profile, p_target_type, p_target_id, p_reason, left(nullif(trim(p_details), ''), 500));
  exception when unique_violation then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end;
  return jsonb_build_object('ok', true, 'duplicate', false);
end $$;

create or replace function public.block_user(p_profile_id uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if p_profile_id = v_uid then raise exception 'You can’t block yourself.' using errcode = '22023'; end if;
  if not exists (select 1 from public.profiles where id = p_profile_id) then
    raise exception 'That account no longer exists.' using errcode = 'P0002';
  end if;
  insert into public.blocks (blocker_id, blocked_id) values (v_uid, p_profile_id) on conflict do nothing;
end $$;

create or replace function public.block_anonymous_author(p_blurb_id uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_author uuid;
  v_anon boolean;
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  select author_id, is_anonymous into v_author, v_anon from public.blurbs where id = p_blurb_id;
  if v_author is null then raise exception 'That blurb no longer exists.' using errcode = 'P0002'; end if;
  if v_author = v_uid then raise exception 'You can’t block yourself.' using errcode = '22023'; end if;
  if not v_anon then
    perform public.block_user(v_author);
    return;
  end if;
  insert into public.anon_blocks (blocker_id, author_id, source_blurb_id) values (v_uid, v_author, p_blurb_id)
    on conflict (blocker_id, author_id) do nothing;
end $$;

create or replace function public.get_blocked() returns setof jsonb
language sql stable security definer set search_path = public as $$
  select j from (
    select jsonb_build_object('id', p.id, 'kind', 'profile', 'created_at', b.created_at,
      'profile', jsonb_build_object('id', p.id, 'handle', p.handle, 'display_name', p.display_name,
        'avatar_url', p.avatar_url, 'is_verified', p.is_verified)) as j, b.created_at
    from public.blocks b join public.profiles p on p.id = b.blocked_id
    where b.blocker_id = auth.uid()
    union all
    select jsonb_build_object('id', ab.id, 'kind', 'anonymous', 'created_at', ab.created_at, 'profile', null), ab.created_at
    from public.anon_blocks ab where ab.blocker_id = auth.uid()
  ) s order by created_at desc
$$;

create or replace function public.unblock(p_kind text, p_id uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if p_kind = 'profile' then
    delete from public.blocks where blocker_id = auth.uid() and blocked_id = p_id;
  elsif p_kind = 'anonymous' then
    delete from public.anon_blocks where blocker_id = auth.uid() and id = p_id;
  else
    raise exception 'Unknown block kind.' using errcode = '22023';
  end if;
end $$;

-- ===========================================================================
-- Moderation
-- ===========================================================================
create or replace function public.mod_subject_json(p_uid uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'handle', p.handle, 'display_name', p.display_name, 'strikes', p.strikes,
    'suspended_until', p.suspended_until, 'banned', p.banned_at is not null, 'role', p.role,
    'created_at', p.created_at, 'follower_count', p.follower_count)
  from public.profiles p where p.id = p_uid
$$;

create or replace function public.mod_target_json(p_target_type text, p_target_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case p_target_type
    when 'blurb' then (select jsonb_build_object('id', b.id, 'title', b.title, 'caption', b.caption,
        'transcript', b.transcript, 'status', b.status, 'is_anonymous', b.is_anonymous, 'topic', b.topic,
        'audio_bucket', b.audio_bucket, 'audio_path', b.audio_path, 'has_audio', b.audio_path is not null,
        'duration_ms', b.duration_ms, 'created_at', b.created_at, 'moderation', b.moderation,
        'removed_reason', b.removed_reason, 'held_reason', b.held_reason, 'parent_id', b.parent_id)
      from public.blurbs b where b.id = p_target_id)
    when 'comment' then (select jsonb_build_object('id', c.id, 'body', c.body, 'blurb_id', c.blurb_id,
        'hidden_at', c.hidden_at, 'hidden_reason', c.hidden_reason, 'created_at', c.created_at)
      from public.comments c where c.id = p_target_id)
    when 'profile' then (select jsonb_build_object('id', p.id, 'handle', p.handle, 'display_name', p.display_name,
        'bio', p.bio, 'avatar_url', p.avatar_url)
      from public.profiles p where p.id = p_target_id)
  end
$$;

-- Open reports grouped by target: urgent reasons first, then oldest.
create or replace function public.mod_queue(p_limit integer default 50) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  perform public.require_moderator();
  select coalesce(jsonb_agg(jsonb_build_object(
      'target_type', g.target_type, 'target_id', g.target_id, 'report_ids', to_jsonb(g.report_ids),
      'report_count', g.report_count, 'reasons', to_jsonb(g.reasons), 'urgent', g.urgent,
      'first_reported_at', g.first_reported_at, 'details', to_jsonb(g.details),
      'author', public.mod_subject_json(public.content_subject(g.target_type, g.target_id)),
      'target', public.mod_target_json(g.target_type, g.target_id)
    ) order by g.urgent desc, g.first_reported_at), '[]'::jsonb)
  into v
  from (
    select r.target_type, r.target_id, array_agg(r.id order by r.created_at) as report_ids, count(*) as report_count,
      array_agg(distinct r.reason) as reasons,
      bool_or(r.reason in ('child_safety', 'self_harm', 'violence')) as urgent,
      min(r.created_at) as first_reported_at,
      array_remove(array_agg(r.details order by r.created_at), null) as details
    from public.reports r where r.status = 'open'
    group by r.target_type, r.target_id
    order by bool_or(r.reason in ('child_safety', 'self_harm', 'violence')) desc, min(r.created_at)
    limit least(greatest(coalesce(p_limit, 50), 1), 200)
  ) g;
  return v;
end $$;

-- Blurbs held for human review (moderation unsure, unavailable or over budget).
create or replace function public.mod_held(p_limit integer default 50) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  perform public.require_moderator();
  select coalesce(jsonb_agg(jsonb_build_object(
      'target_type', 'blurb', 'target_id', b.id, 'held_reason', b.held_reason, 'created_at', b.created_at,
      'author', public.mod_subject_json(b.author_id),
      'target', public.mod_target_json('blurb', b.id)
    ) order by b.created_at), '[]'::jsonb)
  into v
  from (select id, author_id, held_reason, created_at from public.blurbs where status = 'held'
        order by created_at limit least(greatest(coalesce(p_limit, 50), 1), 200)) b;
  return v;
end $$;

create or replace function public.mod_act(
  p_action text, p_target_type text, p_target_id uuid, p_reason text default null, p_days integer default null
) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_mod uuid := public.require_moderator();
  v_subject uuid := public.content_subject(p_target_type, p_target_id);
  v_blurb public.blurbs;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_why text;
  v_days integer := greatest(1, least(coalesce(p_days, 7), 365));
  appeal constant text := ' If you think this is a mistake, email safety@poddn.app.';
begin
  if p_target_type not in ('blurb', 'comment', 'profile') then
    raise exception 'Unknown target type.' using errcode = '22023';
  end if;
  if v_subject is null then raise exception 'Not found.' using errcode = 'P0002'; end if;
  v_why := coalesce(': ' || v_reason, '');
  if p_target_type = 'blurb' then select * into v_blurb from public.blurbs where id = p_target_id; end if;

  case p_action
    when 'dismiss' then
      null;

    when 'remove' then
      if p_target_type = 'blurb' then
        if v_blurb.status <> 'removed' then
          update public.blurbs set status = 'removed', removed_reason = 'moderator' || v_why where id = p_target_id;
          if v_blurb.audio_bucket = 'audio' and v_blurb.audio_path is not null then
            insert into public.jobs (type, blurb_id) values ('quarantine_audio', p_target_id);
          end if;
          update public.profiles set strikes = strikes + 1 where id = v_subject;
          perform public.notify_moderation(v_subject,
            'Your blurb' || coalesce(' “' || v_blurb.title || '”', '') || ' was removed for breaking the community guidelines' || v_why || '.' || appeal, p_target_id);
        end if;
      elsif p_target_type = 'comment' then
        update public.comments set hidden_at = now(), hidden_reason = 'moderator' || v_why where id = p_target_id and hidden_at is null;
        if found then
          update public.profiles set strikes = strikes + 1 where id = v_subject;
          perform public.notify_moderation(v_subject, 'Your comment was removed for breaking the community guidelines' || v_why || '.' || appeal);
        end if;
      else
        p_action := 'clear_profile';
      end if;

    when 'restore' then
      if p_target_type = 'blurb' then
        if v_blurb.status = 'removed' and v_blurb.removed_reason is distinct from 'author' and v_blurb.audio_path is not null then
          update public.blurbs set status = 'held', held_reason = 'restoring', removed_reason = null where id = p_target_id;
          insert into public.jobs (type, blurb_id) values ('publish_audio', p_target_id);
          perform public.notify_moderation(v_subject, 'Your blurb was reviewed again and restored.', p_target_id);
        else
          raise exception 'This blurb can’t be restored.' using errcode = '22023';
        end if;
      elsif p_target_type = 'comment' then
        update public.comments set hidden_at = null, hidden_reason = null where id = p_target_id;
        perform public.notify_moderation(v_subject, 'Your comment was reviewed again and restored.');
      else
        raise exception 'Profiles can’t be restored; edit them instead.' using errcode = '22023';
      end if;

    when 'approve' then
      if p_target_type <> 'blurb' or v_blurb.status <> 'held' then
        raise exception 'Only blurbs held for review can be approved.' using errcode = '22023';
      end if;
      update public.blurbs set held_reason = 'approved' where id = p_target_id;
      insert into public.jobs (type, blurb_id) values ('publish_audio', p_target_id);
      perform public.notify_moderation(v_subject, 'Your blurb was reviewed and is now live.', p_target_id);

    when 'warn' then
      update public.profiles set strikes = strikes + 1 where id = v_subject;
      perform public.notify_moderation(v_subject, 'Warning from the Poddn moderators' || v_why || '. Please review the community guidelines.');

    when 'suspend' then
      update public.profiles set suspended_until = now() + make_interval(days => v_days),
        suspension_reason = coalesce(v_reason, 'guidelines'), strikes = strikes + 1 where id = v_subject;
      perform public.notify_moderation(v_subject,
        'Your account is suspended for ' || v_days || ' day' || case when v_days = 1 then '' else 's' end || v_why || '.' || appeal);

    when 'ban' then
      update public.profiles set banned_at = now(), suspended_until = 'infinity',
        suspension_reason = coalesce(v_reason, 'guidelines') where id = v_subject;
      update public.blurbs set author_hidden = true where author_id = v_subject;
      delete from public.follows where follower_id = v_subject or followee_id = v_subject;
      update public.device_tokens set revoked_at = now() where user_id = v_subject and revoked_at is null;
      perform public.notify_moderation(v_subject, 'Your account was permanently suspended for breaking the community guidelines' || v_why || '.' || appeal);

    when 'unsuspend' then
      update public.profiles set suspended_until = null, banned_at = null, suspension_reason = null
        where id = v_subject and suspension_reason is distinct from 'age';
      update public.blurbs set author_hidden = false
        where author_id = v_subject and not exists (select 1 from public.profiles where id = v_subject and deleted_at is not null);
      perform public.notify_moderation(v_subject, 'Your account was reinstated.');

    when 'clear_profile' then
      null;

    else
      raise exception 'Unknown moderation action.' using errcode = '22023';
  end case;

  if p_action = 'clear_profile' then
    update public.profiles set bio = null, display_name = handle::text, avatar_url = null, strikes = strikes + 1 where id = v_subject;
    perform public.notify_moderation(v_subject, 'Parts of your profile were removed for breaking the community guidelines' || v_why || '.' || appeal);
  end if;

  update public.reports set
    status = case when p_action = 'dismiss' then 'dismissed' else 'actioned' end,
    resolved_at = now(), resolved_by = v_mod, action = p_action
  where status = 'open' and target_type = p_target_type and target_id = p_target_id;

  insert into public.mod_actions (moderator_id, action, target_type, target_id, subject_id, reason, details)
  values (v_mod, p_action, p_target_type, p_target_id, v_subject, v_reason,
    case when p_action = 'suspend' then jsonb_build_object('days', v_days) end);
  return jsonb_build_object('ok', true, 'action', p_action);
end $$;

create or replace function public.mod_user(p_profile_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  perform public.require_moderator();
  select jsonb_build_object(
    'profile', public.mod_subject_json(p.id) || jsonb_build_object('bio', p.bio, 'avatar_url', p.avatar_url,
      'deleted', p.deleted_at is not null, 'suspension_reason', p.suspension_reason, 'age', public.user_age(p.id)),
    'blurbs', coalesce((select jsonb_agg(public.mod_target_json('blurb', b.id) order by b.created_at desc)
      from (select id, created_at from public.blurbs where author_id = p.id order by created_at desc limit 20) b), '[]'::jsonb),
    'comments', coalesce((select jsonb_agg(public.mod_target_json('comment', c.id) order by c.created_at desc)
      from (select id, created_at from public.comments where author_id = p.id order by created_at desc limit 20) c), '[]'::jsonb),
    'reports_against', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'target_type', r.target_type,
        'target_id', r.target_id, 'reason', r.reason, 'status', r.status, 'created_at', r.created_at) order by r.created_at desc)
      from (select * from public.reports r
            where public.content_subject(r.target_type, r.target_id) = p.id
            order by created_at desc limit 50) r), '[]'::jsonb),
    'actions', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'action', a.action, 'target_type', a.target_type,
        'target_id', a.target_id, 'reason', a.reason, 'moderator_id', a.moderator_id, 'created_at', a.created_at) order by a.created_at desc)
      from (select * from public.mod_actions where subject_id = p.id order by created_at desc limit 50) a), '[]'::jsonb)
  ) into v
  from public.profiles p where p.id = p_profile_id;
  if v is null then raise exception 'Not found.' using errcode = 'P0002'; end if;
  return v;
end $$;

create or replace function public.mod_log(p_limit integer default 100) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  perform public.require_moderator();
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', a.id,
      'moderator', case when m.id is null then null else jsonb_build_object('id', m.id, 'handle', m.handle) end,
      'action', a.action, 'target_type', a.target_type, 'target_id', a.target_id,
      'subject', case when s.id is null then null else jsonb_build_object('id', s.id, 'handle', s.handle) end,
      'reason', a.reason, 'created_at', a.created_at
    ) order by a.created_at desc), '[]'::jsonb)
  into v
  from (select * from public.mod_actions order by created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 500)) a
  left join public.profiles m on m.id = a.moderator_id
  left join public.profiles s on s.id = a.subject_id;
  return v;
end $$;

-- Worker (service role): record an automated decision and tell the author.
create or replace function public.log_moderation_event(
  p_target_type text, p_target_id uuid, p_action text, p_reason text default null,
  p_details jsonb default null, p_message text default null
) returns void
language plpgsql volatile security definer set search_path = public as $$
declare v_subject uuid := public.content_subject(p_target_type, p_target_id);
begin
  insert into public.mod_actions (moderator_id, action, target_type, target_id, subject_id, reason, details)
  values (null, p_action, p_target_type, p_target_id, v_subject, p_reason, p_details);
  perform public.notify_moderation(v_subject, p_message, case when p_target_type = 'blurb' then p_target_id end);
end $$;

-- ===========================================================================
-- Account lifecycle
-- ===========================================================================
create or replace function public.delete_my_account() returns void
language plpgsql volatile security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  update public.profiles set deleted_at = coalesce(deleted_at, now()) where id = v_uid;
  update public.blurbs set author_hidden = true where author_id = v_uid;
  update public.comments set hidden_at = coalesce(hidden_at, now()), hidden_reason = coalesce(hidden_reason, 'account_deleted')
    where author_id = v_uid;
  delete from public.push_tokens where user_id = v_uid;
  update public.device_tokens set revoked_at = now() where user_id = v_uid and revoked_at is null;
  delete from public.follows where follower_id = v_uid or followee_id = v_uid;
  if not exists (select 1 from public.jobs where type = 'delete_account' and payload ->> 'user_id' = v_uid::text
                 and status in ('queued', 'running')) then
    insert into public.jobs (type, payload) values ('delete_account', jsonb_build_object('user_id', v_uid));
  end if;
end $$;

-- Worker: every storage object that belongs to the account.
create or replace function public.account_storage_paths(p_user_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'audio', coalesce((select jsonb_agg(distinct audio_path) from public.blurbs
      where author_id = p_user_id and audio_path is not null), '[]'::jsonb),
    'uploads', coalesce((select jsonb_agg(name) from storage.objects
      where bucket_id = 'uploads' and name like p_user_id::text || '/%'), '[]'::jsonb),
    'avatars', coalesce((select jsonb_agg(name) from storage.objects
      where bucket_id = 'avatars' and name like p_user_id::text || '/%'), '[]'::jsonb)
  )
$$;

-- Worker: after storage is purged, delete the auth user (cascades every row).
create or replace function public.finish_account_deletion(p_user_id uuid) returns boolean
language plpgsql volatile security definer set search_path = public as $$
begin
  if not exists (select 1 from public.profiles where id = p_user_id and deleted_at is not null)
     and exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'Account % was not marked for deletion.', p_user_id using errcode = '22023';
  end if;
  delete from auth.users where id = p_user_id;
  if not found then
    delete from public.profiles where id = p_user_id;
  end if;
  return true;
end $$;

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
        'title', b.title, 'caption', b.caption, 'transcript', b.transcript, 'topic', b.topic, 'is_anonymous', b.is_anonymous,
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

-- ===========================================================================
-- Settings + push tokens (B1)
-- ===========================================================================
create or replace function public.get_my_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
      'narrator', false, 'earcons', true, 'autoplay', true, 'playback_rate', 1,
      'hands_free_voice', true, 'prefer_bluetooth_mic', true)
    || coalesce(s.settings - 'push', '{}'::jsonb)
    || jsonb_build_object('push',
      jsonb_build_object('replies', true, 'comments', true, 'follows', true, 'likes', false, 'moderation', true)
      || coalesce(s.settings -> 'push', '{}'::jsonb))
  from (select auth.uid() as uid) me
  left join public.user_settings s on s.user_id = me.uid
  where me.uid is not null
$$;

create or replace function public.update_my_settings(p_patch jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_clean jsonb;
  v_push jsonb;
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into v_clean
  from jsonb_each(coalesce(p_patch, '{}'::jsonb))
  where (key in ('narrator', 'earcons', 'autoplay', 'hands_free_voice', 'prefer_bluetooth_mic') and jsonb_typeof(value) = 'boolean')
     or (key = 'playback_rate' and jsonb_typeof(value) = 'number' and (value #>> '{}')::numeric between 0.5 and 3);
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into v_push
  from jsonb_each(case when jsonb_typeof(p_patch -> 'push') = 'object' then p_patch -> 'push' else '{}'::jsonb end)
  where key in ('replies', 'comments', 'follows', 'likes', 'moderation') and jsonb_typeof(value) = 'boolean';
  insert into public.user_settings (user_id) values (v_uid) on conflict (user_id) do nothing;
  update public.user_settings set
    settings = (coalesce(settings, '{}'::jsonb) || v_clean)
      || jsonb_build_object('push', coalesce(settings -> 'push', '{}'::jsonb) || v_push),
    updated_at = now()
  where user_id = v_uid;
  return public.get_my_settings();
end $$;

create or replace function public.register_push_token(p_token text, p_platform text default 'unknown') returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if coalesce(trim(p_token), '') = '' or char_length(p_token) > 256 then
    raise exception 'Invalid push token.' using errcode = '22023';
  end if;
  -- The device now belongs to whoever is signed in on it.
  insert into public.push_tokens (user_id, token, platform, updated_at)
  values (auth.uid(), p_token, left(coalesce(p_platform, 'unknown'), 20), now())
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, updated_at = now();
end $$;

create or replace function public.unregister_push_token(p_token text) returns void
language sql volatile security definer set search_path = public as $$
  delete from public.push_tokens where token = p_token and user_id = auth.uid()
$$;

-- Worker: claim a batch of notifications to push (SKIP LOCKED, so replicas never double-send).
-- Every claimed notification is marked pushed; only ones the user wants and has a device for
-- are returned.
create or replace function public.claim_push_batch(p_limit integer default 100) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v jsonb;
begin
  with claimed as (
    update public.notifications n set pushed_at = now()
    where n.id in (
      select id from public.notifications
      where pushed_at is null and created_at > now() - interval '24 hours'
      order by created_at
      limit least(greatest(coalesce(p_limit, 100), 1), 500)
      for update skip locked
    )
    returning n.id, n.user_id, n.actor_id, n.type, n.message, n.blurb_id, n.created_at
  ), enriched as (
    select c.*, case c.type::text
        when 'reply' then 'replies' when 'duet' then 'replies' when 'mention' then 'replies'
        when 'comment' then 'comments' when 'follow' then 'follows' when 'like' then 'likes'
        else 'moderation' end as category
    from claimed c
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'notification_id', e.id, 'user_id', e.user_id, 'type', e.type, 'message', e.message,
      'actor_name', case when a.id is null then null else coalesce(nullif(a.display_name, ''), '@' || a.handle) end,
      'blurb_id', e.blurb_id, 'blurb_title', b.title,
      'tokens', (select jsonb_agg(t.token order by t.updated_at desc) from public.push_tokens t where t.user_id = e.user_id)
    ) order by e.created_at), '[]'::jsonb)
  into v
  from enriched e
  left join public.profiles a on a.id = e.actor_id
  left join public.blurbs b on b.id = e.blurb_id
  left join public.user_settings s on s.user_id = e.user_id
  where exists (select 1 from public.push_tokens t where t.user_id = e.user_id)
    and coalesce((s.settings -> 'push' ->> e.category)::boolean, e.category <> 'likes');
  return v;
end $$;

-- ===========================================================================
-- Product analytics + AI spend
-- ===========================================================================
create or replace function public.track_event(p_name text, p_props jsonb default '{}'::jsonb) returns void
language plpgsql volatile security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then return; end if;
  if p_name not in ('app_open', 'feed_view', 'listen_start', 'listen_complete', 'skip', 'like', 'save', 'follow', 'share',
      'record_start', 'record_stop', 'post_submit', 'post_success', 'post_failed', 'reply_start', 'comment',
      'hands_free_open', 'voice_command', 'device_paired', 'search', 'report', 'block', 'sign_up', 'onboarded') then
    raise exception 'Unknown analytics event %.', p_name using errcode = '22023';
  end if;
  -- Analytics must never break the app: over the cap, events are silently dropped.
  if (select count(*) from public.analytics_events where user_id = v_uid and created_at > now() - interval '1 hour') >= 600 then
    return;
  end if;
  insert into public.analytics_events (user_id, name, props)
  values (v_uid, p_name, case when octet_length(coalesce(p_props, '{}'::jsonb)::text) <= 4096 then coalesce(p_props, '{}'::jsonb) else '{}'::jsonb end);
end $$;

-- North-star metrics per day (service role only). See docs/SCOPE.md "Success metrics".
create or replace view public.metrics_daily as
with l as (
  select l.created_at::date as day, l.user_id, l.listened_ms, l.source, p.follower_count
  from public.listens l
  join public.blurbs b on b.id = l.blurb_id
  join public.profiles p on p.id = b.author_id
  where l.created_at > current_date - 90
), bl as (
  select coalesce(published_at, created_at)::date as day, author_id, parent_id
  from public.blurbs where status = 'ready' and created_at > current_date - 90
), ev as (
  select created_at::date as day, user_id from public.analytics_events where created_at > current_date - 90
), d as (
  select g::date as day from generate_series((current_date - 89)::timestamp, current_date::timestamp, interval '1 day') g
), agg as (
  select d.day,
    (select count(distinct u) from (
       select user_id as u from l where l.day = d.day and user_id is not null
       union select user_id from ev where ev.day = d.day and user_id is not null
       union select author_id from bl where bl.day = d.day) x) as active_users,
    (select count(distinct user_id) from l where l.day = d.day) as listeners,
    (select count(distinct author_id) from bl where bl.day = d.day) as speakers,
    (select count(*) from l where l.day = d.day) as listens,
    (select count(*) from bl where bl.day = d.day and parent_id is not null) as voice_replies,
    (select count(*) from l where l.day = d.day and follower_count < 100) as long_tail_listens,
    (select coalesce(sum(listened_ms), 0) from l where l.day = d.day) as listened_ms,
    (select coalesce(sum(listened_ms), 0) from l where l.day = d.day and source in ('alexa', 'glasses', 'vr')) as hands_free_ms
  from d
)
select agg.*,
  round(speakers::numeric / nullif(listeners, 0), 4) as speak_rate,
  round(voice_replies::numeric * 100 / nullif(listens, 0), 3) as replies_per_100_listens,
  round(long_tail_listens::numeric / nullif(listens, 0), 4) as long_tail_reach,
  round(hands_free_ms::numeric / nullif(listened_ms, 0), 4) as hands_free_share
from agg;

create or replace function public.record_ai_usage(p_provider text, p_kind text, p_units numeric, p_cost_usd numeric) returns void
language sql volatile security definer set search_path = public as $$
  insert into public.ai_usage (day, provider, kind, calls, units, cost_usd)
  values (current_date, p_provider, p_kind, 1, coalesce(p_units, 0), coalesce(p_cost_usd, 0))
  on conflict (day, provider, kind) do update set
    calls = public.ai_usage.calls + 1,
    units = public.ai_usage.units + excluded.units,
    cost_usd = public.ai_usage.cost_usd + excluded.cost_usd
$$;

create or replace function public.ai_spend_today() returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(cost_usd), 0) from public.ai_usage where day = current_date
$$;

-- ===========================================================================
-- Policies + grants
-- ===========================================================================
-- Reports only through report_content().
drop policy if exists reports_insert on public.reports;
revoke insert, update, delete on public.reports from anon, authenticated;

revoke all on public.metrics_daily from public, anon, authenticated;
grant select on public.metrics_daily to service_role;

-- Internal helpers: not callable by clients.
revoke execute on function public.is_moderator(uuid) from public, anon, authenticated;
revoke execute on function public.require_moderator() from public, anon, authenticated;
revoke execute on function public.user_age(uuid) from public, anon, authenticated;
revoke execute on function public.user_status_problem(uuid, boolean) from public, anon, authenticated;
revoke execute on function public.rate_limit(uuid, text, integer, interval) from public, anon, authenticated;
revoke execute on function public.guard_action(uuid, text, integer, interval, boolean) from public, anon, authenticated;
revoke execute on function public.notify_moderation(uuid, text, uuid) from public, anon, authenticated;
revoke execute on function public.content_subject(text, uuid) from public, anon, authenticated;
revoke execute on function public.hidden_by_block(public.blurbs, uuid) from public, anon, authenticated;
revoke execute on function public.mod_subject_json(uuid) from public, anon, authenticated;
revoke execute on function public.mod_target_json(text, uuid) from public, anon, authenticated;
revoke execute on function public.guard_avatar_url() from public, anon, authenticated;
revoke execute on function public.guard_like() from public, anon, authenticated;
revoke execute on function public.guard_save() from public, anon, authenticated;
revoke execute on function public.guard_follow() from public, anon, authenticated;
revoke execute on function public.guard_comment() from public, anon, authenticated;
revoke execute on function public.enqueue_comment_moderation() from public, anon, authenticated;
revoke execute on function public.enqueue_profile_moderation() from public, anon, authenticated;

-- Service role only (worker / web server).
revoke execute on function public.claim_push_batch(integer) from public, anon, authenticated;
revoke execute on function public.log_moderation_event(text, uuid, text, text, jsonb, text) from public, anon, authenticated;
revoke execute on function public.account_storage_paths(uuid) from public, anon, authenticated;
revoke execute on function public.finish_account_deletion(uuid) from public, anon, authenticated;
revoke execute on function public.record_ai_usage(text, text, numeric, numeric) from public, anon, authenticated;
revoke execute on function public.ai_spend_today() from public, anon, authenticated;
grant execute on function public.claim_push_batch(integer) to service_role;
grant execute on function public.log_moderation_event(text, uuid, text, text, jsonb, text) to service_role;
grant execute on function public.account_storage_paths(uuid) to service_role;
grant execute on function public.finish_account_deletion(uuid) to service_role;
grant execute on function public.record_ai_usage(text, text, numeric, numeric) to service_role;
grant execute on function public.ai_spend_today() to service_role;

-- Signed-in users.
revoke execute on function public.complete_onboarding(text, text, text[], date) from public, anon;
revoke execute on function public.check_handle(text) from public, anon;
revoke execute on function public.report_content(text, uuid, text, text) from public, anon;
revoke execute on function public.block_user(uuid) from public, anon;
revoke execute on function public.block_anonymous_author(uuid) from public, anon;
revoke execute on function public.get_blocked() from public, anon;
revoke execute on function public.unblock(text, uuid) from public, anon;
revoke execute on function public.delete_my_account() from public, anon;
revoke execute on function public.export_my_data() from public, anon;
revoke execute on function public.get_my_settings() from public, anon;
revoke execute on function public.update_my_settings(jsonb) from public, anon;
revoke execute on function public.register_push_token(text, text) from public, anon;
revoke execute on function public.unregister_push_token(text) from public, anon;
revoke execute on function public.track_event(text, jsonb) from public, anon;
revoke execute on function public.am_i_moderator() from public, anon;
revoke execute on function public.mod_queue(integer) from public, anon;
revoke execute on function public.mod_held(integer) from public, anon;
revoke execute on function public.mod_act(text, text, uuid, text, integer) from public, anon;
revoke execute on function public.mod_user(uuid) from public, anon;
revoke execute on function public.mod_log(integer) from public, anon;
grant execute on function public.complete_onboarding(text, text, text[], date) to authenticated, service_role;
grant execute on function public.check_handle(text) to authenticated, service_role;
grant execute on function public.report_content(text, uuid, text, text) to authenticated;
grant execute on function public.block_user(uuid) to authenticated;
grant execute on function public.block_anonymous_author(uuid) to authenticated;
grant execute on function public.get_blocked() to authenticated;
grant execute on function public.unblock(text, uuid) to authenticated;
grant execute on function public.delete_my_account() to authenticated;
grant execute on function public.export_my_data() to authenticated;
grant execute on function public.get_my_settings() to authenticated;
grant execute on function public.update_my_settings(jsonb) to authenticated;
grant execute on function public.register_push_token(text, text) to authenticated;
grant execute on function public.unregister_push_token(text) to authenticated;
grant execute on function public.track_event(text, jsonb) to authenticated;
grant execute on function public.am_i_moderator() to authenticated;
grant execute on function public.mod_queue(integer) to authenticated;
grant execute on function public.mod_held(integer) to authenticated;
grant execute on function public.mod_act(text, text, uuid, text, integer) to authenticated;
grant execute on function public.mod_user(uuid) to authenticated;
grant execute on function public.mod_log(integer) to authenticated;

-- Recreated functions need their grants back.
revoke execute on function public.get_notifications(integer, timestamptz) from public, anon;
grant execute on function public.get_notifications(integer, timestamptz) to authenticated;
grant execute on function public.get_comments(uuid, integer, timestamptz, uuid) to anon, authenticated, service_role;
