-- Audit fixes (fix-forward; earlier migrations are already applied in production).
--
--  1. Account deletion no longer fails when someone dueted the person's pod, and replies/duets to
--     a deleted pod don't turn into top-level pods. Rule: when a pod is deleted with its account,
--     other people's replies and duets to it stay on their author's profile (Replies tab) and stay
--     reachable by link, but leave every feed. They are marked parent_deleted (a duet becomes a
--     plain reply, since a duet needs a parent).
--  2. Job queue: stale jobs past their attempt cap are failed instead of re-claimed forever, and
--     complete_job / fail_job only act for the worker that holds the job.
--  3. finish_account_deletion also unlinks the person's listens (listener_key was their uid).
--  4. created_at on likes, comments, saves, follows and shares is the server's clock for clients.
--  5. Saves can only move between your own collections; blocks can't be edited in place.
--  6. follow_from_count goes down on unfollow; source_blurb_id must be a named pod by the followee.
--  7. reply_count and comment_count count only what people can see (ready, not hidden).
--  8. get_replies shows your own processing / held / failed replies; get_comments hides
--     age-suspended authors.
--  9. delete_comment(p_id): the comment's author or the pod's author can delete a comment.
-- 10. Usernames are screened (profile moderation also runs on handle changes).
-- 11. Processing failures tell the author and clean up the upload.
-- 12. uploads bucket: owners may overwrite their own uploads (upsert retries).
-- 13. Accounts under 16 that onboarded before the 16+ change get the same block new ones get.
-- 14. Hiding a comment removes its comment notification.
-- 15. Staff hierarchy in mod_act; suspended staff lose their powers.
-- 16. Admin device lists/counts read active device tokens.

-- ===========================================================================
-- Schema
-- ===========================================================================
alter table public.blurbs add column if not exists parent_deleted boolean not null default false;
alter table public.notifications add column if not exists comment_id uuid references public.comments (id) on delete cascade;
create index if not exists notifications_comment_idx on public.notifications (comment_id) where comment_id is not null;

-- ===========================================================================
-- 15. Staff: suspended accounts have no staff powers
-- ===========================================================================
create or replace function public.is_moderator(p_uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_uid is not null and exists (
    select 1 from public.profiles where id = p_uid and role in ('moderator', 'admin') and deleted_at is null and banned_at is null
      and (suspended_until is null or suspended_until <= now())
  )
$$;

create or replace function public.is_admin(p_uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_uid is not null and exists (
    select 1 from public.profiles where id = p_uid and role = 'admin' and deleted_at is null and banned_at is null
      and (suspended_until is null or suspended_until <= now())
  )
$$;

-- mod_act: otherwise identical to 20261204000001_poddn_com_contact.sql.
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
  appeal constant text := ' If you think this is a mistake, email safety@poddn.com.';
begin
  if p_target_type not in ('blurb', 'comment', 'profile') then
    raise exception 'Unknown target type.' using errcode = '22023';
  end if;
  if v_subject is null then raise exception 'Not found.' using errcode = 'P0002'; end if;
  v_why := coalesce(': ' || v_reason, '');
  if p_target_type = 'blurb' then select * into v_blurb from public.blurbs where id = p_target_id; end if;
  -- Staff hierarchy: nobody moderates their own account or content, and only admins act on the
  -- accounts of moderators and admins.
  if v_subject = v_mod then
    raise exception 'You can’t moderate your own account.' using errcode = '42501';
  end if;
  if (p_action in ('warn', 'suspend', 'ban', 'clear_profile', 'unsuspend') or (p_action = 'remove' and p_target_type = 'profile'))
     and exists (select 1 from public.profiles where id = v_subject and role in ('moderator', 'admin'))
     and not public.is_admin(v_mod) then
    raise exception 'Only admins can take action on staff accounts.' using errcode = '42501';
  end if;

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

-- ===========================================================================
-- 16. Admin dashboard: devices = active device tokens
-- ===========================================================================
-- admin_overview / admin_person: otherwise identical to 20261206000008_admin_dashboard.sql.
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
                    from (select device_kind::text as key, count(*) as n from public.device_tokens where revoked_at is null group by 1) x)),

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

    'devices', (select coalesce(jsonb_agg(jsonb_build_object('device', device_kind, 'label', device_label, 'linked_at', created_at) order by created_at desc), '[]'::jsonb)
                from public.device_tokens where user_id = p_id and revoked_at is null),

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

-- ===========================================================================
-- 1. Replies to a deleted pod
-- ===========================================================================
-- get_feed: otherwise identical to 20261207000007_feed_heard_at_back.sql.
create or replace function public.get_feed(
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
      where b.status = 'ready' and not b.author_hidden and not b.is_anonymous and ((b.parent_id is null and not b.parent_deleted) or b.is_duet)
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
      where b.status = 'ready' and not b.author_hidden and b.visibility = 'public' and ((b.parent_id is null and not b.parent_deleted) or b.is_duet)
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
      exists (select 1 from public.follows f where f.follower_id = v_viewer and f.followee_id = b.author_id and not b.is_anonymous) as followed,
      -- Heard to the end, or your own: still in the feed, just after everything new.
      exists (select 1 from public.listens l where v_key is not null and l.listener_key = v_key and l.blurb_id = b.id and l.completed) as heard,
      (v_viewer is not null and b.author_id = v_viewer) as mine
    from public.blurbs b
    where b.status = 'ready' and not b.author_hidden and b.visibility = 'public' and ((b.parent_id is null and not b.parent_deleted) or b.is_duet)
      and (p_topic is null or b.topic = p_topic)
      and (p_tag is null or p_tag = any (b.tags))
      and not (b.id = any (v_exclude))
      and coalesce(b.published_at, b.created_at) > now() - interval '60 days'
      and not public.hidden_by_block(b, v_viewer)
  )
  select
    coalesce((select array_agg(id order by mine, heard, ps desc) from (
      select id, mine, heard, score * (1 + affinity) * (case when followed then 1.15 else 1 end) as ps from cand
      order by mine, heard, ps desc limit v_limit * 2) r), '{}'),
    coalesce((select array_agg(id order by rnd desc) from (
      select id, random() * (1 + affinity) as rnd from cand
      where listen_count < 50 and ts > now() - interval '72 hours' and not heard and not mine
      order by rnd desc limit v_limit) e), '{}'),
    coalesce((select array_agg(id order by score desc) from (
      select id, score from cand where affinity = 0 and p_topic is null and p_tag is null and not heard and not mine
      order by score desc limit v_limit) x), '{}')
  into v_ranked, v_emerging, v_explore;

  v_ids := public.mix_feed(v_ranked, v_emerging, v_explore, v_limit);
  return query select * from public.blurb_cards(v_ids, v_viewer);
end $$;

-- Profiles: a reply to a deleted pod is still a reply.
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
        and (p_tab <> 'replies' or b.parent_id is not null or b.parent_deleted)
        and (p_tab <> 'blurbs' or (b.parent_id is null and not b.parent_deleted) or b.is_duet)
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

-- Worker: after storage is purged, delete the auth user (cascades every row).
create or replace function public.finish_account_deletion(p_user_id uuid) returns boolean
language plpgsql volatile security definer set search_path = public as $$
begin
  if not exists (select 1 from public.profiles where id = p_user_id and deleted_at is not null)
     and exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'Account % was not marked for deletion.', p_user_id using errcode = '22023';
  end if;
  -- Other people's replies and duets to this person's pods lose their parent (parent_id is
  -- ON DELETE SET NULL). A duet needs a parent (duet_requires_parent), so it becomes a reply, and
  -- parent_deleted keeps all of them out of feeds instead of turning them into top-level pods.
  update public.blurbs c set is_duet = false, parent_deleted = true
  where c.author_id <> p_user_id
    and c.parent_id in (select b.id from public.blurbs b where b.author_id = p_user_id);
  -- Listens stay (counts), but nothing ties them to the person any more.
  update public.listens set listener_key = 'deleted' where listener_key = p_user_id::text;
  delete from auth.users where id = p_user_id;
  if not found then
    delete from public.profiles where id = p_user_id;
  end if;
  return true;
end $$;

-- ===========================================================================
-- 7. Counters that match what people see
-- ===========================================================================
-- reply_count = replies that are ready and whose author isn't hidden (banned / deleting).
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
      if not new.author_hidden then
        update public.blurbs set reply_count = reply_count + 1 where id = new.parent_id;
      end if;
      select author_id into v_parent_author from public.blurbs where id = new.parent_id;
      perform public.notify(v_parent_author, case when new.is_anonymous then null else new.author_id end,
        case when new.is_duet then 'duet' else 'reply' end::public.notification_type, new.id);
    end if;
  elsif old.status = 'ready' and new.status is distinct from 'ready' then
    if not new.is_anonymous and new.status in ('removed', 'failed') then
      update public.profiles set blurb_count = greatest(0, blurb_count - 1) where id = new.author_id;
    end if;
    if new.parent_id is not null and not old.author_hidden then
      update public.blurbs set reply_count = greatest(0, reply_count - 1) where id = new.parent_id;
    end if;
  end if;
  return new;
end $$;

-- A live reply whose author is hidden (ban, account deletion) or shown again.
create or replace function public.on_blurb_author_hidden() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'ready' and new.status = 'ready' and new.parent_id is not null
     and old.author_hidden is distinct from new.author_hidden then
    update public.blurbs
    set reply_count = greatest(0, reply_count + case when new.author_hidden then -1 else 1 end)
    where id = new.parent_id;
  end if;
  return null;
end $$;
drop trigger if exists blurbs_author_hidden_replies on public.blurbs;
create trigger blurbs_author_hidden_replies after update of author_hidden on public.blurbs
  for each row execute function public.on_blurb_author_hidden();

-- A live, visible reply deleted outright (its account was deleted).
create or replace function public.on_blurb_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.parent_id is not null and old.status = 'ready' and not old.author_hidden then
    update public.blurbs set reply_count = greatest(0, reply_count - 1) where id = old.parent_id;
  end if;
  return null;
end $$;
drop trigger if exists blurbs_delete_counts on public.blurbs;
create trigger blurbs_delete_counts after delete on public.blurbs
  for each row execute function public.on_blurb_delete();

-- comment_count = comments that aren't hidden. The comment notification carries comment_id, so
-- it goes away when the comment is deleted (cascade) or hidden.
create or replace function public.on_comment_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_author uuid;
begin
  if tg_op = 'INSERT' then
    if new.hidden_at is null then
      update public.blurbs set comment_count = comment_count + 1 where id = new.blurb_id returning author_id into v_author;
    else
      select author_id into v_author from public.blurbs where id = new.blurb_id;
    end if;
    -- Same rules as notify(): not to yourself, not across a block.
    if new.hidden_at is null and v_author is not null and v_author <> new.author_id
       and not public.is_blocked_between(v_author, new.author_id) then
      insert into public.notifications (user_id, actor_id, type, blurb_id, comment_id)
      values (v_author, new.author_id, 'comment', new.blurb_id, new.id);
    end if;
    return new;
  else
    if old.hidden_at is null then
      update public.blurbs set comment_count = greatest(0, comment_count - 1) where id = old.blurb_id;
    end if;
    return old;
  end if;
end $$;

create or replace function public.on_comment_hidden() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.hidden_at is null and new.hidden_at is not null then
    update public.blurbs set comment_count = greatest(0, comment_count - 1) where id = new.blurb_id;
    delete from public.notifications n
    where n.type = 'comment' and (
      n.comment_id = new.id
      -- Notifications from before comment_id existed: same pod, same commenter, same moment.
      or (n.comment_id is null and n.blurb_id = new.blurb_id and n.actor_id = new.author_id
          and n.created_at between new.created_at - interval '5 seconds' and new.created_at + interval '5 seconds'));
  elsif old.hidden_at is not null and new.hidden_at is null then
    update public.blurbs set comment_count = comment_count + 1 where id = new.blurb_id;
  end if;
  return null;
end $$;
drop trigger if exists comments_hidden_count on public.comments;
create trigger comments_hidden_count after update of hidden_at on public.comments
  for each row execute function public.on_comment_hidden();

-- ===========================================================================
-- 6. Follows: follow_from_count both ways; the source pod must be the followee's, and named
-- ===========================================================================
create or replace function public.clean_follow_source() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.source_blurb_id is not null and not exists (
    select 1 from public.blurbs b
    where b.id = new.source_blurb_id and b.author_id = new.followee_id and not b.is_anonymous
  ) then
    new.source_blurb_id := null;
  end if;
  return new;
end $$;
drop trigger if exists follows_clean_source on public.follows;
create trigger follows_clean_source before insert or update of source_blurb_id on public.follows
  for each row execute function public.clean_follow_source();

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
    if old.source_blurb_id is not null then
      update public.blurbs set follow_from_count = greatest(0, follow_from_count - 1) where id = old.source_blurb_id;
    end if;
    return old;
  end if;
end $$;

-- ===========================================================================
-- 4. Clients can't pick created_at (trending, comment order)
-- ===========================================================================
-- Not security definer on purpose: current_user is the API role for client writes, and the
-- function owner inside RPCs, the worker, seeds and migrations, which keep their timestamps.
create or replace function public.force_created_at() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('anon', 'authenticated') then
    new.created_at := now();
  end if;
  return new;
end $$;
drop trigger if exists likes_created_at on public.likes;
create trigger likes_created_at before insert or update of created_at on public.likes
  for each row execute function public.force_created_at();
drop trigger if exists comments_created_at on public.comments;
create trigger comments_created_at before insert or update of created_at on public.comments
  for each row execute function public.force_created_at();
drop trigger if exists saves_created_at on public.saves;
create trigger saves_created_at before insert or update of created_at on public.saves
  for each row execute function public.force_created_at();
drop trigger if exists follows_created_at on public.follows;
create trigger follows_created_at before insert or update of created_at on public.follows
  for each row execute function public.force_created_at();
drop trigger if exists shares_created_at on public.shares;
create trigger shares_created_at before insert or update of created_at on public.shares
  for each row execute function public.force_created_at();

-- ===========================================================================
-- 5. Saves and blocks
-- ===========================================================================
-- A save can move between your own collections, nothing else.
revoke update on public.saves from anon, authenticated;
grant update (collection_id) on public.saves to authenticated;
drop policy if exists saves_update on public.saves;
create policy saves_update on public.saves for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and (
    collection_id is null
    or exists (select 1 from public.collections c where c.id = collection_id and c.owner_id = (select auth.uid()))));
drop policy if exists saves_insert on public.saves;
create policy saves_insert on public.saves for insert to authenticated
  with check (user_id = (select auth.uid()) and public.can_i_view_blurb(blurb_id) and (
    collection_id is null
    or exists (select 1 from public.collections c where c.id = collection_id and c.owner_id = (select auth.uid()))));

-- Blocks: re-pointing a block with UPDATE skipped the unfollow trigger. Add or remove only.
drop policy if exists blocks_own on public.blocks;
drop policy if exists blocks_read_own on public.blocks;
drop policy if exists blocks_insert_own on public.blocks;
drop policy if exists blocks_delete_own on public.blocks;
create policy blocks_read_own on public.blocks for select to authenticated using (blocker_id = (select auth.uid()));
create policy blocks_insert_own on public.blocks for insert to authenticated with check (blocker_id = (select auth.uid()));
create policy blocks_delete_own on public.blocks for delete to authenticated using (blocker_id = (select auth.uid()));
revoke update on public.blocks from anon, authenticated;

-- ===========================================================================
-- 8. Replies and comments
-- ===========================================================================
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
    where b.parent_id = p_id
      -- Your own replies show while they're processing, held for review or failed.
      and (b.status = 'ready' or (v_viewer is not null and b.author_id = v_viewer and b.status in ('processing', 'held', 'failed')))
      and public.can_view_blurb(b, v_viewer)
      and (p_after is null or coalesce(b.published_at, b.created_at) > p_after)
    order by ts limit least(greatest(coalesce(p_limit, 30), 1), 100)
  ) s;
  return query select * from public.blurb_cards(v_ids, v_viewer);
end $$;

create or replace function public.get_comments(p_blurb_id uuid, p_limit integer default 50, p_before timestamptz default null, p_viewer uuid default null)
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
      and (p.suspension_reason is distinct from 'age' or p.id = v_viewer)
      and not public.is_blocked_between(c.author_id, v_viewer)
    order by c.created_at desc
    limit least(greatest(coalesce(p_limit, 50), 1), 100);
end $$;

-- ===========================================================================
-- 9. Deleting a comment (author, or the pod's author)
-- ===========================================================================
-- Pod owners can't see other people's comments through RLS (comments_read_own), so a direct
-- DELETE from them matched nothing.
create or replace function public.delete_comment(p_id uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_author uuid;
  v_pod_author uuid;
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  select c.author_id, b.author_id into v_author, v_pod_author
  from public.comments c join public.blurbs b on b.id = c.blurb_id
  where c.id = p_id;
  if v_author is null then
    raise exception 'That comment no longer exists.' using errcode = 'P0002';
  end if;
  if v_uid is distinct from v_author and v_uid is distinct from v_pod_author then
    raise exception 'You can’t delete that comment.' using errcode = '42501';
  end if;
  delete from public.comments where id = p_id;
end $$;

-- ===========================================================================
-- 10. Usernames are screened
-- ===========================================================================
create or replace function public.enqueue_profile_moderation() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') <> 'service_role'
     and (new.handle is distinct from old.handle
          or new.display_name is distinct from old.display_name
          or new.bio is distinct from old.bio
          or (new.avatar_url is not null and new.avatar_url is distinct from old.avatar_url)) then
    insert into public.jobs (type, payload) values ('moderate_profile', jsonb_build_object('profile_id', new.id));
  end if;
  return new;
end $$;
drop trigger if exists profiles_moderate on public.profiles;
create trigger profiles_moderate after update of handle, display_name, bio, avatar_url on public.profiles
  for each row execute function public.enqueue_profile_moderation();

-- Worker: replace a username that failed screening, if it's still the current one. The old name
-- doesn't redirect, and nobody can take it. Returns the new username, or null if nothing changed.
create or replace function public.clear_flagged_handle(p_profile_id uuid, p_handle text) returns text
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  v_old text := lower(trim(coalesce(p_handle, '')));
  v_new text;
  n integer := 0;
begin
  if v_old = '' or not exists (select 1 from public.profiles where id = p_profile_id and handle = v_old::citext) then
    return null;
  end if;
  loop
    v_new := 'user' || substr(md5(p_profile_id::text || ':' || n::text || ':' || clock_timestamp()::text), 1, 8);
    exit when public.handle_problem(v_new, p_profile_id) is null;
    n := n + 1;
    if n > 20 then raise exception 'Could not pick a replacement username.'; end if;
  end loop;
  update public.profiles set handle = v_new where id = p_profile_id;
  delete from public.handle_history where profile_id = p_profile_id and old_handle = v_old::citext;
  insert into public.reserved_handles (handle, reason) values (v_old, 'moderation') on conflict do nothing;
  return v_new;
end $$;

-- ===========================================================================
-- 2 + 11. Job queue and processing failures
-- ===========================================================================
-- A pod that can't be processed: mark it failed (only if it's still processing), tell the author
-- and clean up the raw upload (delete_audio removes the upload and anything processed).
create or replace function public.mark_processing_failed(p_id uuid, p_error text, p_user_reason text default null)
returns boolean language plpgsql volatile security definer set search_path = public as $$
declare v_author uuid;
begin
  if p_id is null then return false; end if;
  update public.blurbs set status = 'failed', processing_error = left(coalesce(p_error, 'Processing failed'), 500)
  where id = p_id and status = 'processing'
  returning author_id into v_author;
  if v_author is null then return false; end if;
  perform public.notify_moderation(v_author,
    'Your pod couldn’t be posted' || coalesce(' (' || nullif(rtrim(trim(p_user_reason), '.'), '') || ')', '')
      || '. Try recording it again.', p_id);
  insert into public.jobs (type, blurb_id) values ('delete_audio', p_id);
  return true;
end $$;

create or replace function public.claim_job(p_worker text, p_types text[] default array['process_audio', 'delete_audio'])
returns setof public.jobs
language plpgsql security definer set search_path = public as $$
declare v_stale public.jobs;
begin
  -- A worker died holding the job on its last allowed attempt: fail it instead of retrying forever.
  for v_stale in
    update public.jobs j set status = 'failed', locked_by = null,
      last_error = left(coalesce(j.last_error || ' | ', '') || 'worker stopped responding on the final attempt', 2000)
    where j.id in (
      select id from public.jobs
      where type = any (p_types) and status = 'running' and locked_at < now() - interval '10 minutes'
        and attempts >= max_attempts
      for update skip locked
    )
    returning j.*
  loop
    if v_stale.type = 'process_audio' then
      perform public.mark_processing_failed(v_stale.blurb_id, 'Processing timed out');
    end if;
  end loop;

  return query
  update public.jobs j set status = 'running', locked_by = p_worker, locked_at = now(), attempts = j.attempts + 1
  where j.id = (
    select id from public.jobs
    where type = any (p_types)
      and ((status = 'queued' and run_after <= now())
        or (status = 'running' and locked_at < now() - interval '10 minutes' and attempts < max_attempts))
    order by run_after, id
    limit 1
    for update skip locked
  )
  returning j.*;
end $$;

-- p_worker: only the worker that holds the job may finish it (a job re-claimed after its worker
-- went quiet belongs to the new worker). Null keeps the old behavior for older workers.
drop function if exists public.complete_job(bigint);
create or replace function public.complete_job(p_id bigint, p_worker text default null) returns void
language sql security definer set search_path = public as $$
  update public.jobs set status = 'done', last_error = null
  where id = p_id and (p_worker is null or (locked_by = p_worker and status = 'running'))
$$;

drop function if exists public.fail_job(bigint, text);
create or replace function public.fail_job(p_id bigint, p_error text, p_worker text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_job public.jobs;
begin
  select * into v_job from public.jobs where id = p_id for update;
  if v_job.id is null then return; end if;
  if p_worker is not null and (v_job.locked_by is distinct from p_worker or v_job.status <> 'running') then return; end if;
  if v_job.attempts >= v_job.max_attempts then
    update public.jobs set status = 'failed', last_error = left(p_error, 2000) where id = p_id;
    if v_job.type = 'process_audio' then
      perform public.mark_processing_failed(v_job.blurb_id, p_error);
    end if;
  else
    update public.jobs set status = 'queued', last_error = left(p_error, 2000), locked_by = null,
      run_after = now() + make_interval(secs => 30 * power(v_job.attempts, 2))
    where id = p_id;
  end if;
end $$;

-- ===========================================================================
-- 12. uploads: owners may overwrite their own files (upload with upsert)
-- ===========================================================================
drop policy if exists uploads_update_own on storage.objects;
create policy uploads_update_own on storage.objects for update to authenticated
  using (bucket_id = 'uploads' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'uploads' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ===========================================================================
-- Privileges
-- ===========================================================================
revoke execute on function public.on_blurb_author_hidden() from public, anon, authenticated;
revoke execute on function public.on_blurb_delete() from public, anon, authenticated;
revoke execute on function public.on_comment_hidden() from public, anon, authenticated;
revoke execute on function public.clean_follow_source() from public, anon, authenticated;
revoke execute on function public.force_created_at() from public, anon, authenticated;
revoke execute on function public.enqueue_profile_moderation() from public, anon, authenticated;

revoke execute on function public.clear_flagged_handle(uuid, text) from public, anon, authenticated;
revoke execute on function public.mark_processing_failed(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.complete_job(bigint, text) from public, anon, authenticated;
revoke execute on function public.fail_job(bigint, text, text) from public, anon, authenticated;
grant execute on function public.clear_flagged_handle(uuid, text) to service_role;
grant execute on function public.mark_processing_failed(uuid, text, text) to service_role;
grant execute on function public.complete_job(bigint, text) to service_role;
grant execute on function public.fail_job(bigint, text, text) to service_role;

revoke execute on function public.delete_comment(uuid) from public, anon;
grant execute on function public.delete_comment(uuid) to authenticated;

-- ===========================================================================
-- Backfills (after the triggers above, so their effects are counted)
-- ===========================================================================
-- 13. Under-16 accounts that passed the old 13+ gate: same block complete_onboarding applies.
update public.profiles p set suspended_until = 'infinity', suspension_reason = 'age'
from public.user_private u
where u.user_id = p.id and u.birthdate is not null and u.age_confirmed_at is not null
  and extract(year from age(current_date, u.birthdate)) < 16
  and p.suspension_reason is distinct from 'age';
update public.blurbs b set author_hidden = true
from public.profiles p
where p.id = b.author_id and p.suspension_reason = 'age' and not b.author_hidden;

-- 6. Unfollowed or mis-credited follows were never subtracted.
update public.follows f set source_blurb_id = null
where f.source_blurb_id is not null and not exists (
  select 1 from public.blurbs b where b.id = f.source_blurb_id and b.author_id = f.followee_id and not b.is_anonymous);

-- Recount the drifted counters once.
update public.blurbs b set
  reply_count = coalesce((select count(*) from public.blurbs r
    where r.parent_id = b.id and r.status = 'ready' and not r.author_hidden), 0),
  comment_count = coalesce((select count(*) from public.comments c where c.blurb_id = b.id and c.hidden_at is null), 0),
  follow_from_count = coalesce((select count(*) from public.follows f where f.source_blurb_id = b.id), 0)
where b.reply_count is distinct from coalesce((select count(*) from public.blurbs r
        where r.parent_id = b.id and r.status = 'ready' and not r.author_hidden), 0)
   or b.comment_count is distinct from coalesce((select count(*) from public.comments c where c.blurb_id = b.id and c.hidden_at is null), 0)
   or b.follow_from_count is distinct from coalesce((select count(*) from public.follows f where f.source_blurb_id = b.id), 0);

-- 14. Comment notifications for comments that are already hidden.
delete from public.notifications n
using public.comments c
where n.type = 'comment' and n.comment_id is null and c.hidden_at is not null
  and n.blurb_id = c.blurb_id and n.actor_id = c.author_id
  and n.created_at between c.created_at - interval '5 seconds' and c.created_at + interval '5 seconds';

-- ===========================================================================
-- Device pairing throttle (Device API): per-IP and per-link attempt kinds
-- ===========================================================================
alter table public.auth_attempts drop constraint auth_attempts_kind_check;
alter table public.auth_attempts add constraint auth_attempts_kind_check
  check (kind in ('signup', 'recovery', 'login', 'wwtb_join', 'wwtb_google', 'device_pair_start', 'device_pair_poll'));
