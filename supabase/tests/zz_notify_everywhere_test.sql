-- Poddn notifications everywhere (20261213000001): browser push devices, test pushes, email
-- choices, email digests and one-click unsubscribe. Self-contained.

insert into auth.users (id, email, email_confirmed_at) values
  ('d1000000-0000-0000-0000-000000000001', 'Ann@Example.com', now()),
  ('d1000000-0000-0000-0000-000000000002', 'bo@example.com', now()),
  ('d1000000-0000-0000-0000-000000000003', 'cy@example.com', null);

create or replace function pg_temp.as_user(p text) returns void language sql as $$
  select set_config('request.jwt.claims', case when p is null then '' else json_build_object('sub', p, 'role', 'authenticated')::text end, false)
$$;
create or replace function pg_temp.raises(p_sql text, p_like text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if position(p_like in sqlerrm) = 0 then raise notice 'unexpected error: %', sqlerrm; return false; end if;
  return true;
end $$;

-- Only our people's notifications count here.
update public.notifications set emailed_at = now(), pushed_at = coalesce(pushed_at, now());
delete from public.email_digests;

-- ------------------------------------------------------------------ browser push devices
do $$
declare ann uuid := 'd1000000-0000-0000-0000-000000000001'; bo uuid := 'd1000000-0000-0000-0000-000000000002';
  key text := repeat('A', 87); au text := repeat('b', 22);
begin
  perform pg_temp.as_user(ann::text);
  perform public.web_push_subscribe('https://fcm.googleapis.com/fcm/send/abc12345', key, au, 'Chrome on Mac');
  perform public.web_push_subscribe('https://fcm.googleapis.com/fcm/send/abc12345', key, au, 'Chrome on Mac');
  assert (select count(*) from public.web_push_subs where user_id = ann) = 1, 'subscribing again keeps one device';
  assert pg_temp.raises($q$select public.web_push_subscribe('https://evil.example.com/push/abc12345', repeat('A', 87), repeat('b', 22), '')$q$, 'isn''t supported'),
    'only browser push services are accepted';
  for i in 1..12 loop
    perform public.web_push_subscribe('https://updates.push.services.mozilla.com/wpush/v2/dev' || lpad(i::text, 4, '0'), key, au, '');
  end loop;
  assert (select count(*) from public.web_push_subs where user_id = ann) = 10, 'at most 10 browsers per person';

  -- The same browser, now signed in as Bo, moves to Bo.
  perform pg_temp.as_user(bo::text);
  perform public.web_push_subscribe('https://updates.push.services.mozilla.com/wpush/v2/dev0012', key, au, 'Firefox');
  assert (select user_id from public.web_push_subs where endpoint like '%dev0012') = bo, 'a browser follows whoever turned push on last';
  perform public.web_push_unsubscribe('https://updates.push.services.mozilla.com/wpush/v2/dev0012');
  assert not exists (select 1 from public.web_push_subs where user_id = bo), 'turning it off forgets the browser';

  -- Ann can't turn off Bo's devices (or anyone's).
  perform public.web_push_subscribe('https://web.push.apple.com/QbobsPhone123', key, au, 'Safari');
  perform pg_temp.as_user(ann::text);
  perform public.web_push_unsubscribe('https://web.push.apple.com/QbobsPhone123');
  assert exists (select 1 from public.web_push_subs where user_id = bo), 'unsubscribe only touches your own';
  perform pg_temp.as_user(null);
  assert pg_temp.raises($q$select public.web_push_subscribe('https://fcm.googleapis.com/fcm/send/zzz12345', repeat('A', 87), repeat('b', 22), '')$q$, 'Sign in first'),
    'signed-out people can''t subscribe';
end $$;

-- ------------------------------------------------------------------ push batches include browsers
do $$
declare ann uuid := 'd1000000-0000-0000-0000-000000000001'; bo uuid := 'd1000000-0000-0000-0000-000000000002';
  v jsonb; item jsonb; ids bigint[];
begin
  perform pg_temp.as_user(null);
  perform public.claim_push_batch(500);
  insert into public.notifications (user_id, actor_id, type) values (ann, bo, 'follow');
  v := public.claim_push_batch(100);
  select x into item from jsonb_array_elements(v) x where x ->> 'user_id' = ann::text;
  assert item is not null, 'browser-only people get push now';
  assert jsonb_array_length(item -> 'web') = 9, 'with every browser they turned it on for (one moved to Bo)';
  assert item ->> 'actor_handle' is not null, 'and who did it, for the link';
  assert item -> 'tokens' = 'null'::jsonb, 'no phone app devices';

  -- Gone browsers are forgotten, failing ones after 10 failures in a row.
  select array_agg(id order by id) into ids from public.web_push_subs where user_id = ann;
  perform public.web_push_result(array[ids[1]], array[ids[2]], array[ids[3]]);
  assert (select last_ok_at is not null from public.web_push_subs where id = ids[1]), 'delivered is recorded';
  assert not exists (select 1 from public.web_push_subs where id = ids[2]), 'gone is forgotten';
  assert (select failures from public.web_push_subs where id = ids[3]) = 1, 'failed counts';
  for i in 1..9 loop perform public.web_push_result(null, null, array[ids[3]]); end loop;
  assert not exists (select 1 from public.web_push_subs where id = ids[3]), '10 failures in a row: forgotten';

  -- Test pushes: one a minute, sent with the next batch, never in the inbox.
  perform pg_temp.as_user(ann::text);
  v := public.push_test();
  assert (v ->> 'browsers')::int = 7, 'the test says where it goes';
  assert pg_temp.raises('select public.push_test()', 'Try again in a minute'), 'one test a minute';
  perform pg_temp.as_user(null);
  v := public.claim_push_batch(100);
  assert (select count(*) from jsonb_array_elements(v) x where x ->> 'type' = 'test' and x ->> 'user_id' = ann::text) = 1, 'the test goes out';
  assert public.claim_push_batch(100) = '[]'::jsonb, 'once';
  assert not exists (select 1 from public.notifications where user_id = ann and type::text = 'test'), 'not an inbox item';
end $$;

-- ------------------------------------------------------------------ email choices
do $$
declare s jsonb;
begin
  perform pg_temp.as_user('d1000000-0000-0000-0000-000000000002');
  s := public.get_my_settings();
  assert s -> 'email' = '{"replies": true, "comments": true, "follows": true, "likes": false, "moderation": true}'::jsonb, 'email defaults';
  s := public.update_my_settings('{"email": {"follows": false, "bogus": true, "likes": "yes"}, "push": {"likes": true}}');
  assert (s -> 'email' ->> 'follows')::boolean = false and s -> 'email' -> 'bogus' is null and (s -> 'email' ->> 'likes')::boolean = false,
    'only known kinds, only true/false';
  assert (s -> 'push' ->> 'likes')::boolean, 'push choices still save alongside';
  s := public.update_my_settings('{"narrator": true}');
  assert (s -> 'email' ->> 'follows')::boolean = false, 'other changes keep the email choices';
  perform pg_temp.as_user(null);
end $$;

-- ------------------------------------------------------------------ email digests
do $$
declare ann uuid := 'd1000000-0000-0000-0000-000000000001'; bo uuid := 'd1000000-0000-0000-0000-000000000002';
  cy uuid := 'd1000000-0000-0000-0000-000000000003'; v jsonb; d jsonb;
begin
  update public.notifications set emailed_at = now() where emailed_at is null;

  -- Too new: wait, in case they see it in the app first.
  insert into public.notifications (user_id, actor_id, type, created_at) values (ann, bo, 'follow', now() - interval '5 minutes');
  assert public.claim_email_digests(50) = '[]'::jsonb, 'nothing under 30 minutes old';

  -- Read in the app in time: no email.
  insert into public.notifications (user_id, actor_id, type, created_at, read_at) values (ann, bo, 'comment', now() - interval '1 hour', now());
  assert public.claim_email_digests(50) = '[]'::jsonb, 'nothing already read';

  -- Unread after 30 minutes: a digest, with everything pending (the new one too), likes left out.
  insert into public.notifications (user_id, actor_id, type, created_at) values
    (ann, bo, 'comment', now() - interval '40 minutes'),
    (ann, bo, 'like', now() - interval '50 minutes');
  v := public.claim_email_digests(50);
  assert jsonb_array_length(v) = 1, 'one digest';
  d := v -> 0;
  assert d ->> 'email' = 'ann@example.com', 'to their address (lowercased)';
  assert (d ->> 'count')::int = 2, 'the comment and the follow, not the like';
  assert d -> 'items' -> 0 ->> 'type' = 'follow', 'newest first';
  assert not exists (select 1 from public.notifications where user_id = ann and emailed_at is null and read_at is null), 'all unread marked, the like too';

  -- At most one digest every 6 hours.
  insert into public.notifications (user_id, actor_id, type, created_at) values (ann, bo, 'reply', now() - interval '1 hour');
  assert public.claim_email_digests(50) = '[]'::jsonb, 'not again so soon';
  update public.email_digests set last_sent_at = now() - interval '7 hours' where user_id = ann;
  assert jsonb_array_length(public.claim_email_digests(50)) = 1, 'after 6 hours, the next one';

  -- Kinds they turned off, unconfirmed addresses and banned accounts get nothing.
  insert into public.notifications (user_id, actor_id, type, created_at) values (bo, ann, 'follow', now() - interval '1 hour');
  assert public.claim_email_digests(50) = '[]'::jsonb, 'Bo turned follow emails off';
  insert into public.notifications (user_id, actor_id, type, created_at) values (cy, ann, 'comment', now() - interval '1 hour');
  assert public.claim_email_digests(50) = '[]'::jsonb, 'unconfirmed address';
  insert into public.notifications (user_id, actor_id, type, created_at) values (bo, ann, 'comment', now() - interval '1 hour');
  update public.profiles set banned_at = now() where id = bo;
  assert public.claim_email_digests(50) = '[]'::jsonb, 'banned account';
  update public.profiles set banned_at = null where id = bo;
  assert jsonb_array_length(public.claim_email_digests(50)) = 1, 'Bo''s comment once unbanned';

  -- Older than 3 days: dropped for good.
  insert into public.notifications (user_id, actor_id, type, created_at) values (ann, bo, 'comment', now() - interval '4 days');
  update public.email_digests set last_sent_at = now() - interval '7 hours';
  assert public.claim_email_digests(50) = '[]'::jsonb, 'stale news isn''t emailed';
  assert not exists (select 1 from public.notifications where emailed_at is null and created_at < now() - interval '3 days'), 'and is marked';

  -- One-click unsubscribe turns every kind off.
  assert public.email_unsubscribe(ann), 'unsubscribed';
  assert not public.email_unsubscribe('d1000000-0000-0000-0000-0000000000ff'), 'unknown account';
  insert into public.notifications (user_id, actor_id, type, created_at) values (ann, bo, 'reply', now() - interval '1 hour');
  assert public.claim_email_digests(50) = '[]'::jsonb, 'no more emails after unsubscribing';
end $$;

-- ------------------------------------------------------------------ permissions
set role authenticated;
do $$
begin
  assert pg_temp.raises('select public.claim_email_digests(1)', 'permission denied'), 'digests are worker-only';
  assert pg_temp.raises('select public.email_unsubscribe(''d1000000-0000-0000-0000-000000000001'')', 'permission denied'), 'unsubscribe is server-only';
  assert pg_temp.raises('select public.web_push_result(null, null, null)', 'permission denied'), 'push results are worker-only';
  assert pg_temp.raises('select * from public.web_push_subs', 'permission denied'), 'devices aren''t readable';
end $$;
reset role;
select set_config('request.jwt.claims', '', false);
