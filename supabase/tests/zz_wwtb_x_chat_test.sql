-- WWTB team chat (20261209000001): sending, replies, topics, photos, links, reactions, edits,
-- deletes, read markers and unread counts, updates polling, AI summaries, board activity lines,
-- storage policies and API privileges. Self-contained: its own accounts and roster rows.

insert into auth.users (id, email, email_confirmed_at) values
  ('c8800000-0000-0000-0000-00000000000a', 'chatboss@example.com', now()),
  ('c8800000-0000-0000-0000-000000000001', 'ann@example.com', now()),
  ('c8800000-0000-0000-0000-000000000002', 'bob@example.com', now()),
  ('c8800000-0000-0000-0000-000000000003', 'cy@example.com', now()),
  ('c8800000-0000-0000-0000-0000000000ff', 'outsider@example.com', now());
update public.profiles set role = 'admin' where id = 'c8800000-0000-0000-0000-00000000000a';
insert into wwtb.members (display_name, hue, user_id, linked_at) values
  ('Ann', 10, 'c8800000-0000-0000-0000-000000000001', now()),
  ('Bob', 200, 'c8800000-0000-0000-0000-000000000002', now()),
  ('Cy', 120, 'c8800000-0000-0000-0000-000000000003', now());

create temporary table ids (k text primary key, v uuid);
insert into ids values
  ('boss', 'c8800000-0000-0000-0000-00000000000a'), ('ann', 'c8800000-0000-0000-0000-000000000001'),
  ('bob', 'c8800000-0000-0000-0000-000000000002'), ('cy', 'c8800000-0000-0000-0000-000000000003'),
  ('out', 'c8800000-0000-0000-0000-0000000000ff');
create temporary table n (k text primary key, v bigint);
grant all on ids, n to public;
create or replace function pg_temp.uid(p text) returns uuid language sql as $$ select v from ids where k = p $$;
create or replace function pg_temp.n(p text) returns bigint language sql as $$ select v from n where k = p $$;
create or replace function pg_temp.raises(p_sql text, p_like text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if position(p_like in sqlerrm) = 0 then raise notice 'unexpected error: %', sqlerrm; return false; end if;
  return true;
end $$;

-- ------------------------------------------------------------------ access and sending
do $$
declare v jsonb; v_id bigint; v_start bigint := coalesce((select max(id) from wwtb.messages), 0);
begin
  insert into n values ('start', v_start);
  assert pg_temp.raises($q$select wwtb.chat_page('c8800000-0000-0000-0000-0000000000ff', null, 50)$q$, 'not on the WWTB team'), 'outsider cannot read';
  assert pg_temp.raises($q$select wwtb.chat_page(null, null, 50)$q$, 'Sign in'), 'signed out cannot read';
  assert pg_temp.raises($q$select wwtb.chat_send('c8800000-0000-0000-0000-0000000000ff', 'hi', null, null, null, now())$q$, 'not on the WWTB team'), 'outsider cannot send';
  assert (wwtb.chat_page(pg_temp.uid('boss'), null, 50) -> 'me' ->> 'is_admin') = 'true', 'admin can read without a roster row';
  assert pg_temp.raises($q$select wwtb.chat_send('c8800000-0000-0000-0000-00000000000a', 'hi', null, null, null, now())$q$, 'Link your account'), 'unlinked admin cannot post';
  assert pg_temp.raises($q$select wwtb.chat_send('c8800000-0000-0000-0000-000000000001', '   ', null, null, null, now())$q$, 'Write a message'), 'empty refused';
  assert pg_temp.raises(format('select wwtb.chat_send(%L, %L, null, null, null, now())', pg_temp.uid('ann'), repeat('x', 4001)), 'up to 4,000'), 'too long refused';

  v := wwtb.chat_send(pg_temp.uid('ann'), E'  Morning team!\r\nNew line  ', null, null, null, now());
  v_id := (v ->> 'id')::bigint;
  insert into n values ('m1', v_id);
  assert v ->> 'body' = E'Morning team!\nNew line', 'body trimmed, newlines kept';
  assert v ->> 'member_name' = 'Ann' and v ->> 'kind' = 'text', 'author shown';
  assert v -> 'link' = 'null'::jsonb, 'no link, no preview';
  assert (select last_read_id from wwtb.reads r join wwtb.members m on m.id = r.member_id where m.display_name = 'Ann' and m.user_id is not null) = v_id,
    'sending marks your own message read';
  assert wwtb.chat_unread(pg_temp.uid('ann')) = 0, 'own message is not unread';
  assert wwtb.chat_unread(pg_temp.uid('bob')) >= 1, 'others see it as unread';
  assert wwtb.chat_unread(pg_temp.uid('out')) = 0 and wwtb.chat_unread(null) = 0, 'outsiders get 0, not an error';
end $$;

-- ------------------------------------------------------------------ replies, topics, links
do $$
declare v jsonb; v_job jsonb; v_week integer; v_topic integer;
begin
  v := wwtb.chat_send(pg_temp.uid('bob'), 'Have you seen https://example.com/story?id=1). Wild', pg_temp.n('m1'), null, null, now());
  insert into n values ('m2', (v ->> 'id')::bigint);
  assert v -> 'reply' ->> 'member_name' = 'Ann' and v -> 'reply' ->> 'body' like 'Morning team!%', 'reply quotes the original';
  assert v -> 'link' ->> 'url' = 'https://example.com/story?id=1', 'first link found, trailing punctuation dropped';
  assert v -> 'link' ->> 'status' = 'pending', 'preview pending';
  select payload into v_job from public.jobs where type = 'wwtb_chat_link' order by id desc limit 1;
  assert (v_job ->> 'message_id')::bigint = pg_temp.n('m2') and v_job ->> 'url' = 'https://example.com/story?id=1', 'preview job queued';
  assert pg_temp.raises($q$select wwtb.chat_send('c8800000-0000-0000-0000-000000000002', 'x', -5, null, null, now())$q$, 'no longer here'), 'reply to a missing message refused';
  assert pg_temp.raises($q$select wwtb.chat_send('c8800000-0000-0000-0000-000000000002', 'x', null, -5, null, now())$q$, 'no longer on the board'), 'missing topic refused';
  assert wwtb.chat_send(pg_temp.uid('bob'), 'javascript:alert(1) is not a link', null, null, null, now()) -> 'link' = 'null'::jsonb, 'only http(s) links';

  -- A topic added on the board shows up in the room, and a message can be about it.
  v_week := (wwtb.board(pg_temp.uid('ann'), now()) -> 'week' ->> 'id')::integer;
  update wwtb.weeks set locks_at = now() + interval '1 day', show_at = now() + interval '1 day', rollover_at = now() + interval '2 days', closed_at = null where id = v_week;
  v_topic := wwtb.add_topic(pg_temp.uid('cy'), v_week, 'Chat topic', 'Something to talk about', null, now());
  assert exists (select 1 from wwtb.messages where kind = 'system' and topic_id = v_topic and body = 'Cy added “Chat topic”'), 'board activity posted';
  v := wwtb.chat_send(pg_temp.uid('ann'), 'Love this one', null, v_topic, null, now());
  assert v -> 'topic' ->> 'title' = 'Chat topic', 'message about a topic';
  insert into n values ('topic', v_topic);
end $$;

-- ------------------------------------------------------------------ worker: link previews
set role service_role;
do $$ begin
  assert public.wwtb_worker_chat_link_input(pg_temp.n('m2'), 'https://example.com/story?id=1'), 'current link';
  assert not public.wwtb_worker_chat_link_input(pg_temp.n('m2'), 'https://other.example'), 'stale link';
  assert public.wwtb_worker_chat_link_done(pg_temp.n('m2'), 'https://example.com/story?id=1', 'A Story', 'What happened', 'Example'), 'preview saved';
  assert not public.wwtb_worker_chat_link_done(pg_temp.n('m2'), 'https://example.com/story?id=1', 'Again', '', ''), 'only once';
end $$;
reset role;
do $$
declare v jsonb;
begin
  v := wwtb.chat_json((select x from wwtb.messages x where id = pg_temp.n('m2')));
  assert v -> 'link' ->> 'title' = 'A Story' and v -> 'link' ->> 'status' = 'ready' and v -> 'link' ->> 'site' = 'Example', 'preview shown';
  -- Editing to a different link starts again; removing the link clears it.
  v := wwtb.chat_edit(pg_temp.uid('bob'), pg_temp.n('m2'), 'Actually https://news.example/b', now());
  assert v -> 'link' ->> 'url' = 'https://news.example/b' and v -> 'link' ->> 'status' = 'pending' and v -> 'link' ->> 'title' is null, 'new link, new preview';
  assert v ->> 'edited_at' is not null, 'marked edited';
  assert (select count(*) from public.jobs where type = 'wwtb_chat_link' and payload ->> 'message_id' = pg_temp.n('m2')::text) = 2, 'second preview job';
  v := wwtb.chat_edit(pg_temp.uid('bob'), pg_temp.n('m2'), 'No link now', now());
  assert v -> 'link' = 'null'::jsonb, 'link removed';
  assert pg_temp.raises(format('select wwtb.chat_edit(%L, %s, %L, now())', pg_temp.uid('ann'), pg_temp.n('m2'), 'hijack'), 'only edit your own'), 'cannot edit others';
end $$;

-- ------------------------------------------------------------------ reactions
do $$
declare v jsonb;
begin
  assert wwtb.chat_react(pg_temp.uid('bob'), pg_temp.n('m1'), '🔥', now()), 'reaction on';
  assert wwtb.chat_react(pg_temp.uid('cy'), pg_temp.n('m1'), '🔥', now()), 'second person';
  assert wwtb.chat_react(pg_temp.uid('cy'), pg_temp.n('m1'), '😂', now()), 'another emoji';
  v := wwtb.chat_json((select x from wwtb.messages x where id = pg_temp.n('m1')));
  assert jsonb_array_length(v -> 'reactions') = 2, 'grouped by emoji';
  assert v -> 'reactions' -> 0 ->> 'emoji' = '🔥' and jsonb_array_length(v -> 'reactions' -> 0 -> 'member_ids') = 2, 'who reacted';
  assert not wwtb.chat_react(pg_temp.uid('cy'), pg_temp.n('m1'), '😂', now()), 'toggled off';
  assert pg_temp.raises(format('select wwtb.chat_react(%L, %s, %L, now())', pg_temp.uid('cy'), pg_temp.n('m1'), 'lol'), 'Pick an emoji'), 'words are not emoji';
  assert pg_temp.raises(format('select wwtb.chat_react(%L, %s, %L, now())', pg_temp.uid('cy'), pg_temp.n('m1'), '<b>'), 'Pick an emoji'), 'markup is not emoji';
end $$;

-- ------------------------------------------------------------------ photos and storage policies
insert into storage.objects (bucket_id, name, owner) values
  ('wwtb-chat', 'c8800000-0000-0000-0000-000000000001/11111111-1111-1111-1111-111111111111.jpg', 'c8800000-0000-0000-0000-000000000001'),
  ('wwtb-chat', 'c8800000-0000-0000-0000-000000000001/22222222-2222-2222-2222-222222222222.jpg', 'c8800000-0000-0000-0000-000000000001');
do $$
declare v jsonb;
begin
  assert pg_temp.raises(format($q$select wwtb.chat_send(%L, '', null, null, '[{"path":"c8800000-0000-0000-0000-000000000002/11111111-1111-1111-1111-111111111111.jpg"}]', now())$q$, pg_temp.uid('ann')),
    'not attached correctly'), 'cannot attach someone else''s path';
  assert pg_temp.raises(format($q$select wwtb.chat_send(%L, '', null, null, '[{"path":"c8800000-0000-0000-0000-000000000001/33333333-3333-3333-3333-333333333333.jpg"}]', now())$q$, pg_temp.uid('ann')),
    'finish uploading'), 'photo must exist';
  assert pg_temp.raises(format($q$select wwtb.chat_send(%L, '', null, null, '[{},{},{},{},{}]', now())$q$, pg_temp.uid('ann')), 'up to 4 photos'), 'four at most';
  v := wwtb.chat_send(pg_temp.uid('ann'), '', null, null,
    '[{"path":"c8800000-0000-0000-0000-000000000001/11111111-1111-1111-1111-111111111111.jpg","w":1200,"h":800,"extra":"dropped"}]', now());
  insert into n values ('photo', (v ->> 'id')::bigint);
  assert v -> 'images' = '[{"path":"c8800000-0000-0000-0000-000000000001/11111111-1111-1111-1111-111111111111.jpg","w":1200,"h":800}]'::jsonb, 'photo only, cleaned';
end $$;

-- Bob (team) can read Ann's attached photo but not her unattached one; the outsider reads nothing.
set role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'c8800000-0000-0000-0000-000000000002', 'role', 'authenticated')::text, false);
do $$ begin
  assert (select count(*) from storage.objects where bucket_id = 'wwtb-chat') = 1, 'team reads attached photos only';
  assert public.wwtb_chat_can_upload(), 'team can upload';
end $$;
select set_config('request.jwt.claims', json_build_object('sub', 'c8800000-0000-0000-0000-000000000001', 'role', 'authenticated')::text, false);
do $$ begin
  assert (select count(*) from storage.objects where bucket_id = 'wwtb-chat') = 2, 'uploader reads her own';
end $$;
select set_config('request.jwt.claims', json_build_object('sub', 'c8800000-0000-0000-0000-0000000000ff', 'role', 'authenticated')::text, false);
do $$ begin
  assert (select count(*) from storage.objects where bucket_id = 'wwtb-chat') = 0, 'outsider reads nothing';
  assert not public.wwtb_chat_can_upload(), 'outsider cannot upload';
end $$;
select set_config('request.jwt.claims', '', false);
reset role;

-- ------------------------------------------------------------------ deleting
do $$
declare v jsonb;
begin
  assert pg_temp.raises(format('select wwtb.chat_delete(%L, %s, now())', pg_temp.uid('bob'), pg_temp.n('photo')), 'only delete your own'), 'cannot delete others';
  perform wwtb.chat_delete(pg_temp.uid('ann'), pg_temp.n('photo'), now());
  v := wwtb.chat_json((select x from wwtb.messages x where id = pg_temp.n('photo')));
  assert (v ->> 'deleted')::boolean and v -> 'images' = '[]'::jsonb and v ->> 'body' = '', 'tombstone keeps nothing';
  assert not exists (select 1 from wwtb.events where kind = 'chat_deleted' and detail like '%Ann%'), 'own delete not audited';
  -- The admin can remove anyone's message, and that is audited.
  perform wwtb.chat_delete(pg_temp.uid('boss'), pg_temp.n('m2'), now());
  assert exists (select 1 from wwtb.events where kind = 'chat_deleted' and detail = 'Deleted a chat message from Bob'), 'admin delete audited';
  assert not exists (select 1 from wwtb.reactions where message_id = pg_temp.n('m2')), 'reactions go with it';
  assert pg_temp.raises(format('select wwtb.chat_react(%L, %s, %L, now())', pg_temp.uid('cy'), pg_temp.n('m2'), '👍'), 'no longer here'), 'cannot react to deleted';
end $$;

set role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'c8800000-0000-0000-0000-000000000002', 'role', 'authenticated')::text, false);
do $$ begin
  assert (select count(*) from storage.objects where bucket_id = 'wwtb-chat') = 0, 'deleted message''s photo no longer readable';
end $$;
select set_config('request.jwt.claims', '', false);
reset role;

-- ------------------------------------------------------------------ reading: pages, updates, unread
do $$
declare v jsonb; v_since timestamptz; v_unread integer;
begin
  v := wwtb.chat_page(pg_temp.uid('cy'), null, 3);
  assert jsonb_array_length(v -> 'messages') = 3, 'page size';
  assert (v -> 'messages' -> 0 ->> 'id')::bigint < (v -> 'messages' -> 2 ->> 'id')::bigint, 'oldest first';
  assert (v ->> 'has_more')::boolean, 'more history';
  assert (select count(*) from jsonb_array_elements(v -> 'members')) >= 3, 'members listed';
  v := wwtb.chat_page(pg_temp.uid('cy'), (v -> 'messages' -> 0 ->> 'id')::bigint, 100);
  assert jsonb_array_length(v -> 'messages') >= 1, 'older page';

  v_since := clock_timestamp();
  perform pg_sleep(0.01);
  v := wwtb.chat_updates(pg_temp.uid('cy'), v_since + interval '1 minute');
  assert jsonb_array_length(v -> 'messages') = 0, 'nothing newer';
  v := wwtb.chat_updates(pg_temp.uid('cy'), v_since);
  assert jsonb_array_length(v -> 'messages') >= 1, 'recent changes (with overlap)';
  assert pg_temp.raises($q$select wwtb.chat_updates('c8800000-0000-0000-0000-0000000000ff', now())$q$, 'not on the WWTB team'), 'outsider refused';

  v_unread := wwtb.chat_unread(pg_temp.uid('cy'));
  assert v_unread > 0, 'Cy has unread';
  assert wwtb.chat_read(pg_temp.uid('cy'), 9223372036854775000, now()) = 0, 'read to the end (clamped)';
  assert (select last_read_id from wwtb.reads r join wwtb.members m on m.id = r.member_id where m.user_id = pg_temp.uid('cy')) = (select max(id) from wwtb.messages), 'clamped to the last message';
  perform wwtb.chat_read(pg_temp.uid('cy'), 1, now());
  assert wwtb.chat_unread(pg_temp.uid('cy')) = 0, 'read markers never move back';
  assert wwtb.chat_read(pg_temp.uid('boss'), 1, now()) = 0, 'admin without a row: no-op';
end $$;

-- ------------------------------------------------------------------ AI summaries
do $$
declare v jsonb; v_id bigint; v_input jsonb;
begin
  v := wwtb.chat_summarize(pg_temp.uid('ann'), now());
  v_id := (v ->> 'id')::bigint;
  insert into n values ('ai', v_id);
  assert v ->> 'kind' = 'ai' and v -> 'ai' ->> 'status' = 'pending' and v -> 'ai' ->> 'requested_by' = 'Ann', 'summary pending';
  assert exists (select 1 from public.jobs where type = 'wwtb_chat_summary' and (payload ->> 'message_id')::bigint = v_id), 'job queued';
  assert pg_temp.raises($q$select wwtb.chat_summarize('c8800000-0000-0000-0000-000000000002', now())$q$, 'already being written'), 'one at a time';
  assert wwtb.chat_unread(pg_temp.uid('bob')) = wwtb.chat_unread(pg_temp.uid('bob')), 'stable';
end $$;
set role service_role;
do $$
declare v_input jsonb;
begin
  v_input := public.wwtb_worker_chat_summary_input(pg_temp.n('ai'));
  assert jsonb_array_length(v_input -> 'messages') >= 3, 'messages to summarize';
  assert not exists (select 1 from jsonb_array_elements(v_input -> 'messages') e where e ->> 'text' like '%@example.com%'), 'no emails';
  assert (select bool_and(e ? 'who') from jsonb_array_elements(v_input -> 'messages') e), 'first names';
  assert not exists (select 1 from jsonb_array_elements(v_input -> 'messages') e where (e ->> 'id')::bigint = pg_temp.n('photo')), 'deleted messages left out';
  assert public.wwtb_worker_chat_summary_done(pg_temp.n('ai'), '- Ann said good morning'), 'summary saved';
  assert not public.wwtb_worker_chat_summary_done(pg_temp.n('ai'), 'again'), 'only once';
  assert public.wwtb_worker_chat_summary_input(pg_temp.n('ai')) is null, 'done: no more input';
end $$;
reset role;
do $$
declare v jsonb;
begin
  v := wwtb.chat_json((select x from wwtb.messages x where id = pg_temp.n('ai')));
  assert v ->> 'body' = '- Ann said good morning' and v -> 'ai' ->> 'status' = 'ready', 'summary shown';
  -- Little new since: the next summary looks back over the last 40 messages instead of refusing.
  v := wwtb.chat_summarize(pg_temp.uid('bob'), now());
  assert (select ai_count from wwtb.messages where id = (v ->> 'id')::bigint) >= 3, 'looks back';
  update wwtb.messages set ai_status = 'failed' where id = (v ->> 'id')::bigint;
end $$;

-- ------------------------------------------------------------------ board lines, flood limit
do $$
declare v_week integer; v_before bigint;
begin
  v_week := (select week_id from wwtb.topics where id = pg_temp.n('topic'));
  perform wwtb.admin_close_week(pg_temp.uid('boss'), v_week, now());
  assert exists (select 1 from wwtb.messages where kind = 'system' and body like 'Admin closed the week of %'), 'week closed posted';
  v_before := (select max(id) from wwtb.messages);
  insert into wwtb.weeks (show_date, opens_at, locks_at, show_at, rollover_at, created_at)
  values ('2031-01-02', now(), now() + interval '1 day', now() + interval '1 day', now() + interval '2 days', now());
  assert exists (select 1 from wwtb.messages where id > v_before and kind = 'system' and body like 'A new board is open for the show on %'), 'new board posted';
  delete from wwtb.messages where id > v_before;
  delete from wwtb.weeks where show_date = '2031-01-02';

  for i in 1..30 loop perform wwtb.chat_send(pg_temp.uid('cy'), 'spam ' || i, null, null, null, now()); end loop;
  assert pg_temp.raises($q$select wwtb.chat_send('c8800000-0000-0000-0000-000000000003', 'one more', null, null, null, now())$q$, 'Slow down'), 'flood limit';
end $$;

-- ------------------------------------------------------------------ privileges
set role anon;
do $$ begin
  assert pg_temp.raises($q$select public.wwtb_chat()$q$, 'permission denied'), 'anon cannot read the chat';
  assert pg_temp.raises($q$select public.wwtb_chat_send('x', null, null, null)$q$, 'permission denied'), 'anon cannot send';
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'c8800000-0000-0000-0000-000000000001', 'role', 'authenticated')::text, false);
do $$ begin
  assert jsonb_array_length(public.wwtb_chat() -> 'messages') > 0, 'members use the API';
  assert public.wwtb_chat_unread() >= 0, 'unread via the API';
  assert pg_temp.raises($q$select public.wwtb_worker_chat_summary_done(1, 'x')$q$, 'permission denied'), 'members cannot call worker functions';
  assert pg_temp.raises($q$select * from wwtb.messages$q$, 'permission denied'), 'tables not exposed';
end $$;
select set_config('request.jwt.claims', '', false);
reset role;

do $$ begin
  assert (select bool_and(c.relrowsecurity) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'wwtb' and c.relkind = 'r'), 'RLS on every table';
  assert not exists (select 1 from pg_policies where schemaname = 'wwtb'), 'no table policies';
  raise notice 'wwtb chat assertions passed';
end $$;
