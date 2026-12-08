-- WWTB: "Delete for me", and notifications (push to installed devices, email).
--
-- Delete, the WhatsApp way: "Delete for everyone" (your own messages; the admin can remove anyone's)
-- leaves a "This message was deleted" line in its place, as before. "Delete for me" hides any
-- message, deleted ones included, from your own view only (wwtb.hidden).
--
-- Notifications: each person picks, in WWTB Settings, push for chat (all / replies to me / off) and
-- board updates, and email for a missed-chat digest and board updates. Push goes to the devices they
-- turned it on for (standard Web Push; the endpoint must be a known browser push service). The worker
-- sends both: 'wwtb_notify' jobs (push) and 'wwtb_email_chat' / 'wwtb_email_board' jobs (email via
-- Resend). Nobody is notified about their own messages, or about chat while they have it open.

-- ------------------------------------------------------------------ tables
create table wwtb.hidden (
  member_id integer not null references wwtb.members (id),
  message_id bigint not null references wwtb.messages (id) on delete cascade,
  created_at timestamptz not null,
  primary key (member_id, message_id)
);
create index wwtb_hidden_message_idx on wwtb.hidden (message_id);

create table wwtb.notify_prefs (
  member_id integer primary key references wwtb.members (id),
  push_chat text not null default 'all' check (push_chat in ('all', 'replies', 'off')),
  push_board boolean not null default true,
  email_chat boolean not null default false,
  email_board boolean not null default true,
  -- The missed-chat digest: when it last went out, and the last message it covered.
  email_chat_sent_at timestamptz,
  email_chat_last_id bigint not null default 0,
  test_at timestamptz,
  updated_at timestamptz not null default now()
);

create table wwtb.push_subs (
  id bigint generated always as identity primary key,
  member_id integer not null references wwtb.members (id),
  -- Only the browsers' own push services, so the worker never posts anywhere else.
  endpoint text not null unique check (char_length(endpoint) <= 1000 and endpoint ~
    '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/[!-~]{8,}$'),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}=*$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{16,32}=*$'),
  label text not null default '' check (char_length(label) <= 80),
  created_at timestamptz not null,
  last_ok_at timestamptz,
  failures integer not null default 0
);
create index wwtb_push_subs_member_idx on wwtb.push_subs (member_id);

-- When someone last had the chat open on screen (the chat polls every few seconds while visible).
create table wwtb.presence (
  member_id integer primary key references wwtb.members (id),
  chat_seen_at timestamptz not null
);

alter table wwtb.hidden enable row level security;
alter table wwtb.notify_prefs enable row level security;
alter table wwtb.push_subs enable row level security;
alter table wwtb.presence enable row level security;
revoke all on wwtb.hidden, wwtb.notify_prefs, wwtb.push_subs, wwtb.presence from public, anon, authenticated;

-- Everyone has settings (the defaults) from the start.
insert into wwtb.notify_prefs (member_id) select id from wwtb.members on conflict do nothing;

create or replace function wwtb.members_prefs() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into wwtb.notify_prefs (member_id) values (new.id) on conflict do nothing;
  return null;
end $$;
create trigger wwtb_members_prefs after insert on wwtb.members for each row execute function wwtb.members_prefs();

-- ------------------------------------------------------------------ chat: deleted / hidden
-- As before, plus whether someone other than the author deleted it (the admin).
create or replace function wwtb.chat_json(msg wwtb.messages) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', msg.id, 'kind', msg.kind, 'member_id', msg.member_id, 'member_name', m.display_name, 'member_hue', m.hue,
    'body', case when msg.deleted_at is null then msg.body else '' end,
    'images', case when msg.deleted_at is null then msg.images else '[]'::jsonb end,
    'reply', (select jsonb_build_object('id', r.id, 'member_name', coalesce(rm.display_name, case r.kind when 'ai' then 'AI summary' else 'WWTB' end),
                'body', case when r.deleted_at is null then wwtb.snippet(r.body, 140) else '' end,
                'images', case when r.deleted_at is null then jsonb_array_length(r.images) else 0 end,
                'deleted', r.deleted_at is not null)
              from wwtb.messages r left join wwtb.members rm on rm.id = r.member_id where r.id = msg.reply_to),
    'topic', (select jsonb_build_object('id', t.id, 'title', t.title, 'week_id', t.week_id) from wwtb.topics t where t.id = msg.topic_id),
    'link', case when msg.link_url is not null and msg.deleted_at is null then jsonb_build_object(
              'url', msg.link_url, 'title', msg.link_title, 'description', msg.link_description,
              'site', msg.link_site, 'status', msg.link_status) end,
    'ai', case when msg.kind = 'ai' then jsonb_build_object('status', msg.ai_status, 'count', msg.ai_count,
              'requested_by', (select display_name from wwtb.members where id = msg.requested_by)) end,
    'reactions', coalesce((select jsonb_agg(jsonb_build_object('emoji', x.emoji, 'member_ids', x.ids) order by x.first)
                 from (select emoji, jsonb_agg(member_id order by created_at) ids, min(created_at) first
                       from wwtb.reactions where message_id = msg.id group by emoji) x), '[]'::jsonb),
    'created_at', msg.created_at, 'edited_at', msg.edited_at, 'deleted', msg.deleted_at is not null,
    'deleted_by_admin', msg.deleted_at is not null and msg.deleted_by is distinct from msg.member_id)
  from (select 1) one left join wwtb.members m on m.id = msg.member_id
$$;

create or replace function wwtb.is_hidden(p_member integer, p_message bigint) returns boolean
language sql stable set search_path = '' as $$
  select p_member is not null and exists (select 1 from wwtb.hidden where member_id = p_member and message_id = p_message)
$$;

create or replace function wwtb.chat_unread_for(p_member integer) returns integer
language sql stable set search_path = '' as $$
  select count(*)::integer from wwtb.messages x
  where x.id > coalesce((select last_read_id from wwtb.reads where member_id = p_member), 0)
    and x.deleted_at is null and x.member_id is distinct from p_member
    and not (x.kind = 'ai' and (x.ai_status is distinct from 'ready' or x.requested_by = p_member))
    and not wwtb.is_hidden(p_member, x.id)
$$;

create or replace function wwtb.chat_page(p_uid uuid, p_before bigint, p_limit integer) returns jsonb
language plpgsql stable set search_path = '' as $$
declare v record; v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100); v_rows jsonb; v_more boolean;
begin
  select * into v from wwtb.viewer(p_uid);
  select coalesce(jsonb_agg(wwtb.chat_json(x) order by x.id), '[]'::jsonb) into v_rows
  from (select * from wwtb.messages
        where (p_before is null or id < p_before) and not wwtb.is_hidden(v.member_id, id)
        order by id desc limit v_limit) x;
  select exists (select 1 from wwtb.messages
                 where id < coalesce(((v_rows -> 0) ->> 'id')::bigint, p_before, 0) and not wwtb.is_hidden(v.member_id, id)) into v_more;
  return jsonb_build_object(
    'now', clock_timestamp(),
    'me', jsonb_build_object('member_id', v.member_id, 'name', coalesce(v.member_name, 'Admin'), 'is_admin', v.is_admin),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', display_name, 'hue', hue) order by id), '[]'::jsonb)
                from wwtb.members where active),
    'messages', v_rows,
    'has_more', v_more,
    'last_read_id', coalesce((select last_read_id from wwtb.reads where member_id = v.member_id), 0),
    'reads', wwtb.chat_reads());
end $$;

-- Now also notes that the caller has the chat open (no chat push meanwhile), and returns the
-- messages they hid lately (from another device), so every open copy drops them.
create or replace function wwtb.chat_updates(p_uid uuid, p_since timestamptz) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare v record; v_now timestamptz := clock_timestamp(); v_from timestamptz;
begin
  select * into v from wwtb.viewer(p_uid);
  v_from := coalesce(p_since, v_now) - interval '15 seconds';
  if v.member_id is not null then
    insert into wwtb.presence (member_id, chat_seen_at) values (v.member_id, v_now)
    on conflict (member_id) do update set chat_seen_at = excluded.chat_seen_at;
  end if;
  return jsonb_build_object(
    'now', v_now,
    'messages', (select coalesce(jsonb_agg(wwtb.chat_json(x) order by x.id), '[]'::jsonb)
                 from (select * from wwtb.messages
                       where updated_at > v_from and not wwtb.is_hidden(v.member_id, id)
                       order by updated_at desc limit 300) x),
    'hidden', (select coalesce(jsonb_agg(message_id order by message_id), '[]'::jsonb)
               from wwtb.hidden where member_id = v.member_id and created_at > v_from),
    'reads', wwtb.chat_reads());
end $$;

-- "Delete for me": any message, from your own view only.
create or replace function wwtb.chat_hide(p_uid uuid, p_message bigint, p_now timestamptz)
returns void language plpgsql set search_path = '' as $$
declare m wwtb.members;
begin
  m := wwtb.require_member(p_uid);
  if not exists (select 1 from wwtb.messages where id = p_message) then perform wwtb.fail('That message is no longer here.'); end if;
  insert into wwtb.hidden (member_id, message_id, created_at) values (m.id, p_message, clock_timestamp())
  on conflict do nothing;
end $$;

-- ------------------------------------------------------------------ queueing notifications
create or replace function wwtb.queue_email_chat(p_member integer, p_now timestamptz) returns void
language plpgsql set search_path = '' as $$
declare v_sent timestamptz;
begin
  if exists (select 1 from public.jobs where type = 'wwtb_email_chat' and status = 'queued'
             and payload ->> 'member_id' = p_member::text) then
    return;
  end if;
  select email_chat_sent_at into v_sent from wwtb.notify_prefs where member_id = p_member;
  -- After 15 minutes away, and at most once every 3 hours.
  insert into public.jobs (type, payload, max_attempts, run_after)
  values ('wwtb_email_chat', jsonb_build_object('member_id', p_member), 3,
          greatest(p_now + interval '15 minutes', coalesce(v_sent + interval '3 hours', p_now)));
end $$;

-- A new chat message: push now (the worker picks who), and line up digests for the people who want them.
create or replace function wwtb.notify_chat(p_message bigint, p_author integer, p_now timestamptz) returns void
language plpgsql set search_path = '' as $$
declare r record;
begin
  if exists (select 1 from wwtb.push_subs s join wwtb.notify_prefs p on p.member_id = s.member_id
             where s.member_id <> p_author and p.push_chat <> 'off') then
    insert into public.jobs (type, payload, max_attempts) values ('wwtb_notify', jsonb_build_object('message_id', p_message), 2);
  end if;
  for r in select p.member_id from wwtb.notify_prefs p join wwtb.members m on m.id = p.member_id
           where p.email_chat and m.active and m.user_id is not null and m.id <> p_author loop
    perform wwtb.queue_email_chat(r.member_id, p_now);
  end loop;
end $$;

-- Board activity in the room: push for all of it; email for a new board and a closed week.
create or replace function wwtb.notify_board(p_message bigint, p_kind text) returns void
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from wwtb.push_subs s join wwtb.notify_prefs p on p.member_id = s.member_id where p.push_board) then
    insert into public.jobs (type, payload, max_attempts) values ('wwtb_notify', jsonb_build_object('message_id', p_message), 2);
  end if;
  if p_kind in ('week_opened', 'week_closed') and exists (
    select 1 from wwtb.notify_prefs p join wwtb.members m on m.id = p.member_id
    where p.email_board and m.active and m.user_id is not null) then
    insert into public.jobs (type, payload, max_attempts)
    values ('wwtb_email_board', jsonb_build_object('message_id', p_message, 'kind', p_kind), 3);
  end if;
end $$;

create or replace function wwtb.chat_send(p_uid uuid, p_body text, p_reply_to bigint, p_topic integer, p_images jsonb, p_now timestamptz)
returns jsonb language plpgsql set search_path = '' as $$
declare
  m wwtb.members;
  v_body text := wwtb.clean_body(p_body);
  v_images jsonb := coalesce(p_images, '[]'::jsonb);
  v_clean jsonb := '[]'::jsonb;
  img jsonb;
  v_path text;
  v_id bigint;
  msg wwtb.messages;
begin
  m := wwtb.require_member(p_uid);
  if char_length(v_body) > 4000 then perform wwtb.fail('Messages can be up to 4,000 characters.'); end if;
  if jsonb_typeof(v_images) <> 'array' then perform wwtb.fail('Photos were not attached correctly.'); end if;
  if jsonb_array_length(v_images) > 4 then perform wwtb.fail('You can attach up to 4 photos.'); end if;
  if v_body = '' and jsonb_array_length(v_images) = 0 then perform wwtb.fail('Write a message first.'); end if;
  for img in select * from jsonb_array_elements(v_images) loop
    v_path := img ->> 'path';
    if v_path is null or v_path !~ ('^' || p_uid::text || '/[0-9a-f-]{36}\.(jpg|png|gif|webp)$') then
      perform wwtb.fail('Photos were not attached correctly.');
    end if;
    if not exists (select 1 from storage.objects where bucket_id = 'wwtb-chat' and name = v_path) then
      perform wwtb.fail('A photo didn''t finish uploading. Try again.');
    end if;
    v_clean := v_clean || jsonb_build_array(jsonb_build_object('path', v_path,
      'w', least(greatest(coalesce((img ->> 'w')::integer, 0), 0), 10000),
      'h', least(greatest(coalesce((img ->> 'h')::integer, 0), 0), 10000)));
  end loop;
  if p_reply_to is not null and not exists (select 1 from wwtb.messages where id = p_reply_to) then
    perform wwtb.fail('That message is no longer here.');
  end if;
  if p_topic is not null and not exists (select 1 from wwtb.topics where id = p_topic and removed_at is null) then
    perform wwtb.fail('That topic is no longer on the board.');
  end if;
  -- A little flood protection: at most 30 messages a minute per person.
  if (select count(*) from wwtb.messages where member_id = m.id and kind = 'text' and created_at > p_now - interval '1 minute') >= 30 then
    perform wwtb.fail('Slow down a little: too many messages in a minute.');
  end if;
  insert into wwtb.messages (kind, member_id, body, reply_to, topic_id, images, created_at)
  values ('text', m.id, v_body, p_reply_to, p_topic, v_clean, p_now) returning id into v_id;
  perform wwtb.chat_set_link(v_id, v_body);
  -- Sending means you've seen everything up to here.
  insert into wwtb.reads (member_id, last_read_id, updated_at) values (m.id, v_id, p_now)
  on conflict (member_id) do update set last_read_id = greatest(wwtb.reads.last_read_id, excluded.last_read_id), updated_at = p_now;
  perform wwtb.notify_chat(v_id, m.id, p_now);
  select * into msg from wwtb.messages where id = v_id;
  return wwtb.chat_json(msg);
end $$;

create or replace function wwtb.chat_post_event() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if new.kind in ('topic_added', 'week_closed', 'week_reopened', 'week_moved') and new.detail <> '' then
    insert into wwtb.messages (kind, member_id, body, topic_id, created_at)
    values ('system', new.actor_member_id,
      left(new.actor_label || ' ' || lower(left(new.detail, 1)) || substr(new.detail, 2), 4000),
      case when new.kind = 'topic_added' then new.topic_id end, new.at)
    returning id into v_id;
    perform wwtb.notify_board(v_id, new.kind);
  end if;
  return null;
end $$;

create or replace function wwtb.chat_post_week() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  insert into wwtb.messages (kind, member_id, body, created_at)
  values ('system', null, 'A new board is open for the show on ' || wwtb.fmt(new.show_at, new.board_tz) || '. Add your topics.',
    coalesce(new.created_at, now()))
  returning id into v_id;
  perform wwtb.notify_board(v_id, 'week_opened');
  return null;
end $$;

-- ------------------------------------------------------------------ settings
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
      'email_chat', coalesce(p.email_chat, false), 'email_board', coalesce(p.email_board, true)),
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
  if exists (select 1 from jsonb_each(p_prefs) e where e.key in ('push_board', 'email_chat', 'email_board') and jsonb_typeof(e.value) <> 'boolean') then
    perform wwtb.fail('Settings were not sent correctly.');
  end if;
  insert into wwtb.notify_prefs (member_id) values (m.id) on conflict do nothing;
  update wwtb.notify_prefs set
    push_chat = coalesce(v_chat, push_chat),
    push_board = coalesce((p_prefs ->> 'push_board')::boolean, push_board),
    email_chat = coalesce((p_prefs ->> 'email_chat')::boolean, email_chat),
    -- Turning the digest on starts from now, not from the whole history.
    email_chat_last_id = case when (p_prefs ->> 'email_chat')::boolean and not email_chat
                           then coalesce((select max(id) from wwtb.messages), 0) else email_chat_last_id end,
    email_board = coalesce((p_prefs ->> 'email_board')::boolean, email_board),
    updated_at = p_now
  where member_id = m.id;
  return wwtb.notify_settings(p_uid);
end $$;

create or replace function wwtb.push_subscribe(p_uid uuid, p_endpoint text, p_p256dh text, p_auth text, p_label text, p_now timestamptz)
returns bigint language plpgsql set search_path = '' as $$
declare m wwtb.members; v_id bigint; v_endpoint text := btrim(coalesce(p_endpoint, ''));
begin
  m := wwtb.require_member(p_uid);
  if char_length(v_endpoint) > 1000 or v_endpoint !~
    '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/[!-~]{8,}$' then
    perform wwtb.fail('This browser''s push service isn''t supported.');
  end if;
  if coalesce(p_p256dh, '') !~ '^[A-Za-z0-9_-]{80,100}=*$' or coalesce(p_auth, '') !~ '^[A-Za-z0-9_-]{16,32}=*$' then
    perform wwtb.fail('This browser gave an unusable push key.');
  end if;
  if (select count(*) from wwtb.push_subs where member_id = m.id and endpoint <> v_endpoint) >= 10 then
    perform wwtb.fail('That''s 10 devices. Remove one in the list first.');
  end if;
  insert into wwtb.push_subs (member_id, endpoint, p256dh, auth, label, created_at)
  values (m.id, v_endpoint, p_p256dh, p_auth, left(btrim(coalesce(p_label, '')), 80), p_now)
  on conflict (endpoint) do update set member_id = excluded.member_id, p256dh = excluded.p256dh, auth = excluded.auth,
    label = excluded.label, failures = 0
  returning id into v_id;
  return v_id;
end $$;

create or replace function wwtb.push_unsubscribe(p_uid uuid, p_endpoint text, p_id bigint)
returns void language plpgsql set search_path = '' as $$
declare m wwtb.members;
begin
  m := wwtb.require_member(p_uid);
  delete from wwtb.push_subs where member_id = m.id and (endpoint = p_endpoint or id = p_id);
end $$;

-- A test notification to every device the caller turned push on for.
create or replace function wwtb.push_test(p_uid uuid, p_now timestamptz)
returns integer language plpgsql set search_path = '' as $$
declare m wwtb.members; v_n integer;
begin
  m := wwtb.require_member(p_uid);
  select count(*) into v_n from wwtb.push_subs where member_id = m.id;
  if v_n = 0 then perform wwtb.fail('Turn on notifications on this device first.'); end if;
  if exists (select 1 from wwtb.notify_prefs where member_id = m.id and test_at > p_now - interval '10 seconds') then
    perform wwtb.fail('A test is on its way. Give it a few seconds.');
  end if;
  update wwtb.notify_prefs set test_at = p_now where member_id = m.id;
  insert into public.jobs (type, payload, max_attempts) values ('wwtb_notify', jsonb_build_object('test_member_id', m.id), 1);
  return v_n;
end $$;

-- ------------------------------------------------------------------ worker
-- What to push and to which devices. Null when there's nothing to send.
create or replace function public.wwtb_worker_notify_input(p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare msg wwtb.messages; v_test integer := (p_payload ->> 'test_member_id')::integer; v_author text; v_reply_author integer;
  v_title text; v_body text; v_url text; v_tag text; v_subs jsonb;
begin
  if v_test is not null then
    select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth,
             'unread', wwtb.chat_unread_for(s.member_id))), '[]'::jsonb)
      into v_subs from wwtb.push_subs s where s.member_id = v_test;
    return jsonb_build_object('title', 'WWTB', 'body', 'Notifications are on for this device.', 'url', '/settings',
      'tag', 'wwtb-test', 'subs', v_subs);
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
  end if;
  if jsonb_array_length(v_subs) = 0 then return null; end if;
  return jsonb_build_object('title', v_title, 'body', v_body, 'url', v_url, 'tag', v_tag, 'subs', v_subs);
end $$;

-- Delivered devices are marked; ones the push service says are gone are removed; ones that keep
-- failing are dropped after 5 tries.
create or replace function public.wwtb_worker_push_result(p_ok bigint[], p_gone bigint[], p_failed bigint[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update wwtb.push_subs set last_ok_at = now(), failures = 0 where id = any (coalesce(p_ok, '{}'));
  delete from wwtb.push_subs where id = any (coalesce(p_gone, '{}'));
  update wwtb.push_subs set failures = failures + 1 where id = any (coalesce(p_failed, '{}'));
  delete from wwtb.push_subs where failures >= 5;
end $$;

-- The missed-chat digest for one person: what they haven't read (and haven't been emailed about).
create or replace function public.wwtb_worker_email_chat_input(p_member integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p wwtb.notify_prefs; m wwtb.members; v_email text; v_from bigint; v_count integer; v_last bigint; v_rows jsonb;
begin
  select * into p from wwtb.notify_prefs where member_id = p_member;
  select * into m from wwtb.members where id = p_member;
  if p.member_id is null or not p.email_chat or m.id is null or not m.active or m.user_id is null then return null; end if;
  select email into v_email from auth.users where id = m.user_id;
  if v_email is null then return null; end if;
  if p.email_chat_sent_at > now() - interval '3 hours' + interval '1 minute' then
    perform wwtb.queue_email_chat(p_member, now());
    return null;
  end if;
  v_from := greatest(coalesce((select last_read_id from wwtb.reads where member_id = p_member), 0), p.email_chat_last_id);
  select count(*), max(id) into v_count, v_last from wwtb.messages x
  where x.id > v_from and x.deleted_at is null and x.kind = 'text' and x.member_id is distinct from p_member
    and not wwtb.is_hidden(p_member, x.id);
  if v_count = 0 then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object('from', y.name, 'body', y.body, 'at', y.created_at) order by y.id), '[]'::jsonb) into v_rows
  from (select x.id, coalesce(a.display_name, 'Someone') name, x.created_at,
               case when x.body <> '' then wwtb.snippet(x.body, 240) else '📷 Photo' end body
        from wwtb.messages x left join wwtb.members a on a.id = x.member_id
        where x.id > v_from and x.deleted_at is null and x.kind = 'text' and x.member_id is distinct from p_member
          and not wwtb.is_hidden(p_member, x.id)
        order by x.id desc limit 8) y;
  return jsonb_build_object('email', v_email, 'name', m.display_name, 'count', v_count, 'last_id', v_last, 'messages', v_rows);
end $$;

create or replace function public.wwtb_worker_email_chat_done(p_member integer, p_last_id bigint) returns void
language sql security definer set search_path = '' as $$
  update wwtb.notify_prefs set email_chat_sent_at = now(), email_chat_last_id = greatest(email_chat_last_id, coalesce(p_last_id, 0))
  where member_id = p_member
$$;

-- Board emails: a new board, or the week closed. Everyone who wants them, except whoever did it.
create or replace function public.wwtb_worker_email_board_input(p_message bigint, p_kind text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare msg wwtb.messages; v_to jsonb;
begin
  select * into msg from wwtb.messages where id = p_message and kind = 'system';
  if msg.id is null or msg.deleted_at is not null then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object('email', u.email, 'name', m.display_name) order by m.id), '[]'::jsonb) into v_to
  from wwtb.members m
  join wwtb.notify_prefs p on p.member_id = m.id and p.email_board
  join auth.users u on u.id = m.user_id and u.email is not null
  where m.active and m.id is distinct from msg.member_id;
  if jsonb_array_length(v_to) = 0 then return null; end if;
  return jsonb_build_object(
    'subject', case p_kind when 'week_opened' then 'WWTB: a new board is open' else 'WWTB: this week’s board is closed' end,
    'body', msg.body,
    'url', case p_kind when 'week_opened' then '/' else '/rundown' end,
    'recipients', v_to);
end $$;

-- ------------------------------------------------------------------ API wrappers (signed-in callers)
create or replace function public.wwtb_chat_updates(p_since timestamptz) returns jsonb
language sql volatile security definer set search_path = '' as $$ select wwtb.chat_updates(auth.uid(), p_since) $$;
create or replace function public.wwtb_chat_hide(p_message bigint) returns void
language sql security definer set search_path = '' as $$ select wwtb.chat_hide(auth.uid(), p_message, now()) $$;
create or replace function public.wwtb_notify_settings() returns jsonb
language sql stable security definer set search_path = '' as $$ select wwtb.notify_settings(auth.uid()) $$;
create or replace function public.wwtb_notify_update(p_prefs jsonb) returns jsonb
language sql security definer set search_path = '' as $$ select wwtb.notify_update(auth.uid(), p_prefs, now()) $$;
create or replace function public.wwtb_push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_label text) returns bigint
language sql security definer set search_path = '' as $$ select wwtb.push_subscribe(auth.uid(), p_endpoint, p_p256dh, p_auth, p_label, now()) $$;
create or replace function public.wwtb_push_unsubscribe(p_endpoint text default null, p_id bigint default null) returns void
language sql security definer set search_path = '' as $$ select wwtb.push_unsubscribe(auth.uid(), p_endpoint, p_id) $$;
create or replace function public.wwtb_push_test() returns integer
language sql security definer set search_path = '' as $$ select wwtb.push_test(auth.uid(), now()) $$;

-- ------------------------------------------------------------------ grants
revoke execute on all functions in schema wwtb from public, anon, authenticated;

do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and (p.proname in ('wwtb_chat_updates', 'wwtb_chat_hide', 'wwtb_notify_settings', 'wwtb_notify_update',
                                                  'wwtb_push_subscribe', 'wwtb_push_unsubscribe', 'wwtb_push_test')
                                    or p.proname in ('wwtb_worker_notify_input', 'wwtb_worker_push_result', 'wwtb_worker_email_chat_input',
                                                     'wwtb_worker_email_chat_done', 'wwtb_worker_email_board_input'))
  loop
    execute format('revoke execute on function %s from public, anon, authenticated, service_role', r.sig);
    if r.proname like 'wwtb\_worker\_%' then
      execute format('grant execute on function %s to service_role', r.sig);
    else
      execute format('grant execute on function %s to authenticated', r.sig);
    end if;
  end loop;
end $$;
