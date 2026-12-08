-- WWTB team chat: one ongoing room for the roster, history kept.
--
-- Messages (text, up to 4 photos, a reply, an optional topic it's about), emoji reactions, read
-- markers, link previews (written by the worker, 'wwtb_chat_link' jobs) and AI catch-up summaries
-- on request ('wwtb_chat_summary' jobs). Board activity (a topic added, the week closed, reopened
-- or moved, a new board) is posted into the room as system lines.
--
-- Same rules as the rest of WWTB: private tables in the wwtb schema, reached only through
-- security-definer public.wwtb_chat_* functions that check the caller is on the active roster (or
-- is a Poddn admin, who can read). Photos live in the private 'wwtb-chat' bucket; only the team can
-- read them, and a deleted message's photos stop being readable.

-- ------------------------------------------------------------------ tables
create table wwtb.messages (
  id bigint generated always as identity primary key,
  kind text not null default 'text' check (kind in ('text', 'system', 'ai')),
  -- The author (text), the person whose action it reports (system); null for AI summaries.
  member_id integer references wwtb.members (id),
  body text not null default '' check (char_length(body) <= 4000),
  reply_to bigint references wwtb.messages (id),
  topic_id integer references wwtb.topics (id),
  images jsonb not null default '[]'::jsonb check (jsonb_typeof(images) = 'array' and jsonb_array_length(images) <= 4),
  link_url text check (link_url is null or char_length(link_url) <= 2000),
  link_title text check (link_title is null or char_length(link_title) <= 200),
  link_description text check (link_description is null or char_length(link_description) <= 300),
  link_site text check (link_site is null or char_length(link_site) <= 80),
  link_status text check (link_status is null or link_status in ('pending', 'ready', 'failed')),
  ai_status text check (ai_status is null or ai_status in ('pending', 'ready', 'failed')),
  ai_from_id bigint,
  ai_to_id bigint,
  ai_count integer,
  requested_by integer references wwtb.members (id),
  created_at timestamptz not null,
  edited_at timestamptz,
  deleted_at timestamptz,
  deleted_by integer references wwtb.members (id),
  -- Bumped (clock time) by every change: new, edited, deleted, reacted, preview or summary ready.
  updated_at timestamptz not null default clock_timestamp()
);
create index wwtb_messages_updated_idx on wwtb.messages (updated_at);
create index wwtb_messages_member_idx on wwtb.messages (member_id);
create index wwtb_messages_reply_idx on wwtb.messages (reply_to);
create index wwtb_messages_topic_idx on wwtb.messages (topic_id);
create index wwtb_messages_requested_by_idx on wwtb.messages (requested_by);
create index wwtb_messages_deleted_by_idx on wwtb.messages (deleted_by);
create index wwtb_messages_ai_idx on wwtb.messages (id) where kind = 'ai';

create table wwtb.reactions (
  message_id bigint not null references wwtb.messages (id) on delete cascade,
  member_id integer not null references wwtb.members (id),
  emoji text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null,
  primary key (message_id, member_id, emoji)
);
create index wwtb_reactions_member_idx on wwtb.reactions (member_id);

create table wwtb.reads (
  member_id integer primary key references wwtb.members (id),
  last_read_id bigint not null default 0,
  updated_at timestamptz not null
);

alter table wwtb.messages enable row level security;
alter table wwtb.reactions enable row level security;
alter table wwtb.reads enable row level security;
revoke all on wwtb.messages, wwtb.reactions, wwtb.reads from public, anon, authenticated;

-- ------------------------------------------------------------------ helpers
-- The first http(s) link in a message, without trailing punctuation.
create or replace function wwtb.first_link(p_body text) returns text
language sql immutable set search_path = '' as $$
  select nullif(left(regexp_replace(substring(coalesce(p_body, '') from '(https?://[^[:space:]<>"]+)'), '[).,!?;:''"]+$', ''), 2000), '')
$$;

create or replace function wwtb.clean_body(p_body text) returns text
language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(replace(coalesce(p_body, ''), E'\r\n', E'\n'), '[\x01-\x08\x0b-\x1f\x7f]+', ' ', 'g'), E' \n\t')
$$;

create or replace function wwtb.snippet(p_text text, p_len integer) returns text
language sql immutable set search_path = '' as $$
  select case when char_length(t) > p_len then left(t, p_len - 1) || '…' else t end
  from (select btrim(regexp_replace(coalesce(p_text, ''), '\s+', ' ', 'g')) t) x
$$;

-- Queue a link preview for the message's current link (if any) and record it as pending.
create or replace function wwtb.chat_set_link(p_message bigint, p_body text) returns void
language plpgsql set search_path = '' as $$
declare v_url text := wwtb.first_link(p_body); v_old text;
begin
  select link_url into v_old from wwtb.messages where id = p_message;
  if v_url is not distinct from v_old then return; end if;
  update wwtb.messages set link_url = v_url, link_title = null, link_description = null, link_site = null,
    link_status = case when v_url is null then null else 'pending' end
  where id = p_message;
  if v_url is not null then
    insert into public.jobs (type, payload, max_attempts)
    values ('wwtb_chat_link', jsonb_build_object('message_id', p_message, 'url', v_url), 2);
  end if;
end $$;

-- One message as the app shows it. Deleted messages keep their place but lose their content.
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
    'created_at', msg.created_at, 'edited_at', msg.edited_at, 'deleted', msg.deleted_at is not null)
  from (select 1) one left join wwtb.members m on m.id = msg.member_id
$$;

create or replace function wwtb.chat_reads() returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('member_id', r.member_id, 'last_read_id', r.last_read_id) order by r.member_id), '[]'::jsonb)
  from wwtb.reads r join wwtb.members m on m.id = r.member_id and m.active
$$;

create or replace function wwtb.chat_unread_for(p_member integer) returns integer
language sql stable set search_path = '' as $$
  select count(*)::integer from wwtb.messages x
  where x.id > coalesce((select last_read_id from wwtb.reads where member_id = p_member), 0)
    and x.deleted_at is null and x.member_id is distinct from p_member
    and not (x.kind = 'ai' and (x.ai_status is distinct from 'ready' or x.requested_by = p_member))
$$;

-- ------------------------------------------------------------------ reading
-- A page of history (newest last), the people, and where everyone has read to.
create or replace function wwtb.chat_page(p_uid uuid, p_before bigint, p_limit integer) returns jsonb
language plpgsql stable set search_path = '' as $$
declare v record; v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100); v_rows jsonb; v_more boolean;
begin
  select * into v from wwtb.viewer(p_uid);
  select coalesce(jsonb_agg(wwtb.chat_json(x) order by x.id), '[]'::jsonb) into v_rows
  from (select * from wwtb.messages where p_before is null or id < p_before order by id desc limit v_limit) x;
  select exists (select 1 from wwtb.messages where id < coalesce(((v_rows -> 0) ->> 'id')::bigint, 0)) into v_more;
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

-- Everything that changed since the caller's last look. The 15-second overlap covers changes made
-- by transactions that started before, but committed after, the previous look; the app merges
-- by id, so seeing a message twice is harmless.
create or replace function wwtb.chat_updates(p_uid uuid, p_since timestamptz) returns jsonb
language plpgsql stable set search_path = '' as $$
declare v record; v_now timestamptz := clock_timestamp();
begin
  select * into v from wwtb.viewer(p_uid);
  return jsonb_build_object(
    'now', v_now,
    'messages', (select coalesce(jsonb_agg(wwtb.chat_json(x) order by x.id), '[]'::jsonb)
                 from (select * from wwtb.messages
                       where updated_at > coalesce(p_since, v_now) - interval '15 seconds'
                       order by updated_at desc limit 300) x),
    'reads', wwtb.chat_reads());
end $$;

create or replace function wwtb.chat_unread(p_uid uuid) returns integer
language plpgsql stable set search_path = '' as $$
declare v_member integer;
begin
  if p_uid is null then return 0; end if;
  select id into v_member from wwtb.members where user_id = p_uid and active;
  if v_member is null then return 0; end if;
  return wwtb.chat_unread_for(v_member);
end $$;

-- ------------------------------------------------------------------ writing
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
  select * into msg from wwtb.messages where id = v_id;
  return wwtb.chat_json(msg);
end $$;

create or replace function wwtb.chat_edit(p_uid uuid, p_message bigint, p_body text, p_now timestamptz)
returns jsonb language plpgsql set search_path = '' as $$
declare m wwtb.members; msg wwtb.messages; v_body text := wwtb.clean_body(p_body);
begin
  m := wwtb.require_member(p_uid);
  select * into msg from wwtb.messages where id = p_message for update;
  if msg.id is null or msg.deleted_at is not null then perform wwtb.fail('That message is no longer here.'); end if;
  if msg.kind <> 'text' or msg.member_id is distinct from m.id then perform wwtb.fail('You can only edit your own messages.'); end if;
  if char_length(v_body) > 4000 then perform wwtb.fail('Messages can be up to 4,000 characters.'); end if;
  if v_body = '' and jsonb_array_length(msg.images) = 0 then perform wwtb.fail('Write a message first, or delete it instead.'); end if;
  if v_body = msg.body then return wwtb.chat_json(msg); end if;
  update wwtb.messages set body = v_body, edited_at = p_now, updated_at = clock_timestamp() where id = p_message;
  perform wwtb.chat_set_link(p_message, v_body);
  select * into msg from wwtb.messages where id = p_message;
  return wwtb.chat_json(msg);
end $$;

-- Your own messages, or anyone's for the admin (logged in the audit trail).
create or replace function wwtb.chat_delete(p_uid uuid, p_message bigint, p_now timestamptz)
returns void language plpgsql set search_path = '' as $$
declare v record; msg wwtb.messages; v_author text;
begin
  select * into v from wwtb.viewer(p_uid);
  select * into msg from wwtb.messages where id = p_message for update;
  if msg.id is null or msg.deleted_at is not null then perform wwtb.fail('That message is no longer here.'); end if;
  if not (msg.kind = 'text' and v.member_id is not null and msg.member_id = v.member_id) and not v.is_admin then
    perform wwtb.fail('You can only delete your own messages.');
  end if;
  update wwtb.messages set deleted_at = p_now, deleted_by = v.member_id, body = '', images = '[]'::jsonb,
    link_url = null, link_title = null, link_description = null, link_site = null, link_status = null,
    updated_at = clock_timestamp()
  where id = p_message;
  delete from wwtb.reactions where message_id = p_message;
  if msg.member_id is distinct from v.member_id then
    select display_name into v_author from wwtb.members where id = msg.member_id;
    perform wwtb.log(p_now, v.member_id, coalesce(v.member_name, 'Admin'), 'chat_deleted', null, msg.topic_id,
      'Deleted a chat ' || case msg.kind when 'ai' then 'AI summary' when 'system' then 'board update'
        else 'message from ' || coalesce(v_author, 'someone') end);
  end if;
end $$;

-- Toggles one emoji on a message. Returns true when it's now on.
create or replace function wwtb.chat_react(p_uid uuid, p_message bigint, p_emoji text, p_now timestamptz)
returns boolean language plpgsql set search_path = '' as $$
declare m wwtb.members; v_emoji text := btrim(coalesce(p_emoji, '')); v_on boolean;
begin
  m := wwtb.require_member(p_uid);
  if v_emoji = '' or char_length(v_emoji) > 16 or v_emoji ~ '[A-Za-z0-9<>&"''[:space:]]' then
    perform wwtb.fail('Pick an emoji.');
  end if;
  perform 1 from wwtb.messages where id = p_message and deleted_at is null for update;
  if not found then perform wwtb.fail('That message is no longer here.'); end if;
  delete from wwtb.reactions where message_id = p_message and member_id = m.id and emoji = v_emoji;
  v_on := not found;
  if v_on then
    if (select count(distinct emoji) from wwtb.reactions where message_id = p_message) >= 20 then
      perform wwtb.fail('That message has plenty of reactions already.');
    end if;
    insert into wwtb.reactions (message_id, member_id, emoji, created_at) values (p_message, m.id, v_emoji, p_now);
  end if;
  update wwtb.messages set updated_at = clock_timestamp() where id = p_message;
  return v_on;
end $$;

create or replace function wwtb.chat_read(p_uid uuid, p_message bigint, p_now timestamptz)
returns integer language plpgsql set search_path = '' as $$
declare v_member integer; v_max bigint;
begin
  perform wwtb.viewer(p_uid);
  select id into v_member from wwtb.members where user_id = p_uid and active;
  if v_member is null then return 0; end if;
  select max(id) into v_max from wwtb.messages;
  insert into wwtb.reads (member_id, last_read_id, updated_at)
  values (v_member, least(coalesce(p_message, 0), coalesce(v_max, 0)), p_now)
  on conflict (member_id) do update set last_read_id = greatest(wwtb.reads.last_read_id, excluded.last_read_id), updated_at = p_now;
  return wwtb.chat_unread_for(v_member);
end $$;

-- "Catch me up": an AI summary of what was said since the last summary (or, if there's been
-- little since, of the last 40 messages). One at a time; 10 a day per person.
create or replace function wwtb.chat_summarize(p_uid uuid, p_now timestamptz)
returns jsonb language plpgsql set search_path = '' as $$
declare m wwtb.members; v_from bigint; v_to bigint; v_count integer; v_id bigint; msg wwtb.messages;
begin
  m := wwtb.require_member(p_uid);
  perform pg_advisory_xact_lock(hashtext('wwtb_chat_summary'));
  if exists (select 1 from wwtb.messages where kind = 'ai' and ai_status = 'pending' and created_at > p_now - interval '3 minutes') then
    perform wwtb.fail('A summary is already being written. It''ll appear in a moment.');
  end if;
  if (select count(*) from wwtb.messages where kind = 'ai' and requested_by = m.id and created_at > p_now - interval '1 day') >= 10 then
    perform wwtb.fail('That''s 10 summaries today. Try again tomorrow.');
  end if;
  select max(id) into v_to from wwtb.messages where kind = 'text' and deleted_at is null;
  v_from := coalesce((select max(ai_to_id) from wwtb.messages where kind = 'ai' and ai_status = 'ready' and deleted_at is null), 0);
  select count(*) into v_count from wwtb.messages where kind = 'text' and deleted_at is null and id > v_from and id <= coalesce(v_to, 0);
  if v_count < 3 then
    select coalesce(min(id), 1) - 1 into v_from
    from (select id from wwtb.messages where kind = 'text' and deleted_at is null order by id desc limit 40) x;
    select count(*) into v_count from wwtb.messages where kind = 'text' and deleted_at is null and id > v_from and id <= coalesce(v_to, 0);
  end if;
  if v_count < 3 then perform wwtb.fail('There isn''t enough chat to summarize yet.'); end if;
  if v_count > 300 then
    select min(id) - 1 into v_from from (select id from wwtb.messages where kind = 'text' and deleted_at is null order by id desc limit 300) x;
    v_count := 300;
  end if;
  insert into wwtb.messages (kind, member_id, body, ai_status, ai_from_id, ai_to_id, ai_count, requested_by, created_at)
  values ('ai', null, '', 'pending', v_from, v_to, v_count, m.id, p_now) returning id into v_id;
  insert into public.jobs (type, payload, max_attempts) values ('wwtb_chat_summary', jsonb_build_object('message_id', v_id), 3);
  select * into msg from wwtb.messages where id = v_id;
  return wwtb.chat_json(msg);
end $$;

-- ------------------------------------------------------------------ board activity in the room
create or replace function wwtb.chat_post_event() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind in ('topic_added', 'week_closed', 'week_reopened', 'week_moved') and new.detail <> '' then
    insert into wwtb.messages (kind, member_id, body, topic_id, created_at)
    values ('system', new.actor_member_id,
      left(new.actor_label || ' ' || lower(left(new.detail, 1)) || substr(new.detail, 2), 4000),
      case when new.kind = 'topic_added' then new.topic_id end, new.at);
  end if;
  return null;
end $$;
create trigger wwtb_events_chat after insert on wwtb.events for each row execute function wwtb.chat_post_event();

create or replace function wwtb.chat_post_week() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into wwtb.messages (kind, member_id, body, created_at)
  values ('system', null, 'A new board is open for the show on ' || wwtb.fmt(new.show_at, new.board_tz) || '. Add your topics.',
    coalesce(new.created_at, now()));
  return null;
end $$;
create trigger wwtb_weeks_chat after insert on wwtb.weeks for each row execute function wwtb.chat_post_week();

-- ------------------------------------------------------------------ photos (storage)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('wwtb-chat', 'wwtb-chat', false, 6291456, array['image/jpeg', 'image/png', 'image/gif', 'image/webp'])
on conflict (id) do nothing;

-- Used by the storage policies below (they run as the signed-in person).
create or replace function public.wwtb_chat_can_upload() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from wwtb.members where user_id = auth.uid() and active)
$$;

-- The team (and the admin) can read photos attached to live messages; uploaders can read their own.
create or replace function public.wwtb_chat_can_read(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and (exists (select 1 from wwtb.members where user_id = auth.uid() and active) or public.is_admin(auth.uid()))
    and (split_part(p_name, '/', 1) = auth.uid()::text
         or exists (select 1 from wwtb.messages x where x.deleted_at is null
                    and x.images @> jsonb_build_array(jsonb_build_object('path', p_name))))
$$;

create index wwtb_messages_images_idx on wwtb.messages using gin (images jsonb_path_ops);

drop policy if exists wwtb_chat_insert on storage.objects;
create policy wwtb_chat_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'wwtb-chat' and (storage.foldername(name))[1] = (select auth.uid())::text
              and (select public.wwtb_chat_can_upload()));
drop policy if exists wwtb_chat_read on storage.objects;
create policy wwtb_chat_read on storage.objects for select to authenticated
  using (bucket_id = 'wwtb-chat' and public.wwtb_chat_can_read(name));
drop policy if exists wwtb_chat_delete_own on storage.objects;
create policy wwtb_chat_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'wwtb-chat' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ------------------------------------------------------------------ worker (service role)
create or replace function public.wwtb_worker_chat_link_input(p_message bigint, p_url text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from wwtb.messages where id = p_message and link_url = p_url and link_status = 'pending' and deleted_at is null)
$$;

create or replace function public.wwtb_worker_chat_link_done(p_message bigint, p_url text, p_title text, p_description text, p_site text)
returns boolean language sql security definer set search_path = '' as $$
  with u as (
    update wwtb.messages set
      link_title = nullif(wwtb.snippet(p_title, 200), ''),
      link_description = nullif(wwtb.snippet(p_description, 300), ''),
      link_site = nullif(wwtb.snippet(p_site, 80), ''),
      link_status = case when nullif(btrim(coalesce(p_title, '')), '') is null and nullif(btrim(coalesce(p_description, '')), '') is null
                         then 'failed' else 'ready' end,
      updated_at = clock_timestamp()
    where id = p_message and link_url = p_url and link_status = 'pending' and deleted_at is null
    returning 1)
  select exists (select 1 from u)
$$;

create or replace function public.wwtb_worker_chat_link_failed(p_message bigint, p_url text) returns void
language sql security definer set search_path = '' as $$
  update wwtb.messages set link_status = 'failed', updated_at = clock_timestamp()
  where id = p_message and link_url = p_url and link_status = 'pending'
$$;

-- What a pending summary covers: first names and what was said (never emails or accounts), plus
-- this week's topics for context.
create or replace function public.wwtb_worker_chat_summary_input(p_message bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'messages', coalesce((select jsonb_agg(jsonb_build_object(
        'id', x.id, 'who', coalesce(m.display_name, 'Someone'), 'at', x.created_at,
        'text', wwtb.snippet(x.body, 600), 'photos', jsonb_array_length(x.images),
        'link_title', x.link_title, 'about_topic', t.title,
        'reply_to', case when x.reply_to is not null then (select coalesce(rm.display_name, 'Someone') from wwtb.messages r
                      left join wwtb.members rm on rm.id = r.member_id where r.id = x.reply_to) end) order by x.id)
      from wwtb.messages x left join wwtb.members m on m.id = x.member_id left join wwtb.topics t on t.id = x.topic_id
      where x.kind = 'text' and x.deleted_at is null and x.id > a.ai_from_id and x.id <= a.ai_to_id), '[]'::jsonb),
    'topics', coalesce((select jsonb_agg(jsonb_build_object('title', t.title, 'by', tm.display_name, 'picked', s.position) order by t.id)
      from wwtb.topics t join wwtb.members tm on tm.id = t.member_id left join wwtb.selections s on s.topic_id = t.id
      where t.week_id = (select id from wwtb.weeks where closed_at is null order by show_at desc limit 1)
        and t.withdrawn_at is null and t.removed_at is null), '[]'::jsonb))
  from wwtb.messages a where a.id = p_message and a.kind = 'ai' and a.ai_status = 'pending' and a.deleted_at is null
$$;

create or replace function public.wwtb_worker_chat_summary_done(p_message bigint, p_body text) returns boolean
language sql security definer set search_path = '' as $$
  with u as (
    update wwtb.messages set body = left(btrim(p_body), 4000), ai_status = 'ready', updated_at = clock_timestamp()
    where id = p_message and kind = 'ai' and ai_status = 'pending' and deleted_at is null and btrim(coalesce(p_body, '')) <> ''
    returning 1)
  select exists (select 1 from u)
$$;

create or replace function public.wwtb_worker_chat_summary_failed(p_message bigint) returns void
language sql security definer set search_path = '' as $$
  update wwtb.messages set ai_status = 'failed', updated_at = clock_timestamp()
  where id = p_message and kind = 'ai' and ai_status = 'pending'
$$;

-- ------------------------------------------------------------------ API wrappers (signed-in callers)
create or replace function public.wwtb_chat(p_before bigint default null, p_limit integer default 50) returns jsonb
language sql stable security definer set search_path = '' as $$ select wwtb.chat_page(auth.uid(), p_before, p_limit) $$;
create or replace function public.wwtb_chat_updates(p_since timestamptz) returns jsonb
language sql stable security definer set search_path = '' as $$ select wwtb.chat_updates(auth.uid(), p_since) $$;
create or replace function public.wwtb_chat_unread() returns integer
language sql stable security definer set search_path = '' as $$ select wwtb.chat_unread(auth.uid()) $$;
create or replace function public.wwtb_chat_send(p_body text, p_reply_to bigint, p_topic integer, p_images jsonb) returns jsonb
language sql security definer set search_path = '' as $$ select wwtb.chat_send(auth.uid(), p_body, p_reply_to, p_topic, p_images, now()) $$;
create or replace function public.wwtb_chat_edit(p_message bigint, p_body text) returns jsonb
language sql security definer set search_path = '' as $$ select wwtb.chat_edit(auth.uid(), p_message, p_body, now()) $$;
create or replace function public.wwtb_chat_delete(p_message bigint) returns void
language sql security definer set search_path = '' as $$ select wwtb.chat_delete(auth.uid(), p_message, now()) $$;
create or replace function public.wwtb_chat_react(p_message bigint, p_emoji text) returns boolean
language sql security definer set search_path = '' as $$ select wwtb.chat_react(auth.uid(), p_message, p_emoji, now()) $$;
create or replace function public.wwtb_chat_read(p_message bigint) returns integer
language sql security definer set search_path = '' as $$ select wwtb.chat_read(auth.uid(), p_message, now()) $$;
create or replace function public.wwtb_chat_summarize() returns jsonb
language sql security definer set search_path = '' as $$ select wwtb.chat_summarize(auth.uid(), now()) $$;

-- ------------------------------------------------------------------ grants
revoke execute on all functions in schema wwtb from public, anon, authenticated;

do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and (p.proname like 'wwtb\_chat%' or p.proname like 'wwtb\_worker\_chat\_%')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated, service_role', r.sig);
    if r.proname like 'wwtb\_worker\_%' then
      execute format('grant execute on function %s to service_role', r.sig);
    else
      execute format('grant execute on function %s to authenticated', r.sig);
    end if;
  end loop;
end $$;
