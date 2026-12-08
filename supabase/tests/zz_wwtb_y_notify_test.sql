-- WWTB "Delete for me" and notifications (20261210000001): hidden messages, settings, push
-- devices, what gets queued for push and email, and what the worker is handed. Self-contained.

insert into auth.users (id, email, email_confirmed_at) values
  ('c8900000-0000-0000-0000-00000000000a', 'nboss@example.com', now()),
  ('c8900000-0000-0000-0000-000000000001', 'dee@example.com', now()),
  ('c8900000-0000-0000-0000-000000000002', 'eve@example.com', now()),
  ('c8900000-0000-0000-0000-000000000003', 'fay@example.com', now());
update public.profiles set role = 'admin' where id = 'c8900000-0000-0000-0000-00000000000a';
insert into wwtb.members (display_name, hue, user_id, linked_at) values
  ('Dee', 10, 'c8900000-0000-0000-0000-000000000001', now()),
  ('Eve', 200, 'c8900000-0000-0000-0000-000000000002', now()),
  ('Fay', 120, 'c8900000-0000-0000-0000-000000000003', now());

create temporary table ids (k text primary key, v uuid);
insert into ids values
  ('boss', 'c8900000-0000-0000-0000-00000000000a'), ('dee', 'c8900000-0000-0000-0000-000000000001'),
  ('eve', 'c8900000-0000-0000-0000-000000000002'), ('fay', 'c8900000-0000-0000-0000-000000000003');
grant all on ids to public;
create or replace function pg_temp.uid(p text) returns uuid language sql as $$ select v from ids where k = p $$;
create or replace function pg_temp.mid(p text) returns integer language sql as $$ select id from wwtb.members where user_id = (select v from ids where k = p) $$;
create or replace function pg_temp.raises(p_sql text, p_like text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if position(p_like in sqlerrm) = 0 then raise notice 'unexpected error: %', sqlerrm; return false; end if;
  return true;
end $$;

-- Quiet the other tests' rosters for these checks: only our three get push/email.
update wwtb.notify_prefs set push_chat = 'off', push_board = false, email_chat = false, email_board = false
where member_id not in (select id from wwtb.members where user_id::text like 'c8900000-%');
delete from public.jobs where type in ('wwtb_notify', 'wwtb_email_chat', 'wwtb_email_board');

-- ------------------------------------------------------------------ delete for me / for everyone
do $$
declare a jsonb; b jsonb; v_a bigint; v_b bigint; u jsonb; t timestamptz;
begin
  assert exists (select 1 from wwtb.notify_prefs where member_id = pg_temp.mid('dee')), 'new members get default settings';
  a := wwtb.chat_send(pg_temp.uid('dee'), 'keep me', null, null, null, now());
  b := wwtb.chat_send(pg_temp.uid('dee'), 'oops wrong chat', null, null, null, now());
  v_a := (a ->> 'id')::bigint; v_b := (b ->> 'id')::bigint;

  -- Everyone: a tombstone, and who deleted it.
  perform wwtb.chat_delete(pg_temp.uid('dee'), v_b, now());
  b := (select wwtb.chat_json(m) from wwtb.messages m where id = v_b);
  assert (b ->> 'deleted')::boolean and b ->> 'body' = '' and not (b ->> 'deleted_by_admin')::boolean, 'own delete: tombstone, not by admin';
  perform wwtb.chat_delete(pg_temp.uid('boss'), v_a, now());
  a := (select wwtb.chat_json(m) from wwtb.messages m where id = v_a);
  assert (a ->> 'deleted_by_admin')::boolean, 'admin delete is marked';
  assert jsonb_path_exists(wwtb.chat_page(pg_temp.uid('eve'), null, 50), '$.messages[*] ? (@.id == $id)', jsonb_build_object('id', v_b)),
    'tombstones stay in everyone''s view';

  -- Me: gone from my view only, tombstones included, and from my unread count.
  b := wwtb.chat_send(pg_temp.uid('dee'), 'third', null, null, null, now());
  t := clock_timestamp();
  assert wwtb.chat_unread(pg_temp.uid('eve')) >= 1, 'unread before hiding';
  perform wwtb.chat_read(pg_temp.uid('eve'), (b ->> 'id')::bigint - 1, now());
  perform wwtb.chat_hide(pg_temp.uid('eve'), (b ->> 'id')::bigint, now());
  perform wwtb.chat_hide(pg_temp.uid('eve'), v_b, now());
  perform wwtb.chat_hide(pg_temp.uid('eve'), v_b, now()); -- twice is fine
  assert wwtb.chat_unread(pg_temp.uid('eve')) = 0, 'hidden messages are not unread';
  assert not jsonb_path_exists(wwtb.chat_page(pg_temp.uid('eve'), null, 50), '$.messages[*] ? (@.id == $id)', jsonb_build_object('id', v_b)),
    'hidden tombstone gone for Eve';
  assert jsonb_path_exists(wwtb.chat_page(pg_temp.uid('fay'), null, 50), '$.messages[*] ? (@.id == $id)', jsonb_build_object('id', v_b)),
    'still there for Fay';
  u := wwtb.chat_updates(pg_temp.uid('eve'), t);
  assert u -> 'hidden' @> jsonb_build_array(v_b, (b ->> 'id')::bigint), 'updates report what I hid (other devices drop it)';
  assert not jsonb_path_exists(u, '$.messages[*] ? (@.id == $id)', jsonb_build_object('id', (b ->> 'id')::bigint)), 'updates leave hidden ones out';
  assert wwtb.chat_updates(pg_temp.uid('fay'), t) -> 'hidden' = '[]'::jsonb, 'nobody else sees my hides';
  assert pg_temp.raises($q$select wwtb.chat_hide('c8900000-0000-0000-0000-00000000000a', 1, now())$q$, 'Link your account'), 'admin without a roster row can''t hide';
  assert pg_temp.raises($q$select wwtb.chat_hide('c8900000-0000-0000-0000-000000000002', -5, now())$q$, 'no longer here'), 'unknown message';
  assert exists (select 1 from wwtb.presence where member_id = pg_temp.mid('eve')), 'polling notes presence';
end $$;

-- ------------------------------------------------------------------ settings and devices
do $$
declare s jsonb; v_id bigint;
  ep text := 'https://fcm.googleapis.com/fcm/send/abc123:APA91bHtest';
  k text := 'BOrb7Vx2Bv0dN2c5o4l3xq_1fXHnZb8J6m0QwEJcJqgm0Fq2KxFjYj0p5Y7S3oPq9wq5r0yH6l3k9yQ1n2b3c4d';
  a text := 'dGVzdGF1dGhzZWNyZXQx';
begin
  s := wwtb.notify_settings(pg_temp.uid('dee'));
  assert s ->> 'email' = 'dee@example.com' and s -> 'prefs' ->> 'push_chat' = 'all'
    and (s -> 'prefs' ->> 'email_board')::boolean and not (s -> 'prefs' ->> 'email_chat')::boolean, 'defaults';
  assert wwtb.notify_settings(pg_temp.uid('boss')) ->> 'member' = 'false', 'admin without a roster row gets no settings';

  s := wwtb.notify_update(pg_temp.uid('dee'), '{"push_chat":"replies","email_chat":true}', now());
  assert s -> 'prefs' ->> 'push_chat' = 'replies' and (s -> 'prefs' ->> 'email_chat')::boolean, 'saved';
  assert (select email_chat_last_id from wwtb.notify_prefs where member_id = pg_temp.mid('dee')) = (select max(id) from wwtb.messages),
    'turning the digest on starts from now';
  assert pg_temp.raises($q$select wwtb.notify_update('c8900000-0000-0000-0000-000000000001', '{"push_chat":"loud"}', now())$q$, 'Pick all'), 'bad choice';
  assert pg_temp.raises($q$select wwtb.notify_update('c8900000-0000-0000-0000-000000000001', '{"email_board":"yes"}', now())$q$, 'not sent correctly'), 'bad type';

  assert pg_temp.raises(format('select wwtb.push_subscribe(%L, %L, %L, %L, %L, now())', pg_temp.uid('dee'), 'https://evil.example.com/push/abcdefgh', k, a, 'x'),
    'isn''t supported'), 'unknown push hosts refused';
  assert pg_temp.raises(format('select wwtb.push_subscribe(%L, %L, %L, %L, %L, now())', pg_temp.uid('dee'), 'https://fcm.googleapis.com.evil.com/x/abcdefgh', k, a, 'x'),
    'isn''t supported'), 'look-alike hosts refused';
  assert pg_temp.raises(format('select wwtb.push_subscribe(%L, %L, %L, %L, %L, now())', pg_temp.uid('dee'), ep, 'short', a, 'x'),
    'unusable push key'), 'bad keys refused';
  v_id := wwtb.push_subscribe(pg_temp.uid('dee'), ep, k, a, 'Chrome on Mac', now());
  assert wwtb.push_subscribe(pg_temp.uid('dee'), ep, k, a, 'Chrome on Mac', now()) = v_id, 'subscribing again keeps one row';
  perform wwtb.push_subscribe(pg_temp.uid('dee'), 'https://web.push.apple.com/QGabcdefgh123', k, a, 'iPhone', now());
  perform wwtb.push_subscribe(pg_temp.uid('eve'), 'https://updates.push.services.mozilla.com/wpush/v2/gAAAAAB', k, a, 'Firefox', now());
  perform wwtb.push_subscribe(pg_temp.uid('fay'), 'https://wns2-by3p.notify.windows.com/w/?token=BQYAAAB', k, a, 'Edge', now());
  assert jsonb_array_length(wwtb.notify_settings(pg_temp.uid('dee')) -> 'devices') = 2, 'device list';

  -- The same browser signed in as someone else moves over.
  perform wwtb.push_subscribe(pg_temp.uid('eve'), 'https://web.push.apple.com/QGabcdefgh123', k, a, 'iPhone', now());
  assert jsonb_array_length(wwtb.notify_settings(pg_temp.uid('dee')) -> 'devices') = 1, 'endpoint moved to the new person';
  perform wwtb.push_unsubscribe(pg_temp.uid('dee'), null, (select id from wwtb.push_subs where label = 'Firefox'));
  assert exists (select 1 from wwtb.push_subs where label = 'Firefox'), 'can''t remove someone else''s device';
  perform wwtb.push_unsubscribe(pg_temp.uid('eve'), 'https://web.push.apple.com/QGabcdefgh123', null);
  assert not exists (select 1 from wwtb.push_subs where endpoint = 'https://web.push.apple.com/QGabcdefgh123'), 'removed by endpoint';

  assert wwtb.push_test(pg_temp.uid('dee'), now()) = 1, 'test queued for my devices';
  assert pg_temp.raises($q$select wwtb.push_test('c8900000-0000-0000-0000-000000000001', now())$q$, 'on its way'), 'tests are spaced out';
  s := public.wwtb_worker_notify_input((select payload from public.jobs where type = 'wwtb_notify' order by id desc limit 1));
  assert s ->> 'url' = '/settings' and jsonb_array_length(s -> 'subs') = 1 and s -> 'subs' -> 0 ->> 'endpoint' = ep, 'test goes to my device';
  delete from public.jobs where type = 'wwtb_notify';
end $$;

-- ------------------------------------------------------------------ what gets pushed and emailed
do $$
declare v jsonb; r jsonb; x jsonb; v_job jsonb; v_id bigint; v_before bigint := (select max(id) from wwtb.messages);
begin
  -- Dee: replies only. Eve: all. Fay: all, but has the chat open right now.
  update wwtb.notify_prefs set email_chat = true, email_chat_last_id = v_before where member_id in (pg_temp.mid('eve'), pg_temp.mid('fay'));
  update wwtb.notify_prefs set email_chat = false where member_id = pg_temp.mid('dee');
  insert into wwtb.presence values (pg_temp.mid('fay'), clock_timestamp()) on conflict (member_id) do update set chat_seen_at = excluded.chat_seen_at;
  update wwtb.presence set chat_seen_at = now() - interval '1 hour' where member_id = pg_temp.mid('eve');

  v := wwtb.chat_send(pg_temp.uid('fay'), 'Anyone seen the new trailer?', null, null, null, now());
  v_job := (select payload from public.jobs where type = 'wwtb_notify' order by id desc limit 1);
  assert v_job ->> 'message_id' = v ->> 'id', 'a chat message queues a push';
  x := public.wwtb_worker_notify_input(v_job);
  assert x ->> 'title' = 'Fay' and x ->> 'body' = 'Anyone seen the new trailer?' and x ->> 'url' = '/chat', 'push text';
  assert jsonb_array_length(x -> 'subs') = 1 and x -> 'subs' -> 0 ->> 'endpoint' like 'https://updates.push.services.mozilla.com/%',
    'only Eve: not the author, not Dee (replies only)';
  assert (x -> 'subs' -> 0 ->> 'unread')::integer >= 1, 'with an unread count for the badge';
  assert (select count(*) from public.jobs where type = 'wwtb_email_chat' and status = 'queued') = 1, 'digest lined up for Eve (Fay sent it)';
  assert (select run_after from public.jobs where type = 'wwtb_email_chat') > now() + interval '14 minutes', 'after 15 minutes away';

  r := wwtb.chat_send(pg_temp.uid('eve'), 'Yes!', (v ->> 'id')::bigint, null, null, now());
  assert public.wwtb_worker_notify_input(jsonb_build_object('message_id', r ->> 'id')) is null, 'Fay has the chat open: no push';
  update wwtb.presence set chat_seen_at = now() - interval '1 minute' where member_id = pg_temp.mid('fay');
  x := public.wwtb_worker_notify_input(jsonb_build_object('message_id', r ->> 'id'));
  assert x ->> 'title' = 'Eve replied', 'reply title';
  assert jsonb_array_length(x -> 'subs') = 1 and x -> 'subs' -> 0 ->> 'endpoint' like 'https://wns2-%', 'Fay away: pushed to her';
  r := wwtb.chat_send(pg_temp.uid('eve'), 'Dee, you in?', (select id from wwtb.messages where body = 'third' order by id desc limit 1), null, null, now());
  x := public.wwtb_worker_notify_input(jsonb_build_object('message_id', r ->> 'id'));
  assert jsonb_path_exists(x, '$.subs[*] ? (@.endpoint starts with "https://fcm.googleapis.com/")'), 'Dee gets replies to her';
  assert (select count(*) from public.jobs where type = 'wwtb_email_chat' and status = 'queued') = 2, 'one digest job per person';

  -- The digest.
  x := public.wwtb_worker_email_chat_input(pg_temp.mid('fay'));
  assert x ->> 'email' = 'fay@example.com' and (x ->> 'count')::integer = 2 and x -> 'messages' -> 0 ->> 'from' = 'Eve', 'Fay''s digest: Eve''s two messages';
  assert x -> 'messages' -> 1 ->> 'body' = 'Dee, you in?', 'oldest first';
  perform public.wwtb_worker_email_chat_done(pg_temp.mid('fay'), (x ->> 'last_id')::bigint);
  assert public.wwtb_worker_email_chat_input(pg_temp.mid('fay')) is null, 'no repeat within 3 hours';
  assert (select count(*) from public.jobs where type = 'wwtb_email_chat' and status = 'queued' and payload ->> 'member_id' = pg_temp.mid('fay')::text) = 1,
    'rescheduled for later instead';
  assert public.wwtb_worker_email_chat_input(pg_temp.mid('eve')) is null, 'Eve replied, so she''s read it: no digest';
  assert public.wwtb_worker_email_chat_input(pg_temp.mid('dee')) is null, 'turned off: no digest';
  assert public.wwtb_worker_notify_input(jsonb_build_object('message_id', -1)) is null, 'unknown message: nothing';

  -- Deleted before the worker got to it: nothing.
  perform wwtb.chat_delete(pg_temp.uid('eve'), (r ->> 'id')::bigint, now());
  assert public.wwtb_worker_notify_input(jsonb_build_object('message_id', r ->> 'id')) is null, 'deleted: no push';

  -- Board: a new board pushes and emails everyone who wants it; topic lines push only.
  delete from public.jobs where type in ('wwtb_notify', 'wwtb_email_board');
  insert into wwtb.weeks (show_date, opens_at, locks_at, show_at, rollover_at, created_at)
  values ('2032-01-02', now(), now() + interval '1 day', now() + interval '1 day', now() + interval '2 days', now());
  select id into v_id from wwtb.messages where kind = 'system' order by id desc limit 1;
  assert exists (select 1 from public.jobs where type = 'wwtb_notify' and payload ->> 'message_id' = v_id::text), 'board push queued';
  v_job := (select payload from public.jobs where type = 'wwtb_email_board');
  assert v_job ->> 'kind' = 'week_opened', 'board email queued';
  x := public.wwtb_worker_email_board_input((v_job ->> 'message_id')::bigint, v_job ->> 'kind');
  assert x ->> 'subject' = 'WWTB: a new board is open' and jsonb_array_length(x -> 'recipients') = 3, 'all three get the email';
  x := public.wwtb_worker_notify_input(jsonb_build_object('message_id', v_id));
  assert x ->> 'title' = 'WWTB board' and jsonb_array_length(x -> 'subs') = 3, 'board push to every device';
  update wwtb.notify_prefs set email_board = false, push_board = false where member_id = pg_temp.mid('dee');
  x := public.wwtb_worker_email_board_input((v_job ->> 'message_id')::bigint, v_job ->> 'kind');
  assert jsonb_array_length(x -> 'recipients') = 2, 'opted out of board email';
  assert jsonb_array_length(public.wwtb_worker_notify_input(jsonb_build_object('message_id', v_id)) -> 'subs') = 2, 'opted out of board push';
  delete from wwtb.messages where id = v_id;
  delete from wwtb.weeks where show_date = '2032-01-02';

  -- Delivery results.
  select id into v_id from wwtb.push_subs where label = 'Edge';
  perform public.wwtb_worker_push_result(array[(select id from wwtb.push_subs where label = 'Chrome on Mac')], array[v_id], null);
  assert not exists (select 1 from wwtb.push_subs where id = v_id), 'gone devices removed';
  assert (select last_ok_at from wwtb.push_subs where label = 'Chrome on Mac') is not null, 'delivered marked';
  select id into v_id from wwtb.push_subs where label = 'Firefox';
  for i in 1..5 loop perform public.wwtb_worker_push_result(null, null, array[v_id]); end loop;
  assert not exists (select 1 from wwtb.push_subs where id = v_id), 'failing devices dropped after 5';
  delete from public.jobs where type in ('wwtb_notify', 'wwtb_email_chat', 'wwtb_email_board');
end $$;

-- ------------------------------------------------------------------ privileges
set role anon;
do $$ begin
  assert pg_temp.raises($q$select public.wwtb_notify_settings()$q$, 'permission denied'), 'anon: no settings';
  assert pg_temp.raises($q$select public.wwtb_chat_hide(1)$q$, 'permission denied'), 'anon: no hide';
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'c8900000-0000-0000-0000-000000000001', 'role', 'authenticated')::text, false);
do $$ begin
  assert public.wwtb_notify_settings() ->> 'email' = 'dee@example.com', 'settings via the API';
  assert jsonb_typeof(public.wwtb_chat_updates(now()) -> 'hidden') = 'array', 'updates via the API (writes presence)';
  assert pg_temp.raises($q$select public.wwtb_worker_notify_input('{}')$q$, 'permission denied'), 'members cannot call worker functions';
  assert pg_temp.raises($q$select public.wwtb_worker_email_chat_input(1)$q$, 'permission denied'), 'members cannot read digests';
  assert pg_temp.raises($q$select * from wwtb.push_subs$q$, 'permission denied'), 'push table not exposed';
end $$;
select set_config('request.jwt.claims', '', false);
reset role;

do $$ begin
  assert (select bool_and(c.relrowsecurity) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'wwtb' and c.relkind = 'r'), 'RLS on every table';
  raise notice 'wwtb notify assertions passed';
end $$;
