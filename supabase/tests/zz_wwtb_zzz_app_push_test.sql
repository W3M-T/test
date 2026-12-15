-- WWTB notifications in the Poddn app (20261221000001): who gets one on their phone, the app
-- switch, tests, and cleaning up dead tokens. Self-contained.

insert into auth.users (id, email, email_confirmed_at) values
  ('c8910000-0000-0000-0000-000000000001', 'gus@example.com', now()),
  ('c8910000-0000-0000-0000-000000000002', 'hal@example.com', now()),
  ('c8910000-0000-0000-0000-000000000003', 'ivy@example.com', now());
insert into wwtb.members (display_name, hue, user_id, linked_at) values
  ('Gus', 10, 'c8910000-0000-0000-0000-000000000001', now()),
  ('Hal', 200, 'c8910000-0000-0000-0000-000000000002', now()),
  ('Ivy', 120, 'c8910000-0000-0000-0000-000000000003', now());
-- Gus and Hal have the Poddn app; Ivy doesn't.
insert into public.push_tokens (user_id, token, platform) values
  ('c8910000-0000-0000-0000-000000000001', 'ExponentPushToken[gus]', 'ios'),
  ('c8910000-0000-0000-0000-000000000002', 'ExponentPushToken[hal]', 'ios');

create temporary table ids2 (k text primary key, v uuid);
insert into ids2 values ('gus', 'c8910000-0000-0000-0000-000000000001'), ('hal', 'c8910000-0000-0000-0000-000000000002'), ('ivy', 'c8910000-0000-0000-0000-000000000003');
grant all on ids2 to public;
create or replace function pg_temp.uid(p text) returns uuid language sql as $$ select v from ids2 where k = p $$;
create or replace function pg_temp.mid(p text) returns integer language sql as $$ select id from wwtb.members where user_id = (select v from ids2 where k = p) $$;
create or replace function pg_temp.raises(p_sql text, p_like text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if position(p_like in sqlerrm) = 0 then raise notice 'unexpected error: %', sqlerrm; return false; end if;
  return true;
end $$;

-- Only our three get anything here.
update wwtb.notify_prefs set push_chat = 'off', push_board = false, push_app = false, email_chat = false, email_board = false
where member_id not in (select id from wwtb.members where user_id::text like 'c8910000-%');
delete from wwtb.push_subs;
delete from public.jobs where type = 'wwtb_notify';

do $$
declare s jsonb; r jsonb; x jsonb; v_hal bigint;
begin
  s := wwtb.notify_settings(pg_temp.uid('gus'));
  assert (s -> 'prefs' ->> 'push_app')::boolean, 'the app switch is on by default';
  assert (s ->> 'app_devices')::int = 1, 'settings count my phones with the Poddn app';

  -- A chat message: queued with no browsers at all, because Hal has the app.
  r := wwtb.chat_send(pg_temp.uid('gus'), 'hello team', null, null, null, now());
  assert exists (select 1 from public.jobs where type = 'wwtb_notify' and payload ->> 'message_id' = r ->> 'id'), 'queued for app phones alone';
  x := public.wwtb_worker_notify_input(jsonb_build_object('message_id', r ->> 'id'));
  assert x ->> 'title' = 'Gus' and x ->> 'url' = '/chat', 'chat copy';
  assert jsonb_array_length(x -> 'subs') = 0, 'no browsers';
  assert jsonb_array_length(x -> 'apps') = 1 and (x -> 'apps' -> 0 ->> 'member_id')::int = pg_temp.mid('hal'), 'only Hal: not the author, Ivy has no app';
  assert x -> 'apps' -> 0 -> 'tokens' = '["ExponentPushToken[hal]"]'::jsonb, 'Hal''s phone';
  assert (x -> 'apps' -> 0 ->> 'unread')::int >= 1, 'unread count for the badge';

  -- Chat open in the app (or a browser): no push.
  insert into wwtb.presence values (pg_temp.mid('hal'), clock_timestamp()) on conflict (member_id) do update set chat_seen_at = excluded.chat_seen_at;
  assert public.wwtb_worker_notify_input(jsonb_build_object('message_id', r ->> 'id')) is null, 'Hal is looking at the chat';
  update wwtb.presence set chat_seen_at = now() - interval '1 hour' where member_id = pg_temp.mid('hal');

  -- The app switch off: nothing queued, nothing sent.
  s := wwtb.notify_update(pg_temp.uid('hal'), '{"push_app": false}', now());
  assert not (s -> 'prefs' ->> 'push_app')::boolean, 'switch saved';
  delete from public.jobs where type = 'wwtb_notify';
  r := wwtb.chat_send(pg_temp.uid('gus'), 'anyone?', null, null, null, now());
  assert not exists (select 1 from public.jobs where type = 'wwtb_notify'), 'no phone wants it: no job';
  assert public.wwtb_worker_notify_input(jsonb_build_object('message_id', r ->> 'id')) is null, 'and nothing to send';
  perform wwtb.notify_update(pg_temp.uid('hal'), '{"push_app": true}', now());
  assert pg_temp.raises($q$select wwtb.notify_update('c8910000-0000-0000-0000-000000000002', '{"push_app": "yes"}', now())$q$, 'not sent correctly'), 'switch must be true/false';

  -- Replies only: Hal hears about replies to him, not everything.
  perform wwtb.notify_update(pg_temp.uid('hal'), '{"push_chat": "replies"}', now());
  r := wwtb.chat_send(pg_temp.uid('gus'), 'general chatter', null, null, null, now());
  assert public.wwtb_worker_notify_input(jsonb_build_object('message_id', r ->> 'id')) is null, 'not a reply to Hal';
  v_hal := (wwtb.chat_send(pg_temp.uid('hal'), 'my take', null, null, null, now()) ->> 'id')::bigint;
  r := wwtb.chat_send(pg_temp.uid('gus'), 'good point', v_hal, null, null, now());
  x := public.wwtb_worker_notify_input(jsonb_build_object('message_id', r ->> 'id'));
  assert x ->> 'title' = 'Gus replied' and (x -> 'apps' -> 0 ->> 'member_id')::int = pg_temp.mid('hal'), 'a reply to Hal reaches his phone';
  perform wwtb.notify_update(pg_temp.uid('hal'), '{"push_chat": "all"}', now());

  -- Board news: everyone with the app and board updates on, author included unless it was them.
  insert into wwtb.messages (kind, member_id, body, created_at) values ('system', pg_temp.mid('ivy'), 'Ivy added “A topic”', now()) returning id into v_hal;
  x := public.wwtb_worker_notify_input(jsonb_build_object('message_id', v_hal));
  assert x ->> 'title' = 'WWTB board' and jsonb_array_length(x -> 'apps') = 2, 'board news to Gus and Hal';
  perform wwtb.notify_update(pg_temp.uid('gus'), '{"push_board": false}', now());
  x := public.wwtb_worker_notify_input(jsonb_build_object('message_id', v_hal));
  assert jsonb_array_length(x -> 'apps') = 1, 'Gus turned board updates off';

  -- Tests: the app counts as a device.
  assert wwtb.push_test(pg_temp.uid('gus'), now()) = 1, 'test with only the app';
  x := public.wwtb_worker_notify_input((select payload from public.jobs where type = 'wwtb_notify' order by id desc limit 1));
  assert x ->> 'tag' = 'wwtb-test' and x -> 'apps' -> 0 -> 'tokens' = '["ExponentPushToken[gus]"]'::jsonb, 'test goes to Gus''s phone';
  assert pg_temp.raises($q$select wwtb.push_test('c8910000-0000-0000-0000-000000000003', now())$q$, 'Turn on notifications'), 'Ivy has nothing to test';

  -- Phones Expo says are gone are removed.
  perform public.wwtb_worker_app_push_gone(array['ExponentPushToken[hal]']);
  assert not exists (select 1 from public.push_tokens where token = 'ExponentPushToken[hal]'), 'dead token removed';
  assert exists (select 1 from public.push_tokens where token = 'ExponentPushToken[gus]'), 'others kept';
end $$;

set role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'c8910000-0000-0000-0000-000000000001', 'role', 'authenticated')::text, false);
do $$ begin
  assert (public.wwtb_notify_settings() -> 'prefs' ->> 'push_app') is not null, 'settings via the API include the app switch';
  assert pg_temp.raises($q$select public.wwtb_worker_app_push_gone(array['x'])$q$, 'permission denied'), 'members cannot delete tokens';
  assert pg_temp.raises($q$select wwtb.app_targets(true, 1, null)$q$, 'permission denied'), 'targets not exposed';
end $$;
select set_config('request.jwt.claims', '', false);
reset role;

do $$ begin raise notice 'wwtb app push assertions passed'; end $$;
