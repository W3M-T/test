-- Record from Alexa (20261214000001): request_record_prompt() queues a "tap to record" push and
-- claim_push_batch() sends it as type 'record'. Self-contained.

insert into auth.users (id, email) values
  ('ec000000-0000-0000-0000-000000000001', 'rec-listener@example.com'),
  ('ec000000-0000-0000-0000-000000000002', 'rec-author@example.com'),
  ('ec000000-0000-0000-0000-000000000003', 'rec-nodevice@example.com');
insert into public.blurbs (id, author_id, status, is_anonymous, raw_path, duration_ms, title) values
  ('ec100000-0000-0000-0000-000000000001', 'ec000000-0000-0000-0000-000000000002', 'ready', false, 'x', 30000, 'Bedtime wars'),
  ('ec100000-0000-0000-0000-000000000002', 'ec000000-0000-0000-0000-000000000002', 'ready', true, 'x', 30000, 'A secret'),
  ('ec100000-0000-0000-0000-000000000003', 'ec000000-0000-0000-0000-000000000002', 'removed', false, 'x', 30000, 'Gone');
insert into public.push_tokens (user_id, token, platform) values
  ('ec000000-0000-0000-0000-000000000001', 'ExponentPushToken[rec1]', 'ios');

create or replace function pg_temp.raises(p_sql text, p_like text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if position(p_like in sqlerrm) = 0 then raise notice 'unexpected error: %', sqlerrm; return false; end if;
  return true;
end $$;

do $$
declare me uuid := 'ec000000-0000-0000-0000-000000000001'; nodev uuid := 'ec000000-0000-0000-0000-000000000003';
  pod uuid := 'ec100000-0000-0000-0000-000000000001'; anon_pod uuid := 'ec100000-0000-0000-0000-000000000002';
  gone uuid := 'ec100000-0000-0000-0000-000000000003';
  v jsonb; item jsonb;
begin
  perform public.claim_push_batch(500); -- start from an empty queue

  -- A reply prompt for a pod that's up: queued, and sent once as type 'record'.
  v := public.request_record_prompt(me, pod, 'alexa');
  assert (v ->> 'queued')::boolean and (v ->> 'app_devices')::int = 1 and v ->> 'reply_to' = pod::text, 'queued with the pod';
  -- "I have a thought" right after: the waiting push now opens a new pod, and there's still one.
  v := public.request_record_prompt(me, null, 'alexa');
  assert (v ->> 'queued')::boolean and v -> 'reply_to' = 'null'::jsonb, 'the latest ask wins';
  assert (select count(*) from public.record_prompts where user_id = me and pushed_at is null) = 1, 'one push, not two';
  assert (select reply_to from public.record_prompts where user_id = me and pushed_at is null) is null, 'retargeted to a new pod';
  -- And "reply" again: back to the pod.
  v := public.request_record_prompt(me, pod, 'alexa');
  assert v ->> 'reply_to' = pod::text and (select reply_to from public.record_prompts where user_id = me and pushed_at is null) = pod, 'retargeted to the pod';
  v := public.claim_push_batch(100);
  select x into item from jsonb_array_elements(v) x where x ->> 'type' = 'record';
  assert item is not null, 'the prompt goes out';
  assert item ->> 'user_id' = me::text and item ->> 'reply_to' = pod::text and item ->> 'blurb_title' = 'Bedtime wars', 'with the pod';
  assert item ->> 'actor_name' is not null and item ->> 'actor_handle' = (select handle from public.profiles where id = 'ec000000-0000-0000-0000-000000000002') and item ->> 'message' = 'alexa', 'and who it replies to, from Alexa';
  assert item -> 'blurb_id' = 'null'::jsonb, 'never as a pod notification (the app opens the recorder)';
  assert item -> 'tokens' = '["ExponentPushToken[rec1]"]'::jsonb, 'to the phone app';
  assert public.claim_push_batch(100) = '[]'::jsonb, 'once';
  assert not exists (select 1 from public.notifications where user_id = me), 'not an inbox item';

  -- Anonymous pods never name the speaker; a pod that's down becomes a new pod.
  update public.record_prompts set created_at = created_at - interval '1 minute';
  perform public.request_record_prompt(me, anon_pod, 'alexa');
  select x into item from jsonb_array_elements(public.claim_push_batch(100)) x where x ->> 'type' = 'record';
  assert item ->> 'reply_to' = anon_pod::text and item -> 'actor_name' = 'null'::jsonb and item -> 'actor_handle' = 'null'::jsonb, 'anonymous stays anonymous';
  update public.record_prompts set created_at = created_at - interval '1 minute';
  v := public.request_record_prompt(me, gone, 'alexa');
  assert v -> 'reply_to' = 'null'::jsonb, 'a removed pod is not replied to';
  select x into item from jsonb_array_elements(public.claim_push_batch(100)) x where x ->> 'type' = 'record';
  assert item -> 'reply_to' = 'null'::jsonb and item -> 'blurb_title' = 'null'::jsonb, 'it records a new pod instead';

  -- No phone or browser: nothing queued, and the caller hears why.
  v := public.request_record_prompt(nodev, null, 'alexa');
  assert not (v ->> 'queued')::boolean and (v ->> 'app_devices')::int = 0 and (v ->> 'browsers')::int = 0, 'nothing to reach';
  assert not exists (select 1 from public.record_prompts where user_id = nodev), 'nothing queued';

  -- A missed push can be asked for again right away (it was already sent), up to 6 a minute.
  delete from public.record_prompts where user_id = me;
  for i in 1..6 loop
    v := public.request_record_prompt(me, null, 'alexa');
    assert (v ->> 'queued')::boolean, 'asking again after a push went out sends another';
    perform public.claim_push_batch(100);
  end loop;
  v := public.request_record_prompt(me, null, 'alexa');
  assert not (v ->> 'queued')::boolean, 'the 7th in a minute is not sent';
  delete from public.record_prompts where user_id = me;

  -- Stale prompts (the person has walked away) are never sent.
  update public.record_prompts set created_at = created_at - interval '1 minute';
  perform public.request_record_prompt(me, null, 'alexa');
  update public.record_prompts set created_at = now() - interval '6 minutes' where pushed_at is null;
  assert not exists (select 1 from jsonb_array_elements(public.claim_push_batch(100)) x where x ->> 'type' = 'record'), 'too old to send';

  assert pg_temp.raises($q$select public.request_record_prompt('ec000000-0000-0000-0000-0000000000ff', null, 'alexa')$q$, 'No such account'), 'unknown accounts';
end $$;

-- Service role only: people can't push record buttons to anyone.
do $$
begin
  assert not has_function_privilege('anon', 'public.request_record_prompt(uuid, uuid, text)', 'execute'), 'not anon';
  assert not has_function_privilege('authenticated', 'public.request_record_prompt(uuid, uuid, text)', 'execute'), 'not signed-in people';
  assert has_function_privilege('service_role', 'public.request_record_prompt(uuid, uuid, text)', 'execute'), 'the Alexa endpoint can';
  assert not has_function_privilege('authenticated', 'public.claim_push_batch(integer)', 'execute'), 'claim stays service-role only';
  assert not has_table_privilege('authenticated', 'public.record_prompts', 'select'), 'the table is private';
end $$;

delete from public.record_prompts;
