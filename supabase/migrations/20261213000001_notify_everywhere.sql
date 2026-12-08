-- Poddn notifications on every surface, not only the phone app.
--
-- 1. Browser push on poddn.com (standard Web Push, the same VAPID key pair as WWTB): people turn it
--    on in Settings on each browser or installed web app. The worker's push sender, which already
--    claims notifications for the phone app, now also hands it these browser devices.
-- 2. Email: a short digest of activity someone hasn't seen. A notification waits 30 minutes (if it
--    is read in the app or on the site by then, no email), and one person gets at most one digest
--    every 6 hours. Per-kind choices live in settings.email, like settings.push. Every email has a
--    one-click unsubscribe link (signed by the web app; see apps/web/lib/email/unsubscribe.ts).

-- ------------------------------------------------------------------ browser push devices
create table public.web_push_subs (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- Only the browsers' own push services, so the worker never posts anywhere else (as wwtb.push_subs).
  endpoint text not null unique check (char_length(endpoint) <= 1000 and endpoint ~
    '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/[!-~]{8,}$'),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}=*$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{16,32}=*$'),
  label text not null default '' check (char_length(label) <= 80),
  created_at timestamptz not null default now(),
  last_ok_at timestamptz,
  failures integer not null default 0
);
create index web_push_subs_user_idx on public.web_push_subs (user_id);
alter table public.web_push_subs enable row level security;
revoke all on public.web_push_subs from public, anon, authenticated;

-- Turn on push for this browser. The same browser signed in to another account moves to this one.
-- At most 10 browsers per person; the oldest goes first.
create or replace function public.web_push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_label text default '')
returns void
language plpgsql volatile security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  insert into public.web_push_subs (user_id, endpoint, p256dh, auth, label)
  values (v_uid, p_endpoint, p_p256dh, p_auth, left(coalesce(p_label, ''), 80))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, label = excluded.label,
        failures = 0, created_at = case when web_push_subs.user_id = excluded.user_id then web_push_subs.created_at else now() end;
  delete from public.web_push_subs
  where user_id = v_uid and id not in (
    select id from public.web_push_subs where user_id = v_uid order by created_at desc, id desc limit 10);
exception when check_violation then
  raise exception 'This browser''s push address isn''t supported.' using errcode = '22023';
end $$;

create or replace function public.web_push_unsubscribe(p_endpoint text) returns void
language sql volatile security definer set search_path = public as $$
  delete from public.web_push_subs where user_id = auth.uid() and endpoint = p_endpoint;
$$;

-- A test notification to every device this person has (phone app and browsers), from Settings.
-- At most one a minute. The push sender sends it like any other and it never shows in the inbox.
create table public.push_tests (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  pushed_at timestamptz
);
create index push_tests_pending_idx on public.push_tests (created_at) where pushed_at is null;
alter table public.push_tests enable row level security;
revoke all on public.push_tests from public, anon, authenticated;

create or replace function public.push_test() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if exists (select 1 from public.push_tests where user_id = v_uid and created_at > now() - interval '1 minute') then
    raise exception 'A test is on its way. Try again in a minute.' using errcode = '22023';
  end if;
  insert into public.push_tests (user_id) values (v_uid);
  delete from public.push_tests where created_at < now() - interval '1 day';
  return jsonb_build_object(
    'app_devices', (select count(*) from public.push_tokens where user_id = v_uid),
    'browsers', (select count(*) from public.web_push_subs where user_id = v_uid));
end $$;

-- ------------------------------------------------------------------ settings: email choices
-- Email defaults: what people hear back on, never likes.
create or replace function public.default_email_prefs() returns jsonb
language sql immutable set search_path = public as $$
  select '{"replies": true, "comments": true, "follows": true, "likes": false, "moderation": true}'::jsonb
$$;

create or replace function public.get_my_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
      'narrator', false, 'earcons', true, 'autoplay', true, 'playback_rate', 1,
      'hands_free_voice', true, 'prefer_bluetooth_mic', true)
    || coalesce(s.settings - 'push' - 'email', '{}'::jsonb)
    || jsonb_build_object(
      'push', jsonb_build_object('replies', true, 'comments', true, 'follows', true, 'likes', false, 'moderation', true)
        || coalesce(s.settings -> 'push', '{}'::jsonb),
      'email', public.default_email_prefs() || coalesce(s.settings -> 'email', '{}'::jsonb))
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
  v_email jsonb;
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into v_clean
  from jsonb_each(coalesce(p_patch, '{}'::jsonb))
  where (key in ('narrator', 'earcons', 'autoplay', 'hands_free_voice', 'prefer_bluetooth_mic', 'care_notice_seen') and jsonb_typeof(value) = 'boolean')
     or (key = 'playback_rate' and jsonb_typeof(value) = 'number' and (value #>> '{}')::numeric between 0.5 and 3);
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into v_push
  from jsonb_each(case when jsonb_typeof(p_patch -> 'push') = 'object' then p_patch -> 'push' else '{}'::jsonb end)
  where key in ('replies', 'comments', 'follows', 'likes', 'moderation') and jsonb_typeof(value) = 'boolean';
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into v_email
  from jsonb_each(case when jsonb_typeof(p_patch -> 'email') = 'object' then p_patch -> 'email' else '{}'::jsonb end)
  where key in ('replies', 'comments', 'follows', 'likes', 'moderation') and jsonb_typeof(value) = 'boolean';
  insert into public.user_settings (user_id) values (v_uid) on conflict (user_id) do nothing;
  update public.user_settings set
    settings = (coalesce(settings, '{}'::jsonb) || v_clean)
      || jsonb_build_object('push', coalesce(settings -> 'push', '{}'::jsonb) || v_push)
      || jsonb_build_object('email', coalesce(settings -> 'email', '{}'::jsonb) || v_email),
    updated_at = now()
  where user_id = v_uid;
  return public.get_my_settings();
end $$;

-- The kind of notification, as the settings name it.
create or replace function public.notification_category(p_type text) returns text
language sql immutable set search_path = public as $$
  select case p_type
    when 'reply' then 'replies' when 'duet' then 'replies' when 'mention' then 'replies'
    when 'comment' then 'comments' when 'follow' then 'follows' when 'like' then 'likes'
    else 'moderation' end
$$;

-- ------------------------------------------------------------------ push: phone app and browsers
-- As before (20261203000002), plus each person's browsers ('web') and the actor's handle (for the
-- link a browser notification opens), plus test pushes from Settings.
create or replace function public.claim_push_batch(p_limit integer default 100) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v jsonb; v_tests jsonb;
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
    select c.*, public.notification_category(c.type::text) as category from claimed c
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'notification_id', e.id, 'user_id', e.user_id, 'type', e.type, 'message', e.message,
      'actor_name', case when a.id is null then null else coalesce(nullif(a.display_name, ''), '@' || a.handle) end,
      'actor_handle', a.handle,
      'blurb_id', e.blurb_id, 'blurb_title', b.title,
      'tokens', (select jsonb_agg(t.token order by t.updated_at desc) from public.push_tokens t where t.user_id = e.user_id),
      'web', (select jsonb_agg(jsonb_build_object('id', w.id, 'endpoint', w.endpoint, 'p256dh', w.p256dh, 'auth', w.auth) order by w.id)
              from public.web_push_subs w where w.user_id = e.user_id)
    ) order by e.created_at), '[]'::jsonb)
  into v
  from enriched e
  left join public.profiles a on a.id = e.actor_id
  left join public.blurbs b on b.id = e.blurb_id
  left join public.user_settings s on s.user_id = e.user_id
  where (exists (select 1 from public.push_tokens t where t.user_id = e.user_id)
         or exists (select 1 from public.web_push_subs w where w.user_id = e.user_id))
    and coalesce((s.settings -> 'push' ->> e.category)::boolean, e.category <> 'likes');

  with tests as (
    update public.push_tests t set pushed_at = now()
    where t.id in (select id from public.push_tests where pushed_at is null and created_at > now() - interval '10 minutes'
                   order by created_at limit 50 for update skip locked)
    returning t.id, t.user_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'notification_id', null, 'user_id', t.user_id, 'type', 'test', 'message', null, 'actor_name', null, 'actor_handle', null,
      'blurb_id', null, 'blurb_title', null,
      'tokens', (select jsonb_agg(x.token order by x.updated_at desc) from public.push_tokens x where x.user_id = t.user_id),
      'web', (select jsonb_agg(jsonb_build_object('id', w.id, 'endpoint', w.endpoint, 'p256dh', w.p256dh, 'auth', w.auth) order by w.id)
              from public.web_push_subs w where w.user_id = t.user_id))), '[]'::jsonb)
  into v_tests
  from tests t;

  return v || v_tests;
end $$;

-- What happened to each browser push: delivered, gone (unsubscribed or the site data was cleared:
-- forget it) or failed (keep it; after 10 failures in a row, forget it).
create or replace function public.web_push_result(p_ok bigint[], p_gone bigint[], p_failed bigint[]) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  update public.web_push_subs set last_ok_at = now(), failures = 0 where id = any(coalesce(p_ok, '{}'));
  delete from public.web_push_subs where id = any(coalesce(p_gone, '{}'));
  update public.web_push_subs set failures = failures + 1 where id = any(coalesce(p_failed, '{}'));
  delete from public.web_push_subs where failures >= 10;
end $$;

-- ------------------------------------------------------------------ email digests
alter table public.notifications add column if not exists emailed_at timestamptz;
-- Digests start with what happens from now on, not a backlog nobody expected an email about.
update public.notifications set emailed_at = now() where emailed_at is null;
create index if not exists notifications_unemailed_idx on public.notifications (created_at)
  where emailed_at is null and read_at is null;

create table public.email_digests (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  last_sent_at timestamptz not null
);
alter table public.email_digests enable row level security;
revoke all on public.email_digests from public, anon, authenticated;

-- For the worker: the people due a digest, with up to 8 of their unseen notifications each, and
-- marks those notifications emailed. Due: an unread notification of a kind they get by email, at
-- least p_wait old and at most 3 days old, an address that's confirmed, an account in good
-- standing, and no digest in the last p_gap. Everything else pending for them is marked too, so
-- the next digest only has news.
create or replace function public.claim_email_digests(
  p_limit integer default 50, p_wait interval default interval '30 minutes', p_gap interval default interval '6 hours'
) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v jsonb := '[]'::jsonb; r record; v_items jsonb; v_count integer;
begin
  -- One claimer at a time (more replicas just wait their turn and find nothing new).
  perform pg_advisory_xact_lock(hashtext('public.claim_email_digests'));

  -- Old or already-read ones never go out: mark them so the pending index stays small.
  update public.notifications set emailed_at = now()
  where emailed_at is null and read_at is null and created_at <= now() - interval '3 days';

  for r in
    select n.user_id, u.email, p.handle, coalesce(nullif(p.display_name, ''), '@' || p.handle) as name
    from public.notifications n
    join public.profiles p on p.id = n.user_id
    join auth.users u on u.id = n.user_id
    left join public.user_settings s on s.user_id = n.user_id
    left join public.email_digests d on d.user_id = n.user_id
    where n.emailed_at is null and n.read_at is null
      and n.created_at <= now() - p_wait and n.created_at > now() - interval '3 days'
      and coalesce((s.settings -> 'email' ->> public.notification_category(n.type::text))::boolean,
                   (public.default_email_prefs() ->> public.notification_category(n.type::text))::boolean)
      and u.email is not null and u.email <> '' and u.email_confirmed_at is not null
      and p.banned_at is null
      and (d.last_sent_at is null or d.last_sent_at <= now() - p_gap)
    group by n.user_id, u.email, p.handle, p.display_name
    order by min(n.created_at)
    limit least(greatest(coalesce(p_limit, 50), 1), 200)
  loop
    with mine as (
      select n.* from public.notifications n
      left join public.user_settings s on s.user_id = n.user_id
      where n.user_id = r.user_id and n.emailed_at is null and n.read_at is null
        and n.created_at > now() - interval '3 days'
        and coalesce((s.settings -> 'email' ->> public.notification_category(n.type::text))::boolean,
                     (public.default_email_prefs() ->> public.notification_category(n.type::text))::boolean)
    )
    select count(*)::integer,
      coalesce(jsonb_agg(x.item order by x.created_at desc) filter (where x.rn <= 8), '[]'::jsonb)
    into v_count, v_items
    from (
      select m.created_at, row_number() over (order by m.created_at desc) as rn,
        jsonb_build_object('type', m.type, 'message', m.message, 'created_at', m.created_at,
          'actor_name', case when a.id is null then null else coalesce(nullif(a.display_name, ''), '@' || a.handle) end,
          'actor_handle', a.handle, 'blurb_id', m.blurb_id, 'blurb_title', b.title) as item
      from mine m
      left join public.profiles a on a.id = m.actor_id
      left join public.blurbs b on b.id = m.blurb_id
    ) x;

    update public.notifications set emailed_at = now()
    where user_id = r.user_id and emailed_at is null and read_at is null;
    insert into public.email_digests (user_id, last_sent_at) values (r.user_id, now())
    on conflict (user_id) do update set last_sent_at = excluded.last_sent_at;

    if v_count > 0 then
      v := v || jsonb_build_array(jsonb_build_object(
        'user_id', r.user_id, 'email', lower(r.email), 'handle', r.handle, 'name', r.name,
        'count', v_count, 'items', v_items));
    end if;
  end loop;
  return v;
end $$;

-- One-click unsubscribe from the email footer (the web app checks the signed link first).
create or replace function public.email_unsubscribe(p_user uuid) returns boolean
language plpgsql volatile security definer set search_path = public as $$
begin
  if not exists (select 1 from public.profiles where id = p_user) then return false; end if;
  insert into public.user_settings (user_id) values (p_user) on conflict (user_id) do nothing;
  update public.user_settings
  set settings = coalesce(settings, '{}'::jsonb) || jsonb_build_object('email',
        '{"replies": false, "comments": false, "follows": false, "likes": false, "moderation": false}'::jsonb),
      updated_at = now()
  where user_id = p_user;
  return true;
end $$;

-- ------------------------------------------------------------------ who may call what
revoke execute on function public.web_push_subscribe(text, text, text, text) from public, anon;
revoke execute on function public.web_push_unsubscribe(text) from public, anon;
revoke execute on function public.push_test() from public, anon;
grant execute on function public.web_push_subscribe(text, text, text, text) to authenticated;
grant execute on function public.web_push_unsubscribe(text) to authenticated;
grant execute on function public.push_test() to authenticated;

revoke execute on function public.get_my_settings() from public, anon;
revoke execute on function public.update_my_settings(jsonb) from public, anon;
grant execute on function public.get_my_settings() to authenticated;
grant execute on function public.update_my_settings(jsonb) to authenticated;

revoke execute on function public.claim_push_batch(integer) from public, anon, authenticated;
revoke execute on function public.web_push_result(bigint[], bigint[], bigint[]) from public, anon, authenticated;
revoke execute on function public.claim_email_digests(integer, interval, interval) from public, anon, authenticated;
revoke execute on function public.email_unsubscribe(uuid) from public, anon, authenticated;
grant execute on function public.claim_push_batch(integer) to service_role;
grant execute on function public.web_push_result(bigint[], bigint[], bigint[]) to service_role;
grant execute on function public.claim_email_digests(integer, interval, interval) to service_role;
grant execute on function public.email_unsubscribe(uuid) to service_role;
