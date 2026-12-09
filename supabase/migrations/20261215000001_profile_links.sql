-- "Find me elsewhere": a website and social links on a profile, so someone who loved a pod can
-- follow that person elsewhere.
--
-- Design: two columns on profiles, not a links table.
--   website text    one canonical https URL
--   socials jsonb   {"instagram": "https://www.instagram.com/maya.talks", ...}: one canonical
--                   https URL per known place, at most 6
-- A profile has at most one of each, they're always read and written with the rest of the profile
-- (one row, one request, no extra policies), and the existing profile machinery covers them as it
-- does the bio: own-row RLS, column grants, automatic screening, reports, "clear profile".
--
-- The database is the authority on what a link may be. Each social has to be exactly that site's
-- profile URL (an "Instagram" link can only go to instagram.com); the website and the podcast link
-- can be any public https address: a real hostname, no IPs, ports, logins, spaces or link
-- shorteners. Nothing but https:// can be stored, so javascript:, data: and friends never reach a
-- page. The same patterns live in packages/core/src/links.ts (LINK_PATTERNS), which turns what
-- people type into these canonical forms; apps/web/test/profile-links.test.tsx keeps the two in step.

-- 1. What a link may be ------------------------------------------------------------------------
create or replace function public.profile_web_url_ok(p_url text) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select p_url is not null
    and char_length(p_url) <= 200
    and p_url ~ '^https://([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?[.])+[a-z][a-z0-9-]{0,61}[a-z0-9]([/?#][!#-;=?-~]*)?$'
    and p_url !~ '^https://(www[.])?(bit[.]ly|t[.]co|tinyurl[.]com|goo[.]gl|ow[.]ly|is[.]gd|buff[.]ly|cutt[.]ly|rebrand[.]ly|shorturl[.]at|tiny[.]cc|rb[.]gy|t[.]ly|lnkd[.]in)([/?#]|$)'
$$;

create or replace function public.profile_social_url_ok(p_key text, p_url text) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select p_url is not null and char_length(p_url) <= 200 and coalesce(case p_key
    when 'instagram' then p_url ~ '^https://www[.]instagram[.]com/[A-Za-z0-9._]{1,30}$'
    when 'tiktok' then p_url ~ '^https://www[.]tiktok[.]com/@[A-Za-z0-9._]{2,24}$'
    when 'youtube' then p_url ~ '^https://www[.]youtube[.]com/(@[A-Za-z0-9._-]{3,30}|channel/UC[A-Za-z0-9_-]{22}|(c|user)/[A-Za-z0-9._-]{1,100})$'
    when 'facebook' then p_url ~ '^https://www[.]facebook[.]com/([A-Za-z0-9.-]{1,50}|profile[.]php[?]id=[0-9]{1,20}|groups/[A-Za-z0-9.-]{1,100}|people/[A-Za-z0-9%.-]{1,100}/[0-9]{1,20})$'
    when 'x' then p_url ~ '^https://x[.]com/[A-Za-z0-9_]{1,15}$'
    when 'threads' then p_url ~ '^https://www[.]threads[.]com/@[A-Za-z0-9._]{1,30}$'
    when 'linkedin' then p_url ~ '^https://www[.]linkedin[.]com/(in|company)/[A-Za-z0-9_%-]{1,100}$'
    when 'pinterest' then p_url ~ '^https://www[.]pinterest[.]com/[A-Za-z0-9_]{1,30}$'
    when 'substack' then p_url ~ '^https://([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?[.]substack[.]com|substack[.]com/@[A-Za-z0-9_-]{1,50})$'
    when 'podcast' then public.profile_web_url_ok(p_url)
  end, false)
$$;

-- An object of known places, each a text value that passes its pattern; at most 6 of them.
create or replace function public.profile_socials_ok(p_socials jsonb) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select p_socials is not null
    and jsonb_typeof(p_socials) = 'object'
    and (select count(*) <= 6
           and coalesce(bool_and(jsonb_typeof(e.value) = 'string'
                 and public.profile_social_url_ok(e.key, e.value #>> '{}')), true)
         from jsonb_each(case when jsonb_typeof(p_socials) = 'object' then p_socials else '{}'::jsonb end) e)
$$;

-- 2. Columns -----------------------------------------------------------------------------------
alter table public.profiles
  add column website text,
  add column socials jsonb not null default '{}'::jsonb,
  add constraint profiles_website_ok check (website is null or public.profile_web_url_ok(website)),
  add constraint profiles_socials_ok check (public.profile_socials_ok(socials));

-- People edit their own (RLS: profiles_update_own). Reads go through get_profile, like the rest
-- of a profile, so there is no column SELECT grant: the REST API can't be used to harvest links.
grant update (website, socials) on public.profiles to authenticated;

-- 3. Profiles carry their links ------------------------------------------------------------------
-- get_profile: otherwise identical to 20261203000002_safety_functions.sql. (Deleted, banned and
-- under-age accounts already return nothing, so their links disappear with them.)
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
    'website', p.website, 'socials', p.socials,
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

-- 4. Links are screened like the bio -------------------------------------------------------------
-- Changing them queues the same moderate_profile job; "links": true tells the worker to read them
-- (a worker from before this migration never sees the flag, and never asks for the columns).
-- Otherwise identical to 20261208000001_audit_fixes.sql.
create or replace function public.enqueue_profile_moderation() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_links boolean := (new.website is not null and new.website is distinct from old.website)
    or (new.socials <> '{}'::jsonb and new.socials is distinct from old.socials);
begin
  if coalesce(auth.role(), '') <> 'service_role'
     and (new.handle is distinct from old.handle
          or new.display_name is distinct from old.display_name
          or new.bio is distinct from old.bio
          or (new.avatar_url is not null and new.avatar_url is distinct from old.avatar_url)
          or v_links) then
    insert into public.jobs (type, payload)
    values ('moderate_profile', jsonb_build_object('profile_id', new.id)
      || case when v_links then '{"links": true}'::jsonb else '{}'::jsonb end);
  end if;
  return new;
end $$;
drop trigger if exists profiles_moderate on public.profiles;
create trigger profiles_moderate after update of handle, display_name, bio, avatar_url, website, socials on public.profiles
  for each row execute function public.enqueue_profile_moderation();
revoke execute on function public.enqueue_profile_moderation() from public, anon, authenticated;

-- 5. Moderators see a reported profile's links, and "clear profile" removes them ------------------
-- mod_target_json / mod_user: otherwise identical to 20261203000002_safety_functions.sql.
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
        'bio', p.bio, 'avatar_url', p.avatar_url, 'website', p.website, 'socials', p.socials)
      from public.profiles p where p.id = p_target_id)
  end
$$;

create or replace function public.mod_user(p_profile_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  perform public.require_moderator();
  select jsonb_build_object(
    'profile', public.mod_subject_json(p.id) || jsonb_build_object('bio', p.bio, 'avatar_url', p.avatar_url,
      'website', p.website, 'socials', p.socials,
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

-- mod_act: otherwise identical to 20261208000001_audit_fixes.sql.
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
    update public.profiles set bio = null, website = null, socials = '{}'::jsonb, display_name = handle::text, avatar_url = null,
      strikes = strikes + 1 where id = v_subject;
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

-- 6. Data export includes them -------------------------------------------------------------------
-- export_my_data: otherwise identical to 20261205000004_parent_categories_and_tags.sql.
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
        'website', p.website, 'socials', p.socials,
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
