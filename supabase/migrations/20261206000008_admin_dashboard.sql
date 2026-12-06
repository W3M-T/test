-- Admin dashboard (/admin): who joined, what they did, how it's trending, and whether the
-- service is healthy. Admins only (profiles.role = 'admin'); moderators can't call any of this.
--
-- Privacy rules these functions keep (they match the Privacy Policy):
--   * Date of birth is never read. Nothing here touches user_private.
--   * Anonymous pods are never tied to a person. They appear only in totals and in content lists
--     with no author; per-person counts, timelines and "last active" leave them out.
--   * No passwords, IP addresses or session tokens. Session rows give only time and user agent.
--
-- Every function is SECURITY DEFINER, checks require_admin() first and is callable only by
-- signed-in users (who then fail the check unless they are an admin). The helpers that read
-- across accounts without a check (admin_activity, admin_last_active) can't be called by clients.

-- ------------------------------------------------------------------ role
create or replace function public.is_admin(p_uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_uid is not null and exists (
    select 1 from public.profiles where id = p_uid and role = 'admin' and deleted_at is null and banned_at is null
  )
$$;

create or replace function public.am_i_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin(auth.uid())
$$;

create or replace function public.require_admin() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v uuid := auth.uid();
begin
  if not public.is_admin(v) then
    raise exception 'Admins only.' using errcode = '42501';
  end if;
  return v;
end $$;

-- A time zone name the dashboard buckets days in; anything unknown falls back to UTC.
create or replace function public.admin_tz(p_tz text) returns text
language sql stable set search_path = public as $$
  select coalesce((select name from pg_timezone_names where name = p_tz limit 1), 'UTC')
$$;

-- ------------------------------------------------------------------ internal helpers (no client access)
-- Every signed-in thing a person did since p_since, as (user, time). Anonymous pods are left out.
create or replace function public.admin_activity(p_since timestamptz)
returns table (user_id uuid, at timestamptz)
language sql stable security definer set search_path = public as $$
  select l.user_id, l.created_at from public.listens l where l.user_id is not null and l.created_at >= p_since
  union all select b.author_id, b.created_at from public.blurbs b where not b.is_anonymous and b.created_at >= p_since
  union all select k.user_id, k.created_at from public.likes k where k.created_at >= p_since
  union all select c.author_id, c.created_at from public.comments c where c.created_at >= p_since
  union all select s.user_id, s.created_at from public.saves s where s.created_at >= p_since
  union all select h.user_id, h.created_at from public.shares h where h.user_id is not null and h.created_at >= p_since
  union all select f.follower_id, f.created_at from public.follows f where f.created_at >= p_since
  union all select e.user_id, e.created_at from public.analytics_events e where e.user_id is not null and e.created_at >= p_since
  union all select u.id, u.created_at from auth.users u where u.created_at >= p_since
  union all select u.id, u.last_sign_in_at from auth.users u where u.last_sign_in_at >= p_since
  union all select s.user_id, greatest(s.updated_at, s.refreshed_at at time zone 'UTC') from auth.sessions s
    where greatest(s.updated_at, s.refreshed_at at time zone 'UTC') >= p_since
$$;

create or replace function public.admin_last_active(p_uid uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  select greatest(
    (select max(created_at) from public.listens where user_id = p_uid),
    (select max(created_at) from public.blurbs where author_id = p_uid and not is_anonymous),
    (select max(created_at) from public.likes where user_id = p_uid),
    (select max(created_at) from public.comments where author_id = p_uid),
    (select max(created_at) from public.saves where user_id = p_uid),
    (select max(created_at) from public.shares where user_id = p_uid),
    (select max(created_at) from public.follows where follower_id = p_uid),
    (select max(created_at) from public.analytics_events where user_id = p_uid),
    (select greatest(max(updated_at), max(refreshed_at) at time zone 'UTC') from auth.sessions where user_id = p_uid),
    (select greatest(last_sign_in_at, created_at) from auth.users where id = p_uid)
  )
$$;

create or replace function public.admin_status(p_deleted timestamptz, p_banned timestamptz, p_suspended timestamptz, p_confirmed timestamptz)
returns text language sql stable as $$
  select case
    when p_deleted is not null then 'deleted'
    when p_banned is not null then 'banned'
    when p_suspended is not null and p_suspended > now() then 'suspended'
    when p_confirmed is null then 'unconfirmed'
    else 'active' end
$$;

-- ------------------------------------------------------------------ overview
create or replace function public.admin_overview(p_days integer default 30, p_tz text default 'America/Chicago')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_tz text := public.admin_tz(p_tz);
  v_days integer := least(greatest(coalesce(p_days, 30), 7), 365);
  v_today date;
  v_from date;
  v_since timestamptz;
  v_prev timestamptz;
  v_day_start timestamptz;
  v_week date;
  v jsonb;
begin
  perform public.require_admin();
  v_today := (now() at time zone v_tz)::date;
  v_from := v_today - (v_days - 1);
  v_since := v_from::timestamp at time zone v_tz;
  v_prev := (v_from - v_days)::timestamp at time zone v_tz;
  v_day_start := v_today::timestamp at time zone v_tz;
  v_week := date_trunc('week', now() at time zone v_tz)::date;

  with members as (
    select u.id, u.created_at, u.email_confirmed_at, p.onboarded_at, p.role, p.deleted_at, p.banned_at, p.suspended_until
    from auth.users u left join public.profiles p on p.id = u.id
    where u.deleted_at is null
  ),
  act_all as (
    select distinct a.user_id, (a.at at time zone v_tz)::date as d from public.admin_activity('-infinity'::timestamptz) a
  ),
  act as (select * from act_all where d >= v_from - v_days),
  days as (select generate_series(v_from, v_today, interval '1 day')::date as day),
  cohort as (
    select m.id, date_trunc('week', m.created_at at time zone v_tz)::date as wk from members m
    where m.created_at >= (v_week - 49)::timestamp at time zone v_tz
  ),
  ret as (
    select c.wk, (a.wk - c.wk) / 7 as k, count(distinct c.id) as n
    from cohort c join (select distinct user_id, date_trunc('week', d)::date as wk from act_all) a on a.user_id = c.id
    where a.wk > c.wk group by 1, 2
  ),
  returned as (
    select distinct a.user_id from act_all a join members m on m.id = a.user_id
    where a.d > (m.created_at at time zone v_tz)::date
  )
  select jsonb_build_object(
    'tz', v_tz, 'days', v_days, 'from', v_from, 'today', v_today, 'generated_at', now(),

    'totals', (select jsonb_build_object(
        'members', count(*) filter (where deleted_at is null),
        'confirmed', count(*) filter (where deleted_at is null and email_confirmed_at is not null),
        'onboarded', count(*) filter (where deleted_at is null and onboarded_at is not null),
        'staff', count(*) filter (where deleted_at is null and role in ('moderator', 'admin')),
        'suspended', count(*) filter (where deleted_at is null and banned_at is null and suspended_until > now()),
        'banned', count(*) filter (where deleted_at is null and banned_at is not null),
        'deleted', count(*) filter (where deleted_at is not null)) from members),

    'content', (select jsonb_build_object(
        'pods', count(*), 'live', count(*) filter (where status = 'ready'),
        'anonymous', count(*) filter (where is_anonymous),
        'replies', count(*) filter (where parent_id is not null),
        'held', count(*) filter (where status = 'held'),
        'processing', count(*) filter (where status = 'processing'),
        'failed', count(*) filter (where status = 'failed'),
        'removed', count(*) filter (where status = 'removed'),
        'minutes', round(coalesce(sum(duration_ms) filter (where status = 'ready'), 0) / 60000.0, 1)) from public.blurbs),

    'engagement', jsonb_build_object(
        'listens', (select count(*) from public.listens),
        'listen_minutes', (select round(coalesce(sum(listened_ms), 0) / 60000.0, 1) from public.listens),
        'anonymous_listens', (select count(*) from public.listens where user_id is null),
        'likes', (select count(*) from public.likes),
        'comments', (select count(*) from public.comments),
        'follows', (select count(*) from public.follows),
        'shares', (select count(*) from public.shares),
        'saves', (select count(*) from public.saves)),

    'kpis', jsonb_build_object(
        'signups', (select count(*) from members where created_at >= v_since),
        'signups_prev', (select count(*) from members where created_at >= v_prev and created_at < v_since),
        'active', (select count(distinct user_id) from act where d >= v_from),
        'active_prev', (select count(distinct user_id) from act where d < v_from),
        'pods', (select count(*) from public.blurbs where created_at >= v_since),
        'pods_prev', (select count(*) from public.blurbs where created_at >= v_prev and created_at < v_since),
        'listens', (select count(*) from public.listens where created_at >= v_since),
        'listens_prev', (select count(*) from public.listens where created_at >= v_prev and created_at < v_since),
        'signups_today', (select count(*) from members where created_at >= v_day_start),
        'dau', (select count(distinct user_id) from act where d = v_today),
        'wau', (select count(distinct user_id) from act where d > v_today - 7),
        'mau', (select count(distinct user_id) from act_all where d > v_today - 30)),

    'series', (select jsonb_agg(jsonb_build_object(
        'day', d.day,
        'signups', coalesce(su.n, 0), 'confirmed', coalesce(cf.n, 0), 'onboarded', coalesce(ob.n, 0),
        'active', coalesce(ac.n, 0),
        'pods', coalesce(po.n, 0), 'pods_anonymous', coalesce(po.anon, 0),
        'listens', coalesce(li.n, 0), 'listen_minutes', coalesce(li.mins, 0), 'listens_anonymous', coalesce(li.anon, 0),
        'likes', coalesce(lk.n, 0), 'comments', coalesce(co.n, 0), 'follows', coalesce(fo.n, 0),
        'shares', coalesce(sh.n, 0), 'saves', coalesce(sv.n, 0)) order by d.day)
      from days d
      left join (select (created_at at time zone v_tz)::date as d, count(*) as n from members where created_at >= v_since group by 1) su on su.d = d.day
      left join (select (email_confirmed_at at time zone v_tz)::date as d, count(*) as n from members where email_confirmed_at >= v_since group by 1) cf on cf.d = d.day
      left join (select (onboarded_at at time zone v_tz)::date as d, count(*) as n from members where onboarded_at >= v_since group by 1) ob on ob.d = d.day
      left join (select a.d, count(*) as n from act a where a.d >= v_from group by 1) ac on ac.d = d.day
      left join (select (created_at at time zone v_tz)::date as d, count(*) as n, count(*) filter (where is_anonymous) as anon
                 from public.blurbs where created_at >= v_since group by 1) po on po.d = d.day
      left join (select (created_at at time zone v_tz)::date as d, count(*) as n, round(sum(listened_ms) / 60000.0, 1) as mins,
                        count(*) filter (where user_id is null) as anon
                 from public.listens where created_at >= v_since group by 1) li on li.d = d.day
      left join (select (created_at at time zone v_tz)::date as d, count(*) as n from public.likes where created_at >= v_since group by 1) lk on lk.d = d.day
      left join (select (created_at at time zone v_tz)::date as d, count(*) as n from public.comments where created_at >= v_since group by 1) co on co.d = d.day
      left join (select (created_at at time zone v_tz)::date as d, count(*) as n from public.follows where created_at >= v_since group by 1) fo on fo.d = d.day
      left join (select (created_at at time zone v_tz)::date as d, count(*) as n from public.shares where created_at >= v_since group by 1) sh on sh.d = d.day
      left join (select (created_at at time zone v_tz)::date as d, count(*) as n from public.saves where created_at >= v_since group by 1) sv on sv.d = d.day),

    -- Share of everyone who signed up (not deleted) who has reached each step. Not nested:
    -- someone can post without ever listening signed in.
    'activation', (select jsonb_build_object(
        'signed_up', count(*),
        'confirmed', count(*) filter (where m.email_confirmed_at is not null),
        'profile', count(*) filter (where m.onboarded_at is not null),
        'listened', count(*) filter (where exists (select 1 from public.listens l where l.user_id = m.id)),
        'engaged', count(*) filter (where exists (select 1 from public.likes x where x.user_id = m.id)
                                       or exists (select 1 from public.comments x where x.author_id = m.id)
                                       or exists (select 1 from public.follows x where x.follower_id = m.id)
                                       or exists (select 1 from public.saves x where x.user_id = m.id)),
        'posted', count(*) filter (where exists (select 1 from public.blurbs b where b.author_id = m.id)),
        'returned', count(*) filter (where m.id in (select user_id from returned)))
      from members m where m.deleted_at is null),

    -- Weekly signup cohorts (last 8 weeks): how many were active again 1..7 weeks later.
    -- null = that week hasn't happened yet.
    'cohorts', (select jsonb_agg(jsonb_build_object(
        'week', w.wk,
        'size', (select count(*) from cohort c where c.wk = w.wk),
        'retained', (select jsonb_agg(case when w.wk + 7 * gs.k > v_week then null
                                           else coalesce((select r.n from ret r where r.wk = w.wk and r.k = gs.k), 0) end order by gs.k)
                     from generate_series(1, 7) as gs(k))) order by w.wk)
      from (select (v_week - 7 * g) as wk from generate_series(0, 7) g) w),

    'breakdowns', jsonb_build_object(
        'categories', (select coalesce(jsonb_agg(jsonb_build_object('key', key, 'n', n) order by n desc), '[]'::jsonb)
                       from (select coalesce(topic, 'none') as key, count(*) as n from public.blurbs where created_at >= v_since and status <> 'removed' group by 1) x),
        'tags', (select coalesce(jsonb_agg(jsonb_build_object('key', key, 'n', n) order by n desc), '[]'::jsonb)
                 from (select t as key, count(*) as n from public.blurbs, unnest(tags) t where created_at >= v_since and status <> 'removed' group by 1 order by 2 desc limit 15) x),
        'member_tags', (select coalesce(jsonb_agg(jsonb_build_object('key', key, 'n', n) order by n desc), '[]'::jsonb)
                        from (select t as key, count(*) as n from public.profiles, unnest(topics) t where deleted_at is null group by 1 order by 2 desc limit 20) x),
        'listen_sources', (select coalesce(jsonb_agg(jsonb_build_object('key', key, 'n', n) order by n desc), '[]'::jsonb)
                           from (select coalesce(source, 'unknown') as key, count(*) as n from public.listens where created_at >= v_since group by 1) x),
        'share_channels', (select coalesce(jsonb_agg(jsonb_build_object('key', key, 'n', n) order by n desc), '[]'::jsonb)
                           from (select coalesce(channel, 'unknown') as key, count(*) as n from public.shares where created_at >= v_since group by 1) x),
        'devices', (select coalesce(jsonb_agg(jsonb_build_object('key', key, 'n', n) order by n desc), '[]'::jsonb)
                    from (select device_kind::text as key, count(*) as n from public.device_links where status = 'linked' group by 1) x)),

    'health', jsonb_build_object(
        'jobs', (select coalesce(jsonb_agg(jsonb_build_object('type', type, 'queued', q, 'running', r, 'failed_24h', f, 'done_24h', dn,
                                                              'oldest_queued_minutes', oq) order by type), '[]'::jsonb)
                 from (select type,
                              count(*) filter (where status = 'queued') as q,
                              count(*) filter (where status = 'running') as r,
                              count(*) filter (where status = 'failed' and updated_at > now() - interval '24 hours') as f,
                              count(*) filter (where status = 'done' and updated_at > now() - interval '24 hours') as dn,
                              round(extract(epoch from now() - min(run_after) filter (where status = 'queued' and run_after <= now())) / 60) as oq
                       from public.jobs group by type) j),
        'job_errors', (select coalesce(jsonb_agg(jsonb_build_object('type', type, 'at', updated_at, 'error', left(last_error, 240)) order by updated_at desc), '[]'::jsonb)
                       from (select type, updated_at, last_error from public.jobs where status = 'failed' order by updated_at desc limit 5) e),
        'pods_stuck', (select count(*) from public.blurbs where status = 'processing' and created_at < now() - interval '15 minutes'),
        'pods_held', (select count(*) from public.blurbs where status = 'held'),
        'pods_failed_7d', (select count(*) from public.blurbs where status = 'failed' and created_at > now() - interval '7 days'),
        'reports_open', (select count(*) from public.reports where status = 'open'),
        'reports_oldest_hours', (select round(extract(epoch from now() - min(created_at)) / 3600, 1) from public.reports where status = 'open'),
        'video_ready', (select count(*) from public.blurbs where status = 'ready' and video_url is not null),
        'video_of', (select count(*) from public.blurbs where status = 'ready'),
        'ai_today_usd', (select round(coalesce(sum(cost_usd), 0), 2) from public.ai_usage where day = (now() at time zone 'UTC')::date),
        'ai_period_usd', (select round(coalesce(sum(cost_usd), 0), 2) from public.ai_usage where day >= v_from),
        'ai_by_kind', (select coalesce(jsonb_agg(jsonb_build_object('provider', provider, 'kind', kind, 'calls', calls, 'usd', usd) order by usd desc), '[]'::jsonb)
                       from (select provider, kind, sum(calls) as calls, round(sum(cost_usd), 2) as usd from public.ai_usage where day >= v_from group by 1, 2) a),
        'auth_attempts_24h', (select coalesce(jsonb_agg(jsonb_build_object('key', kind, 'n', n) order by n desc), '[]'::jsonb)
                              from (select kind, count(*) as n from public.auth_attempts where created_at > now() - interval '24 hours' group by 1) x))
  ) into v;
  return v;
end $$;

-- ------------------------------------------------------------------ people
create or replace function public.admin_people(
  p_query text default null, p_sort text default 'joined', p_limit integer default 50, p_offset integer default 0
) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := nullif(btrim(coalesce(p_query, '')), '');
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v jsonb;
begin
  perform public.require_admin();
  with base as (
    select u.id, u.email::text as email, u.created_at as joined, u.email_confirmed_at, u.last_sign_in_at,
           p.handle::text as handle, p.display_name, p.avatar_url, p.role, p.topics, p.onboarded_at,
           p.follower_count, p.following_count, p.strikes,
           public.admin_status(p.deleted_at, p.banned_at, p.suspended_until, u.email_confirmed_at) as status
    from auth.users u left join public.profiles p on p.id = u.id
    where u.deleted_at is null
      and (v_q is null or u.email ilike '%' || v_q || '%' or p.handle::text ilike '%' || v_q || '%' or p.display_name ilike '%' || v_q || '%')
  ),
  enriched as (
    select b.*, public.admin_last_active(b.id) as last_active,
      (select count(*) from public.blurbs x where x.author_id = b.id and not x.is_anonymous and x.status <> 'removed') as pods,
      (select count(*) from public.listens x where x.user_id = b.id) as listens,
      (select count(*) from public.likes x where x.user_id = b.id) as likes,
      (select count(*) from public.comments x where x.author_id = b.id) as comments
    from base b
  )
  select jsonb_build_object(
    'total', (select count(*) from base),
    'rows', coalesce((select jsonb_agg(to_jsonb(r) order by r.ord) from (
      select e.*, row_number() over (order by
        case when p_sort = 'active' then e.last_active end desc nulls last,
        case when p_sort = 'pods' then e.pods end desc,
        case when p_sort = 'listens' then e.listens end desc,
        case when p_sort = 'name' then lower(coalesce(e.handle, e.email)) end asc,
        e.joined desc) as ord
      from enriched e order by ord limit v_limit offset v_offset) r), '[]'::jsonb)
  ) into v;
  return v;
end $$;

-- ------------------------------------------------------------------ activity feed
-- Newest first. p_user narrows to one person; p_kinds to some kinds; p_before pages back.
create or replace function public.admin_events(
  p_user uuid default null, p_limit integer default 100, p_before timestamptz default null, p_kinds text[] default null
) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 100), 1), 500);
  v_before timestamptz := coalesce(p_before, 'infinity'::timestamptz);
  v jsonb;
begin
  perform public.require_admin();
  with ev as (
    (select u.id as user_id, u.created_at as at, 'joined' as kind, '{}'::jsonb as detail
       from auth.users u where (p_user is null or u.id = p_user) and u.created_at < v_before
       and (p_kinds is null or 'joined' = any(p_kinds)) order by u.created_at desc limit v_limit)
    union all
    (select u.id, u.email_confirmed_at, 'confirmed_email', '{}'::jsonb
       from auth.users u where u.email_confirmed_at is not null and (p_user is null or u.id = p_user) and u.email_confirmed_at < v_before
       and (p_kinds is null or 'confirmed_email' = any(p_kinds)) order by u.email_confirmed_at desc limit v_limit)
    union all
    (select p.id, p.onboarded_at, 'finished_profile', jsonb_build_object('tags', p.topics)
       from public.profiles p where p.onboarded_at is not null and (p_user is null or p.id = p_user) and p.onboarded_at < v_before
       and (p_kinds is null or 'finished_profile' = any(p_kinds)) order by p.onboarded_at desc limit v_limit)
    union all
    (select b.author_id, b.created_at, 'posted',
            jsonb_build_object('blurb_id', b.id, 'title', b.title, 'topic', b.topic, 'status', b.status, 'reply', b.parent_id is not null, 'duration_ms', b.duration_ms)
       from public.blurbs b where not b.is_anonymous and (p_user is null or b.author_id = p_user) and b.created_at < v_before
       and (p_kinds is null or 'posted' = any(p_kinds)) order by b.created_at desc limit v_limit)
    union all
    (select l.user_id, l.created_at, 'listened',
            jsonb_build_object('blurb_id', l.blurb_id, 'title', b.title, 'seconds', round(l.listened_ms / 1000.0), 'completed', l.completed, 'source', l.source)
       from public.listens l join public.blurbs b on b.id = l.blurb_id
       where l.user_id is not null and (p_user is null or l.user_id = p_user) and l.created_at < v_before
       and (p_kinds is null or 'listened' = any(p_kinds)) order by l.created_at desc limit v_limit)
    union all
    (select c.author_id, c.created_at, 'commented',
            jsonb_build_object('blurb_id', c.blurb_id, 'title', b.title, 'text', left(c.body, 160), 'hidden', c.hidden_at is not null)
       from public.comments c join public.blurbs b on b.id = c.blurb_id
       where (p_user is null or c.author_id = p_user) and c.created_at < v_before
       and (p_kinds is null or 'commented' = any(p_kinds)) order by c.created_at desc limit v_limit)
    union all
    (select k.user_id, k.created_at, 'liked', jsonb_build_object('blurb_id', k.blurb_id, 'title', b.title)
       from public.likes k join public.blurbs b on b.id = k.blurb_id
       where (p_user is null or k.user_id = p_user) and k.created_at < v_before
       and (p_kinds is null or 'liked' = any(p_kinds)) order by k.created_at desc limit v_limit)
    union all
    (select s.user_id, s.created_at, 'saved', jsonb_build_object('blurb_id', s.blurb_id, 'title', b.title)
       from public.saves s join public.blurbs b on b.id = s.blurb_id
       where (p_user is null or s.user_id = p_user) and s.created_at < v_before
       and (p_kinds is null or 'saved' = any(p_kinds)) order by s.created_at desc limit v_limit)
    union all
    (select h.user_id, h.created_at, 'shared', jsonb_build_object('blurb_id', h.blurb_id, 'title', b.title, 'channel', h.channel)
       from public.shares h join public.blurbs b on b.id = h.blurb_id
       where h.user_id is not null and (p_user is null or h.user_id = p_user) and h.created_at < v_before
       and (p_kinds is null or 'shared' = any(p_kinds)) order by h.created_at desc limit v_limit)
    union all
    (select f.follower_id, f.created_at, 'followed', jsonb_build_object('profile_id', f.followee_id, 'handle', p.handle)
       from public.follows f join public.profiles p on p.id = f.followee_id
       where (p_user is null or f.follower_id = p_user) and f.created_at < v_before
       and (p_kinds is null or 'followed' = any(p_kinds)) order by f.created_at desc limit v_limit)
    union all
    (select x.blocker_id, x.created_at, 'blocked', jsonb_build_object('profile_id', x.blocked_id, 'handle', p.handle)
       from public.blocks x join public.profiles p on p.id = x.blocked_id
       where (p_user is null or x.blocker_id = p_user) and x.created_at < v_before
       and (p_kinds is null or 'blocked' = any(p_kinds)) order by x.created_at desc limit v_limit)
    union all
    -- Who they blocked stays hidden: an anonymous author is never named.
    (select x.blocker_id, x.created_at, 'blocked_anonymous', '{}'::jsonb
       from public.anon_blocks x
       where (p_user is null or x.blocker_id = p_user) and x.created_at < v_before
       and (p_kinds is null or 'blocked_anonymous' = any(p_kinds)) order by x.created_at desc limit v_limit)
    union all
    (select r.reporter_id, r.created_at, 'reported', jsonb_build_object('target_type', r.target_type, 'reason', r.reason, 'status', r.status)
       from public.reports r
       where (p_user is null or r.reporter_id = p_user) and r.created_at < v_before
       and (p_kinds is null or 'reported' = any(p_kinds)) order by r.created_at desc limit v_limit)
    union all
    -- Moderation about a person, except actions on their anonymous pods (that would name the author).
    (select m.subject_id, m.created_at, 'moderated', jsonb_build_object('action', m.action, 'target_type', m.target_type, 'reason', m.reason, 'by', mp.handle)
       from public.mod_actions m left join public.profiles mp on mp.id = m.moderator_id
       where m.subject_id is not null and (p_user is null or m.subject_id = p_user) and m.created_at < v_before
       and not (m.target_type = 'blurb' and exists (select 1 from public.blurbs b where b.id = m.target_id and b.is_anonymous))
       and (p_kinds is null or 'moderated' = any(p_kinds)) order by m.created_at desc limit v_limit)
    union all
    (select hh.profile_id, hh.changed_at, 'changed_username', jsonb_build_object('old_handle', hh.old_handle)
       from public.handle_history hh
       where (p_user is null or hh.profile_id = p_user) and hh.changed_at < v_before
       and (p_kinds is null or 'changed_username' = any(p_kinds)) order by hh.changed_at desc limit v_limit)
    union all
    (select d.user_id, d.linked_at, 'paired_device', jsonb_build_object('device', d.device_kind, 'label', d.device_label)
       from public.device_links d
       where d.user_id is not null and d.linked_at is not null and (p_user is null or d.user_id = p_user) and d.linked_at < v_before
       and (p_kinds is null or 'paired_device' = any(p_kinds)) order by d.linked_at desc limit v_limit)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'at', e.at, 'kind', e.kind, 'user_id', e.user_id, 'handle', p.handle, 'display_name', p.display_name, 'avatar_url', p.avatar_url,
      'detail', e.detail) order by e.at desc), '[]'::jsonb)
  into v
  from (select * from ev order by at desc limit v_limit) e
  left join public.profiles p on p.id = e.user_id;
  return v;
end $$;

-- ------------------------------------------------------------------ one person
create or replace function public.admin_person(p_id uuid, p_tz text default 'America/Chicago')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_tz text := public.admin_tz(p_tz);
  v_today date;
  v jsonb;
begin
  perform public.require_admin();
  v_today := (now() at time zone v_tz)::date;
  if not exists (select 1 from auth.users where id = p_id) then return null; end if;

  select jsonb_build_object(
    'account', (select jsonb_build_object(
        'id', u.id, 'email', u.email, 'joined', u.created_at, 'confirmed_at', u.email_confirmed_at, 'last_sign_in_at', u.last_sign_in_at,
        'last_active', public.admin_last_active(u.id),
        'handle', p.handle, 'display_name', p.display_name, 'avatar_url', p.avatar_url, 'bio', p.bio, 'role', p.role,
        'tags', p.topics, 'onboarded_at', p.onboarded_at, 'strikes', p.strikes, 'suspended_until', p.suspended_until,
        'banned_at', p.banned_at, 'deleted_at', p.deleted_at,
        'status', public.admin_status(p.deleted_at, p.banned_at, p.suspended_until, u.email_confirmed_at),
        'followers', p.follower_count, 'following', p.following_count,
        'previous_handles', (select coalesce(jsonb_agg(old_handle order by changed_at desc), '[]'::jsonb) from public.handle_history where profile_id = u.id))
      from auth.users u left join public.profiles p on p.id = u.id where u.id = p_id),

    'stats', jsonb_build_object(
        'pods', (select count(*) from public.blurbs where author_id = p_id and not is_anonymous and status <> 'removed'),
        'pods_live', (select count(*) from public.blurbs where author_id = p_id and not is_anonymous and status = 'ready'),
        'pods_removed', (select count(*) from public.blurbs where author_id = p_id and not is_anonymous and status = 'removed'),
        'listens_received', (select coalesce(sum(listen_count), 0) from public.blurbs where author_id = p_id and not is_anonymous),
        'likes_received', (select coalesce(sum(like_count), 0) from public.blurbs where author_id = p_id and not is_anonymous),
        'listens', (select count(*) from public.listens where user_id = p_id),
        'listen_minutes', (select round(coalesce(sum(listened_ms), 0) / 60000.0, 1) from public.listens where user_id = p_id),
        'completed', (select count(*) from public.listens where user_id = p_id and completed),
        'likes', (select count(*) from public.likes where user_id = p_id),
        'comments', (select count(*) from public.comments where author_id = p_id),
        'saves', (select count(*) from public.saves where user_id = p_id),
        'shares', (select count(*) from public.shares where user_id = p_id),
        'reports_made', (select count(*) from public.reports where reporter_id = p_id),
        'blocks', (select count(*) from public.blocks where blocker_id = p_id) + (select count(*) from public.anon_blocks where blocker_id = p_id)),

    'daily', (select jsonb_agg(jsonb_build_object('day', d.day, 'n', coalesce(a.n, 0)) order by d.day)
              from (select generate_series(v_today - 29, v_today, interval '1 day')::date as day) d
              left join (select (x.at at time zone v_tz)::date as day, count(*) as n
                         from public.admin_activity(((v_today - 29)::timestamp at time zone v_tz)) x
                         where x.user_id = p_id group by 1) a on a.day = d.day),

    'app_events', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'n', n, 'last', last) order by n desc), '[]'::jsonb)
                   from (select name, count(*) as n, max(created_at) as last from public.analytics_events
                         where user_id = p_id and created_at > now() - interval '30 days' group by 1) e),

    'devices', (select coalesce(jsonb_agg(jsonb_build_object('device', device_kind, 'label', device_label, 'linked_at', linked_at) order by linked_at desc), '[]'::jsonb)
                from public.device_links where user_id = p_id and status = 'linked'),

    -- Signed-in browsers/apps: when and what, never IPs or tokens.
    'sessions', (select coalesce(jsonb_agg(jsonb_build_object('user_agent', left(user_agent, 200), 'started', created_at, 'seen', seen) order by seen desc), '[]'::jsonb)
                 from (select user_agent, created_at, greatest(updated_at, refreshed_at at time zone 'UTC') as seen
                       from auth.sessions where user_id = p_id order by 3 desc nulls last limit 5) s),

    'pods', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'status', status, 'topic', topic, 'created_at', created_at,
                                                          'listens', listen_count, 'likes', like_count, 'comments', comment_count) order by created_at desc), '[]'::jsonb)
             from (select * from public.blurbs where author_id = p_id and not is_anonymous order by created_at desc limit 20) b),

    'timeline', public.admin_events(p_id, 100, null, null)
  ) into v;
  return v;
end $$;

-- ------------------------------------------------------------------ content
create or replace function public.admin_content(p_days integer default 30, p_tz text default 'America/Chicago')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_tz text := public.admin_tz(p_tz);
  v_days integer := least(greatest(coalesce(p_days, 30), 1), 365);
  v_since timestamptz;
  v jsonb;
begin
  perform public.require_admin();
  v_since := ((now() at time zone v_tz)::date - (v_days - 1))::timestamp at time zone v_tz;

  select jsonb_build_object(
    'days', v_days,
    -- Most listened in the period. Anonymous pods are listed without an author.
    'top', (select coalesce(jsonb_agg(to_jsonb(t) order by t.period_listens desc, t.created_at desc), '[]'::jsonb) from (
        select b.id, b.title, b.topic, b.tags, b.status, b.is_anonymous, b.created_at, b.duration_ms,
               case when b.is_anonymous then null else p.handle end as author,
               l.n as period_listens, l.completed as period_completed, l.minutes as period_minutes,
               b.like_count as likes, b.comment_count as comments, b.share_count as shares, b.save_count as saves
        from (select blurb_id, count(*) as n, count(*) filter (where completed) as completed, round(sum(listened_ms) / 60000.0, 1) as minutes
              from public.listens where created_at >= v_since group by 1 order by 2 desc limit 25) l
        join public.blurbs b on b.id = l.blurb_id
        left join public.profiles p on p.id = b.author_id) t),
    'recent', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at desc), '[]'::jsonb) from (
        select b.id, b.title, b.topic, b.tags, b.status, b.is_anonymous, b.created_at, b.published_at, b.duration_ms,
               case when b.is_anonymous then null else p.handle end as author,
               b.listen_count as listens, b.like_count as likes, b.comment_count as comments,
               b.held_reason, left(b.processing_error, 200) as processing_error, b.video_url is not null as has_video
        from public.blurbs b left join public.profiles p on p.id = b.author_id
        order by b.created_at desc limit 40) r),
    -- Creators by listens on their named pods only.
    'creators', (select coalesce(jsonb_agg(to_jsonb(c) order by c.listens desc, c.pods desc), '[]'::jsonb) from (
        select p.id, p.handle, p.display_name, p.avatar_url, count(*) as pods,
               coalesce(sum(b.listen_count), 0) as listens, coalesce(sum(b.like_count), 0) as likes, coalesce(sum(b.comment_count), 0) as comments
        from public.blurbs b join public.profiles p on p.id = b.author_id
        where not b.is_anonymous and b.status = 'ready'
        group by p.id order by listens desc, pods desc limit 15) c),
    'status', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select status::text, count(*) as n from public.blurbs group by 1) s)
  ) into v;
  return v;
end $$;

-- ------------------------------------------------------------------ grants
revoke execute on function public.admin_activity(timestamptz) from public, anon, authenticated;
revoke execute on function public.admin_last_active(uuid) from public, anon, authenticated;
revoke execute on function public.admin_status(timestamptz, timestamptz, timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function public.is_admin(uuid) from public, anon, authenticated;
revoke execute on function public.require_admin() from public, anon, authenticated;
revoke execute on function public.admin_tz(text) from public, anon, authenticated;

revoke execute on function public.am_i_admin() from public, anon;
revoke execute on function public.admin_overview(integer, text) from public, anon;
revoke execute on function public.admin_people(text, text, integer, integer) from public, anon;
revoke execute on function public.admin_events(uuid, integer, timestamptz, text[]) from public, anon;
revoke execute on function public.admin_person(uuid, text) from public, anon;
revoke execute on function public.admin_content(integer, text) from public, anon;

grant execute on function public.am_i_admin() to authenticated;
grant execute on function public.admin_overview(integer, text) to authenticated;
grant execute on function public.admin_people(text, text, integer, integer) to authenticated;
grant execute on function public.admin_events(uuid, integer, timestamptz, text[]) to authenticated;
grant execute on function public.admin_person(uuid, text) to authenticated;
grant execute on function public.admin_content(integer, text) to authenticated;
