-- WWTB in the Poddn app: team members get WWTB notifications on the phones where they use the
-- Poddn app (public.push_tokens, the same devices Poddn already notifies), next to browser push and
-- email. Same choices as browser push (chat: all / replies / off, board updates), plus one switch
-- for the app: notify_prefs.push_app (on by default). Nothing changes for anyone not on the roster.

alter table wwtb.notify_prefs add column if not exists push_app boolean not null default true;

-- Who gets an app notification, with their Poddn app devices. Chat: as for browser push, nobody with
-- the chat open on screen (in the app or a browser) in the last 15 seconds.
create or replace function wwtb.app_targets(p_chat boolean, p_author integer, p_reply_author integer)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'member_id', m.id,
           'tokens', (select jsonb_agg(t.token order by t.updated_at desc) from public.push_tokens t where t.user_id = m.user_id),
           'unread', wwtb.chat_unread_for(m.id)) order by m.id), '[]'::jsonb)
  from wwtb.members m
  join wwtb.notify_prefs p on p.member_id = m.id and p.push_app
  left join wwtb.presence pr on pr.member_id = m.id
  where m.active and m.user_id is not null and m.id is distinct from p_author
    and exists (select 1 from public.push_tokens t where t.user_id = m.user_id)
    and case when p_chat
             then (p.push_chat = 'all' or (p.push_chat = 'replies' and m.id = p_reply_author))
                  and (pr.chat_seen_at is null or pr.chat_seen_at < clock_timestamp() - interval '15 seconds')
             else p.push_board end
$$;

-- Queue a push job when a browser OR a Poddn app would get it.
create or replace function wwtb.notify_chat(p_message bigint, p_author integer, p_now timestamptz) returns void
language plpgsql set search_path = '' as $$
declare r record;
begin
  if exists (select 1 from wwtb.push_subs s join wwtb.notify_prefs p on p.member_id = s.member_id
             where s.member_id <> p_author and p.push_chat <> 'off')
     or exists (select 1 from wwtb.members m join wwtb.notify_prefs p on p.member_id = m.id and p.push_app and p.push_chat <> 'off'
                where m.active and m.id <> p_author and m.user_id is not null
                  and exists (select 1 from public.push_tokens t where t.user_id = m.user_id)) then
    insert into public.jobs (type, payload, max_attempts) values ('wwtb_notify', jsonb_build_object('message_id', p_message), 2);
  end if;
  for r in select p.member_id from wwtb.notify_prefs p join wwtb.members m on m.id = p.member_id
           where p.email_chat and m.active and m.user_id is not null and m.id <> p_author loop
    perform wwtb.queue_email_chat(r.member_id, p_now);
  end loop;
end $$;

create or replace function wwtb.notify_board(p_message bigint, p_kind text) returns void
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from wwtb.push_subs s join wwtb.notify_prefs p on p.member_id = s.member_id where p.push_board)
     or exists (select 1 from wwtb.members m join wwtb.notify_prefs p on p.member_id = m.id and p.push_app and p.push_board
                where m.active and m.user_id is not null
                  and exists (select 1 from public.push_tokens t where t.user_id = m.user_id)) then
    insert into public.jobs (type, payload, max_attempts) values ('wwtb_notify', jsonb_build_object('message_id', p_message), 2);
  end if;
  if p_kind in ('week_opened', 'week_closed') and exists (
    select 1 from wwtb.notify_prefs p join wwtb.members m on m.id = p.member_id
    where p.email_board and m.active and m.user_id is not null) then
    insert into public.jobs (type, payload, max_attempts)
    values ('wwtb_email_board', jsonb_build_object('message_id', p_message, 'kind', p_kind), 3);
  end if;
end $$;

-- What the worker sends: browsers ('subs') and Poddn apps ('apps').
create or replace function public.wwtb_worker_notify_input(p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare msg wwtb.messages; v_test integer := (p_payload ->> 'test_member_id')::integer; v_author text; v_reply_author integer;
  v_title text; v_body text; v_url text; v_tag text; v_subs jsonb; v_apps jsonb;
begin
  if v_test is not null then
    select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth,
             'unread', wwtb.chat_unread_for(s.member_id))), '[]'::jsonb)
      into v_subs from wwtb.push_subs s where s.member_id = v_test;
    select coalesce(jsonb_agg(jsonb_build_object('member_id', m.id,
             'tokens', (select jsonb_agg(t.token order by t.updated_at desc) from public.push_tokens t where t.user_id = m.user_id),
             'unread', wwtb.chat_unread_for(m.id))), '[]'::jsonb)
      into v_apps
    from wwtb.members m join wwtb.notify_prefs p on p.member_id = m.id and p.push_app
    where m.id = v_test and m.active and m.user_id is not null
      and exists (select 1 from public.push_tokens t where t.user_id = m.user_id);
    return jsonb_build_object('title', 'WWTB', 'body', 'Notifications are on for this device.', 'url', '/settings',
      'tag', 'wwtb-test', 'subs', v_subs, 'apps', v_apps);
  end if;

  select * into msg from wwtb.messages where id = (p_payload ->> 'message_id')::bigint;
  if msg.id is null or msg.deleted_at is not null or msg.kind = 'ai' then return null; end if;
  if msg.kind = 'text' then
    select display_name into v_author from wwtb.members where id = msg.member_id;
    select member_id into v_reply_author from wwtb.messages where id = msg.reply_to and kind = 'text';
    v_title := coalesce(v_author, 'WWTB') || case when v_reply_author is not null then ' replied' else '' end;
    v_body := case
      when msg.body <> '' then wwtb.snippet(msg.body, 160)
      when jsonb_array_length(msg.images) > 1 then '📷 ' || jsonb_array_length(msg.images) || ' photos'
      else '📷 Photo' end;
    v_url := '/chat';
    v_tag := 'wwtb-chat';
    select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth,
             'unread', wwtb.chat_unread_for(s.member_id))), '[]'::jsonb)
      into v_subs
    from wwtb.push_subs s
    join wwtb.notify_prefs p on p.member_id = s.member_id
    join wwtb.members m on m.id = s.member_id and m.active
    left join wwtb.presence pr on pr.member_id = s.member_id
    where s.member_id <> msg.member_id
      and (p.push_chat = 'all' or (p.push_chat = 'replies' and s.member_id = v_reply_author))
      and (pr.chat_seen_at is null or pr.chat_seen_at < clock_timestamp() - interval '15 seconds');
    v_apps := wwtb.app_targets(true, msg.member_id, v_reply_author);
  else
    v_title := 'WWTB board';
    v_body := wwtb.snippet(msg.body, 200);
    v_url := '/';
    v_tag := 'wwtb-board-' || msg.id;
    select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth,
             'unread', wwtb.chat_unread_for(s.member_id))), '[]'::jsonb)
      into v_subs
    from wwtb.push_subs s
    join wwtb.notify_prefs p on p.member_id = s.member_id and p.push_board
    join wwtb.members m on m.id = s.member_id and m.active
    where s.member_id is distinct from msg.member_id;
    v_apps := wwtb.app_targets(false, msg.member_id, null);
  end if;
  if jsonb_array_length(v_subs) = 0 and jsonb_array_length(v_apps) = 0 then return null; end if;
  return jsonb_build_object('title', v_title, 'body', v_body, 'url', v_url, 'tag', v_tag, 'subs', v_subs, 'apps', v_apps);
end $$;

-- Phones Expo says are no longer registered: drop them, as the Poddn push sender does.
create or replace function public.wwtb_worker_app_push_gone(p_tokens text[]) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_tokens where token = any (coalesce(p_tokens, '{}'))
$$;

-- Settings: the app switch, and how many phones have the Poddn app signed in.
create or replace function wwtb.notify_settings(p_uid uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare v record; p wwtb.notify_prefs;
begin
  select * into v from wwtb.viewer(p_uid);
  if v.member_id is null then return jsonb_build_object('member', false); end if;
  select * into p from wwtb.notify_prefs where member_id = v.member_id;
  return jsonb_build_object(
    'member', true,
    'email', (select email from auth.users where id = p_uid),
    'prefs', jsonb_build_object(
      'push_chat', coalesce(p.push_chat, 'all'), 'push_board', coalesce(p.push_board, true),
      'email_chat', coalesce(p.email_chat, false), 'email_board', coalesce(p.email_board, true),
      'push_app', coalesce(p.push_app, true)),
    'app_devices', (select count(*) from public.push_tokens where user_id = p_uid),
    'devices', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'label', s.label, 'endpoint', s.endpoint,
                  'created_at', s.created_at, 'last_ok_at', s.last_ok_at) order by s.created_at), '[]'::jsonb)
                from wwtb.push_subs s where s.member_id = v.member_id));
end $$;

create or replace function wwtb.notify_update(p_uid uuid, p_prefs jsonb, p_now timestamptz)
returns jsonb language plpgsql set search_path = '' as $$
declare m wwtb.members; v_chat text;
begin
  m := wwtb.require_member(p_uid);
  if p_prefs is null or jsonb_typeof(p_prefs) <> 'object' then perform wwtb.fail('Nothing to save.'); end if;
  v_chat := p_prefs ->> 'push_chat';
  if v_chat is not null and v_chat not in ('all', 'replies', 'off') then perform wwtb.fail('Pick all, replies or off.'); end if;
  if exists (select 1 from jsonb_each(p_prefs) e where e.key in ('push_board', 'email_chat', 'email_board', 'push_app') and jsonb_typeof(e.value) <> 'boolean') then
    perform wwtb.fail('Settings were not sent correctly.');
  end if;
  insert into wwtb.notify_prefs (member_id) values (m.id) on conflict do nothing;
  update wwtb.notify_prefs set
    push_chat = coalesce(v_chat, push_chat),
    push_board = coalesce((p_prefs ->> 'push_board')::boolean, push_board),
    push_app = coalesce((p_prefs ->> 'push_app')::boolean, push_app),
    email_chat = coalesce((p_prefs ->> 'email_chat')::boolean, email_chat),
    -- Turning the digest on starts from now, not from the whole history.
    email_chat_last_id = case when (p_prefs ->> 'email_chat')::boolean and not email_chat
                           then coalesce((select max(id) from wwtb.messages), 0) else email_chat_last_id end,
    email_board = coalesce((p_prefs ->> 'email_board')::boolean, email_board),
    updated_at = p_now
  where member_id = m.id;
  return wwtb.notify_settings(p_uid);
end $$;

-- A test reaches browsers and, when the app switch is on, the Poddn app.
create or replace function wwtb.push_test(p_uid uuid, p_now timestamptz)
returns integer language plpgsql set search_path = '' as $$
declare m wwtb.members; v_n integer;
begin
  m := wwtb.require_member(p_uid);
  select count(*) into v_n from wwtb.push_subs where member_id = m.id;
  v_n := v_n + (select count(*) from public.push_tokens t
                where t.user_id = p_uid and coalesce((select push_app from wwtb.notify_prefs where member_id = m.id), true));
  if v_n = 0 then perform wwtb.fail('Turn on notifications on this device first.'); end if;
  if exists (select 1 from wwtb.notify_prefs where member_id = m.id and test_at > p_now - interval '10 seconds') then
    perform wwtb.fail('A test is on its way. Give it a few seconds.');
  end if;
  update wwtb.notify_prefs set test_at = p_now where member_id = m.id;
  insert into public.jobs (type, payload, max_attempts) values ('wwtb_notify', jsonb_build_object('test_member_id', m.id), 1);
  return v_n;
end $$;

revoke execute on function wwtb.app_targets(boolean, integer, integer) from public, anon, authenticated;
revoke execute on function public.wwtb_worker_app_push_gone(text[]) from public, anon, authenticated, service_role;
grant execute on function public.wwtb_worker_app_push_gone(text[]) to service_role;
revoke execute on function public.wwtb_worker_notify_input(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.wwtb_worker_notify_input(jsonb) to service_role;
