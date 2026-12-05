-- Phase 0 safety, integrity and lifecycle (20261203 migrations). Includes the scope agent's probes.
create or replace function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, false);
$$;
create or replace function pg_temp.as_service() returns void language sql as $$
  select set_config('request.jwt.claims', '{"role":"service_role"}', false);
$$;
create or replace function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', '{"role":"anon"}', false);
$$;

-- ---------------------------------------------------------------- fixture
--   mod ..01 · alice ..02 · bob ..03 · carol ..04 · kid ..05 · dave ..06 · teen ..07 · newbie ..08
insert into auth.users (id, email) values
  ('30000000-0000-0000-0000-000000000001', 'mod@example.com'),
  ('30000000-0000-0000-0000-000000000002', 'alice@example.com'),
  ('30000000-0000-0000-0000-000000000003', 'bob@example.com'),
  ('30000000-0000-0000-0000-000000000004', 'carol@example.com'),
  ('30000000-0000-0000-0000-000000000005', 'kid@example.com'),
  ('30000000-0000-0000-0000-000000000006', 'dave@example.com'),
  ('30000000-0000-0000-0000-000000000007', 'teen@example.com'),
  ('30000000-0000-0000-0000-000000000008', 'newbie@example.com');
insert into public.user_private (user_id, birthdate, age_confirmed_at) values
  ('30000000-0000-0000-0000-000000000001', '1985-01-01', now()),
  ('30000000-0000-0000-0000-000000000002', '1990-01-01', now()),
  ('30000000-0000-0000-0000-000000000003', '1991-01-01', now()),
  ('30000000-0000-0000-0000-000000000004', '1992-01-01', now()),
  ('30000000-0000-0000-0000-000000000007', (current_date - interval '16 years')::date, now());
update public.profiles set created_at = now() - interval '10 days'
  where id in ('30000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000003',
               '30000000-0000-0000-0000-000000000004', '30000000-0000-0000-0000-000000000007');
update public.profiles set role = 'moderator' where id = '30000000-0000-0000-0000-000000000001';

select pg_temp.as_user('30000000-0000-0000-0000-000000000002');
set role authenticated;
select public.create_blurb('31000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002/n1.m4a', 40000, null, 'technology');
select public.create_blurb('31000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002/a1.m4a', 40000, null, 'career', true);
reset role;
select pg_temp.as_user('30000000-0000-0000-0000-000000000004');
set role authenticated;
select public.create_blurb('31000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000004/l1.m4a', 180000, null, 'science');
select public.create_blurb('31000000-0000-0000-0000-000000000004', '30000000-0000-0000-0000-000000000004/l2.m4a', 180000, null, 'science');
select public.create_blurb('31000000-0000-0000-0000-000000000011', '30000000-0000-0000-0000-000000000004/l3.m4a', 180000, null, 'science');
select public.create_blurb('31000000-0000-0000-0000-000000000012', '30000000-0000-0000-0000-000000000004/l4.m4a', 180000, null, 'science');
select public.create_blurb('31000000-0000-0000-0000-000000000013', '30000000-0000-0000-0000-000000000004/l5.m4a', 180000, null, 'science');
select public.create_blurb('31000000-0000-0000-0000-000000000015', '30000000-0000-0000-0000-000000000004/l6.m4a', 180000, null, 'science');
select public.create_blurb('31000000-0000-0000-0000-000000000016', '30000000-0000-0000-0000-000000000004/l7.m4a', 180000, null, 'science');
select public.create_blurb('31000000-0000-0000-0000-000000000017', '30000000-0000-0000-0000-000000000004/l8.m4a', 180000, null, 'science');
do $$ begin
  begin
    perform public.create_blurb('31000000-0000-0000-0000-000000000014', '30000000-0000-0000-0000-000000000004/l9.m4a', 180001, null, 'science');
    assert false, 'pods over 3 minutes are refused';
  exception when sqlstate '22023' then null; end;
end $$;
reset role;
select pg_temp.as_user('30000000-0000-0000-0000-000000000003');
set role authenticated;
select public.create_blurb('31000000-0000-0000-0000-000000000006', '30000000-0000-0000-0000-000000000003/b1.m4a', 30000, null, 'sports');
reset role;
update public.blurbs set status = 'ready', audio_url = 'https://cdn.example/' || id || '.m4a',
  audio_path = 'blurbs/' || id || '.m4a', transcript = 'fixture transcript', title = 'Fixture ' || right(id::text, 2)
where id::text like '31000000-%';
select pg_temp.as_user('30000000-0000-0000-0000-000000000004');
set role authenticated;
select public.create_blurb('31000000-0000-0000-0000-000000000005', '30000000-0000-0000-0000-000000000004/r1.m4a', 20000, null, 'technology', false, '31000000-0000-0000-0000-000000000001');
reset role;
update public.blurbs set status = 'ready', audio_url = 'https://cdn.example/' || id || '.m4a',
  audio_path = 'blurbs/' || id || '.m4a', transcript = 'fixture transcript', title = 'Fixture ' || right(id::text, 2)
where id = '31000000-0000-0000-0000-000000000005';

-- ---------------------------------------------------------------- age gate + onboarding
select pg_temp.as_user('30000000-0000-0000-0000-000000000005');
set role authenticated;
do $$
declare r jsonb;
begin
  r := public.complete_onboarding('kiddo', 'Kid', array['gaming'], (current_date - interval '10 years')::date);
  assert not (r ->> 'ok')::boolean and r ->> 'code' = 'underage', 'under 13 rejected';
  r := public.complete_onboarding('kiddo', 'Kid', array['gaming'], '1990-01-01');
  assert r ->> 'code' = 'underage', 'age gate cannot be retried with another date';
  begin
    insert into public.likes (user_id, blurb_id) values ('30000000-0000-0000-0000-000000000005', '31000000-0000-0000-0000-000000000001');
    assert false, 'under-age account cannot like';
  exception when insufficient_privilege then
    assert sqlerrm like 'You need to be 13%', 'age message: ' || sqlerrm;
  end;
end $$;
reset role;

select pg_temp.as_user('30000000-0000-0000-0000-000000000006');
set role authenticated;
do $$
declare r jsonb;
begin
  begin
    perform public.complete_onboarding('dave.voice', 'Dave', array['technology'], current_date + 1);
    assert false, 'future birthdate rejected';
  exception when invalid_parameter_value then null; end;
  r := public.complete_onboarding('Dave.Voice', 'Dave', array['technology', 'bogus'], '1990-02-02');
  assert (r ->> 'ok')::boolean and r ->> 'handle' = 'dave.voice', 'onboarded';
  assert r -> 'topics' = '["technology"]'::jsonb, 'unknown topics dropped';
  -- Anonymous posting: account too new.
  begin
    perform public.create_blurb(gen_random_uuid(), '30000000-0000-0000-0000-000000000006/x.m4a', 20000, null, null, true);
    assert false, 'new accounts cannot post anonymously';
  exception when insufficient_privilege then
    assert sqlerrm like 'Anonymous posting unlocks%', sqlerrm;
  end;
end $$;
reset role;
do $$ begin
  assert (select onboarded_at is not null from public.profiles where id = '30000000-0000-0000-0000-000000000006'), 'onboarded_at set server-side';
end $$;

select pg_temp.as_user('30000000-0000-0000-0000-000000000002');
set role authenticated;
do $$ begin
  assert public.get_profile('30000000-0000-0000-0000-000000000005') is null, 'under-age profile invisible';
end $$;
reset role;

-- ---------------------------------------------------------------- posting rules
select pg_temp.as_user('30000000-0000-0000-0000-000000000007');
set role authenticated;
do $$ begin
  begin
    perform public.create_blurb(gen_random_uuid(), '30000000-0000-0000-0000-000000000007/x.m4a', 20000, null, null, true);
    assert false, 'minors cannot post anonymously';
  exception when insufficient_privilege then
    assert sqlerrm like 'Anonymous posting is for people 18%', sqlerrm;
  end;
end $$;
reset role;
select pg_temp.as_user('30000000-0000-0000-0000-000000000008');
set role authenticated;
do $$ begin
  begin
    perform public.create_blurb(gen_random_uuid(), '30000000-0000-0000-0000-000000000008/x.m4a', 20000);
    assert false, 'must finish onboarding before posting';
  exception when insufficient_privilege then
    assert sqlerrm = 'Finish setting up your account first.', sqlerrm;
  end;
end $$;
reset role;
select pg_temp.as_user('30000000-0000-0000-0000-000000000002');
set role authenticated;
do $$ begin
  perform public.create_blurb('31000000-0000-0000-0000-000000000007', '30000000-0000-0000-0000-000000000002/a2.m4a', 20000, null, null, true);
  perform public.create_blurb('31000000-0000-0000-0000-000000000008', '30000000-0000-0000-0000-000000000002/a3.m4a', 20000, null, null, true);
  -- Retrying the same id is a no-op success (stable ids make uploads idempotent).
  assert public.create_blurb('31000000-0000-0000-0000-000000000008', '30000000-0000-0000-0000-000000000002/a3.m4a', 20000, null, null, true)
    = '31000000-0000-0000-0000-000000000008', 'idempotent create';
  begin
    perform public.create_blurb('31000000-0000-0000-0000-000000000009', '30000000-0000-0000-0000-000000000002/a4.m4a', 20000, null, null, true);
    assert false, 'anonymous daily limit';
  exception when sqlstate '53400' then null; end;
  -- Captions can't be edited after publication.
  begin
    perform public.update_blurb('31000000-0000-0000-0000-000000000001', 'new caption');
    assert false, 'no caption edits after publish';
  exception when insufficient_privilege then null; end;
  perform public.update_blurb('31000000-0000-0000-0000-000000000001', null, null, 'science');
end $$;
reset role;
update public.blurbs set topic = 'technology' where id = '31000000-0000-0000-0000-000000000001';

-- ---------------------------------------------------------------- forged listens / shares (B6)
select pg_temp.as_anon();
set role anon;
do $$ begin
  for i in 1..100 loop
    perform public.record_listen('31000000-0000-0000-0000-000000000001', 30000, true, false, 'feed', 'forged-' || i, null);
  end loop;
  perform public.record_listen('31000000-0000-0000-0000-000000000001', 30000, true, false, 'feed', null, '30000000-0000-0000-0000-000000000003');
  for i in 1..50 loop perform public.record_share('31000000-0000-0000-0000-000000000001', 'link'); end loop;
end $$;
reset role;
do $$
declare b public.blurbs;
begin
  select * into b from public.blurbs where id = '31000000-0000-0000-0000-000000000001';
  assert b.listen_count = 0 and b.completion_count = 0 and b.share_count = 0, 'anon cannot move ranked counters';
  assert b.anon_play_count = 101, 'anon plays still shown: ' || b.anon_play_count;
end $$;

-- Plausibility: one person can't report more than 22 minutes of listening in 10 minutes.
-- Seven full 3-minute pods (21 min) count; an eighth (24 min) is ignored.
select pg_temp.as_user('30000000-0000-0000-0000-000000000003');
set role authenticated;
select public.record_listen('31000000-0000-0000-0000-000000000011', 180000, true, false, 'feed');
select public.record_listen('31000000-0000-0000-0000-000000000012', 180000, true, false, 'feed');
select public.record_listen('31000000-0000-0000-0000-000000000013', 180000, true, false, 'feed');
select public.record_listen('31000000-0000-0000-0000-000000000015', 180000, true, false, 'feed');
select public.record_listen('31000000-0000-0000-0000-000000000016', 180000, true, false, 'feed');
select public.record_listen('31000000-0000-0000-0000-000000000017', 180000, true, false, 'feed');
select public.record_listen('31000000-0000-0000-0000-000000000003', 180000, true, false, 'feed');
select public.record_listen('31000000-0000-0000-0000-000000000004', 180000, true, false, 'feed');
select public.record_share('31000000-0000-0000-0000-000000000003', 'link');
select public.record_share('31000000-0000-0000-0000-000000000003', 'link');
reset role;
do $$ begin
  assert (select listen_count from public.blurbs where id = '31000000-0000-0000-0000-000000000003') = 1, 'long listens counted up to the limit';
  assert (select listen_count from public.blurbs where id = '31000000-0000-0000-0000-000000000004') = 0, 'implausible listen ignored';
  assert (select share_count from public.blurbs where id = '31000000-0000-0000-0000-000000000003') = 1, 'one share per person per hour';
end $$;

-- ---------------------------------------------------------------- comments fixture
select pg_temp.as_user('30000000-0000-0000-0000-000000000004');
set role authenticated;
insert into public.comments (id, blurb_id, author_id, body) values
  ('32000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000004', 'Carol was here');
reset role;
select pg_temp.as_user('30000000-0000-0000-0000-000000000002');
set role authenticated;
insert into public.comments (id, blurb_id, author_id, body) values
  ('32000000-0000-0000-0000-000000000002', '31000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000002', 'Alice comment');
reset role;
do $$ begin
  assert (select count(*) from public.jobs where type = 'moderate_comment'
          and payload ->> 'comment_id' in ('32000000-0000-0000-0000-000000000001', '32000000-0000-0000-0000-000000000002')) = 2,
    'every comment is queued for screening';
end $$;

-- ---------------------------------------------------------------- reports
select pg_temp.as_user('30000000-0000-0000-0000-000000000003');
set role authenticated;
do $$
declare r jsonb;
begin
  r := public.report_content('blurb', '31000000-0000-0000-0000-000000000001', 'spam', 'buy followers');
  assert (r ->> 'ok')::boolean and not (r ->> 'duplicate')::boolean, 'first report';
  for i in 1..199 loop
    r := public.report_content('blurb', '31000000-0000-0000-0000-000000000001', 'spam');
  end loop;
  assert (r ->> 'duplicate')::boolean, 'duplicates acknowledged';
  perform public.report_content('blurb', '31000000-0000-0000-0000-000000000002', 'harassment');
  perform public.report_content('comment', '32000000-0000-0000-0000-000000000002', 'child_safety', 'urgent');
  perform public.report_content('profile', '30000000-0000-0000-0000-000000000004', 'impersonation');
  begin
    perform public.report_content('blurb', '31000000-0000-0000-0000-000000000001', 'because');
    assert false, 'bad reason';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.report_content('blurb', gen_random_uuid(), 'spam');
    assert false, 'missing target';
  exception when no_data_found then null; end;
  begin
    insert into public.reports (reporter_id, blurb_id, target_type, target_id, reason)
    values ('30000000-0000-0000-0000-000000000003', '31000000-0000-0000-0000-000000000006', 'blurb', '31000000-0000-0000-0000-000000000006', 'spam');
    assert false, 'reports only through report_content';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.reports where reporter_id = '30000000-0000-0000-0000-000000000003'
          and target_id = '31000000-0000-0000-0000-000000000001') = 1, '200 identical reports collapse to 1';
end $$;

-- ---------------------------------------------------------------- blocks (B8: no anonymity oracle)
select pg_temp.as_user('30000000-0000-0000-0000-000000000003');
set role authenticated;
do $$
declare ids uuid[];
  v_block uuid;
begin
  perform public.block_user('30000000-0000-0000-0000-000000000002');
  ids := array(select id from public.get_feed('for_you', null, 50));
  assert not ('31000000-0000-0000-0000-000000000001' = any (ids)), 'profile block hides named posts';
  assert '31000000-0000-0000-0000-000000000002' = any (ids), 'profile block does not touch anonymous posts';
  assert (select count(*) from public.get_blurb('31000000-0000-0000-0000-000000000001')) = 0, 'named post hidden';
  perform public.unblock('profile', '30000000-0000-0000-0000-000000000002');

  perform public.block_anonymous_author('31000000-0000-0000-0000-000000000002');
  ids := array(select id from public.get_feed('for_you', null, 50));
  assert not ('31000000-0000-0000-0000-000000000002' = any (ids)), 'anonymous block hides that author''s anonymous posts';
  assert '31000000-0000-0000-0000-000000000001' = any (ids), 'anonymous block never hides named posts (no oracle)';
  assert (select count(*) from public.get_blocked()) = 1, 'listed';
  select (j ->> 'id')::uuid into v_block from public.get_blocked() j where j ->> 'kind' = 'anonymous' and j -> 'profile' = 'null'::jsonb;
  assert v_block is not null, 'anonymous block listed without identity';
  perform public.unblock('anonymous', v_block);
  assert (select count(*) from public.get_blocked()) = 0, 'unblocked';
  begin
    perform public.block_user('30000000-0000-0000-0000-000000000003');
    assert false, 'cannot block self';
  exception when invalid_parameter_value then null; end;
end $$;
reset role;

-- ---------------------------------------------------------------- avatar URLs (B7)
select pg_temp.as_user('30000000-0000-0000-0000-000000000002');
set role authenticated;
do $$ begin
  begin
    update public.profiles set avatar_url = 'https://evil.example/pixel.gif' where id = '30000000-0000-0000-0000-000000000002';
    assert false, 'third-party avatar rejected';
  exception when check_violation then null; end;
  begin
    update public.profiles set avatar_url = 'https://proj.supabase.co/storage/v1/object/public/avatars/30000000-0000-0000-0000-000000000003/a.jpg'
    where id = '30000000-0000-0000-0000-000000000002';
    assert false, 'someone else''s avatar folder rejected';
  exception when check_violation then null; end;
  update public.profiles set avatar_url = 'https://proj.supabase.co/storage/v1/object/public/avatars/30000000-0000-0000-0000-000000000002/avatar-1.jpg'
  where id = '30000000-0000-0000-0000-000000000002';
end $$;
reset role;

-- ---------------------------------------------------------------- moderation
select pg_temp.as_user('30000000-0000-0000-0000-000000000003');
set role authenticated;
do $$ begin
  assert not public.am_i_moderator(), 'bob is not a moderator';
  begin
    perform public.mod_queue();
    assert false, 'mod_queue is moderator-only';
  exception when insufficient_privilege then null; end;
  begin
    perform public.mod_act('remove', 'blurb', '31000000-0000-0000-0000-000000000001', 'x');
    assert false, 'mod_act is moderator-only';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

select pg_temp.as_user('30000000-0000-0000-0000-000000000001');
set role authenticated;
do $$
declare q jsonb;
  item jsonb;
  r jsonb;
begin
  assert public.am_i_moderator(), 'moderator';
  q := public.mod_queue();
  assert jsonb_array_length(q) = 4, 'four targets in queue: ' || jsonb_array_length(q);
  assert (q -> 0 ->> 'urgent')::boolean and q -> 0 ->> 'target_type' = 'comment', 'urgent report first';
  select x into item from jsonb_array_elements(q) x where x ->> 'target_id' = '31000000-0000-0000-0000-000000000002';
  assert item -> 'author' ->> 'id' = '30000000-0000-0000-0000-000000000002', 'moderators see the real author of anonymous posts';
  assert (item -> 'target' ->> 'is_anonymous')::boolean, 'target included';

  -- Remove a ready blurb → audio quarantined, reports actioned, author told.
  r := public.mod_act('remove', 'blurb', '31000000-0000-0000-0000-000000000001', 'spam');
  assert (r ->> 'ok')::boolean, 'removed';
end $$;
reset role;
do $$ begin
  assert (select status from public.blurbs where id = '31000000-0000-0000-0000-000000000001') = 'removed', 'status removed';
  assert exists (select 1 from public.jobs where type = 'quarantine_audio' and blurb_id = '31000000-0000-0000-0000-000000000001'), 'quarantine job';
  assert (select count(*) from public.reports where target_id = '31000000-0000-0000-0000-000000000001' and status = 'actioned') = 1, 'report actioned';
  assert (select strikes from public.profiles where id = '30000000-0000-0000-0000-000000000002') = 1, 'strike';
  assert exists (select 1 from public.notifications where user_id = '30000000-0000-0000-0000-000000000002' and type = 'moderation'
                 and message like 'Your blurb “Fixture 01” was removed%spam%'), 'author notified with message';
  assert exists (select 1 from public.mod_actions where moderator_id = '30000000-0000-0000-0000-000000000001'
                 and action = 'remove' and subject_id = '30000000-0000-0000-0000-000000000002'), 'audited';
end $$;

-- B3: replies under a removed parent don't leak it.
select pg_temp.as_user('30000000-0000-0000-0000-000000000003');
set role authenticated;
do $$
declare c public.blurb_card;
begin
  select * into c from public.get_blurb('31000000-0000-0000-0000-000000000005');
  assert c.id is not null, 'reply itself visible';
  assert (c.parent ->> 'unavailable')::boolean and c.parent ->> 'title' is null and c.parent ->> 'author_handle' is null,
    'removed parent reduced to a stub: ' || c.parent::text;
  assert (select count(*) from public.get_replies('31000000-0000-0000-0000-000000000001')) = 0, 'no thread under a removed parent';
end $$;
reset role;

-- Restore → held until the worker republishes the audio; approve queues publication.
select pg_temp.as_user('30000000-0000-0000-0000-000000000001');
set role authenticated;
select public.mod_act('restore', 'blurb', '31000000-0000-0000-0000-000000000001');
reset role;
do $$ begin
  assert (select status from public.blurbs where id = '31000000-0000-0000-0000-000000000001') = 'held', 'restored to held';
  assert exists (select 1 from public.jobs where type = 'publish_audio' and blurb_id = '31000000-0000-0000-0000-000000000001'), 'publish job';
end $$;
select pg_temp.as_user('30000000-0000-0000-0000-000000000003');
set role authenticated;
do $$ begin
  assert (select count(*) from public.get_blurb('31000000-0000-0000-0000-000000000001')) = 0, 'held blurb hidden from others';
  assert not ('31000000-0000-0000-0000-000000000001' = any (array(select id from public.get_feed('for_you', null, 50)))), 'held not in feed';
end $$;
reset role;
select pg_temp.as_user('30000000-0000-0000-0000-000000000002');
set role authenticated;
do $$ begin
  assert (select status from public.get_blurb('31000000-0000-0000-0000-000000000001')) = 'held', 'author sees own held blurb';
  assert exists (select 1 from public.get_profile_blurbs('30000000-0000-0000-0000-000000000002', 'blurbs')
                 where id = '31000000-0000-0000-0000-000000000001'), 'held blurb on own profile';
end $$;
reset role;

select pg_temp.as_user('30000000-0000-0000-0000-000000000001');
set role authenticated;
do $$
declare h jsonb;
begin
  h := public.mod_held();
  assert exists (select 1 from jsonb_array_elements(h) x where x ->> 'target_id' = '31000000-0000-0000-0000-000000000001'), 'held queue';
  perform public.mod_act('approve', 'blurb', '31000000-0000-0000-0000-000000000001');
  begin
    perform public.mod_act('approve', 'blurb', '31000000-0000-0000-0000-000000000003');
    assert false, 'only held blurbs can be approved';
  exception when invalid_parameter_value then null; end;

  -- Comments: hide + restore.
  perform public.mod_act('remove', 'comment', '32000000-0000-0000-0000-000000000002', 'child safety');
end $$;
reset role;
select pg_temp.as_user('30000000-0000-0000-0000-000000000003');
set role authenticated;
do $$ begin
  assert (select count(*) from public.get_comments('31000000-0000-0000-0000-000000000003')) = 0, 'hidden comment gone for others';
end $$;
reset role;
select pg_temp.as_user('30000000-0000-0000-0000-000000000002');
set role authenticated;
do $$ begin
  assert (select hidden from public.get_comments('31000000-0000-0000-0000-000000000003') where id = '32000000-0000-0000-0000-000000000002'),
    'author still sees own hidden comment, flagged';
  assert exists (select 1 from public.get_notifications() where type = 'moderation' and message like 'Your comment was removed%'),
    'notification carries message';
end $$;
reset role;

-- Suspend → every write path refuses; unsuspend restores.
select pg_temp.as_user('30000000-0000-0000-0000-000000000001');
set role authenticated;
select public.mod_act('restore', 'comment', '32000000-0000-0000-0000-000000000002');
select public.mod_act('suspend', 'profile', '30000000-0000-0000-0000-000000000002', 'harassment', 3);
reset role;
select pg_temp.as_user('30000000-0000-0000-0000-000000000002');
set role authenticated;
do $$ begin
  begin
    insert into public.likes (user_id, blurb_id) values ('30000000-0000-0000-0000-000000000002', '31000000-0000-0000-0000-000000000006');
    assert false, 'suspended cannot like';
  exception when insufficient_privilege then assert sqlerrm like 'Your account is suspended until%', sqlerrm; end;
  begin
    insert into public.comments (blurb_id, author_id, body) values ('31000000-0000-0000-0000-000000000006', '30000000-0000-0000-0000-000000000002', 'hi');
    assert false, 'suspended cannot comment';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.follows (follower_id, followee_id) values ('30000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000003');
    assert false, 'suspended cannot follow';
  exception when insufficient_privilege then null; end;
  begin
    perform public.create_blurb(gen_random_uuid(), '30000000-0000-0000-0000-000000000002/s.m4a', 20000);
    assert false, 'suspended cannot post';
  exception when insufficient_privilege then null; end;
  begin
    perform public.report_content('blurb', '31000000-0000-0000-0000-000000000006', 'spam');
    assert false, 'suspended cannot report';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select pg_temp.as_user('30000000-0000-0000-0000-000000000001');
set role authenticated;
select public.mod_act('unsuspend', 'profile', '30000000-0000-0000-0000-000000000002');
reset role;
select pg_temp.as_user('30000000-0000-0000-0000-000000000002');
set role authenticated;
insert into public.likes (user_id, blurb_id) values ('30000000-0000-0000-0000-000000000002', '31000000-0000-0000-0000-000000000006');
reset role;

-- Ban, warn, clear profile, dismiss, audit trail.
update public.profiles set bio = 'offensive bio' where id = '30000000-0000-0000-0000-000000000003';
select pg_temp.as_user('30000000-0000-0000-0000-000000000001');
set role authenticated;
do $$
declare u jsonb;
  l jsonb;
begin
  perform public.mod_act('ban', 'profile', '30000000-0000-0000-0000-000000000004', 'spam ring');
  perform public.mod_act('warn', 'profile', '30000000-0000-0000-0000-000000000003', 'be kind');
  perform public.mod_act('clear_profile', 'profile', '30000000-0000-0000-0000-000000000003', 'bio');
  perform public.mod_act('dismiss', 'blurb', '31000000-0000-0000-0000-000000000002');
  u := public.mod_user('30000000-0000-0000-0000-000000000002');
  assert (u -> 'profile' ->> 'strikes')::int >= 2 and jsonb_array_length(u -> 'actions') >= 4, 'mod_user history: ' || u::text;
  l := public.mod_log();
  assert exists (select 1 from jsonb_array_elements(l) x where x -> 'moderator' ->> 'id' = '30000000-0000-0000-0000-000000000001'), 'mod_log';
  begin
    perform public.mod_act('explode', 'blurb', '31000000-0000-0000-0000-000000000002');
    assert false, 'unknown action';
  exception when invalid_parameter_value then null; end;
end $$;
reset role;
do $$ begin
  assert (select bio is null and strikes = 2 from public.profiles where id = '30000000-0000-0000-0000-000000000003'), 'warned + cleared';
  assert (select count(*) from public.reports where target_id = '31000000-0000-0000-0000-000000000002' and status = 'dismissed') = 1, 'dismissed';
  assert (select bool_and(author_hidden) from public.blurbs where author_id = '30000000-0000-0000-0000-000000000004'), 'banned content hidden';
end $$;
select pg_temp.as_user('30000000-0000-0000-0000-000000000003');
set role authenticated;
do $$ begin
  assert public.get_profile('30000000-0000-0000-0000-000000000004') is null, 'banned profile hidden';
  assert not ('31000000-0000-0000-0000-000000000003' = any (array(select id from public.get_feed('for_you', null, 50)))), 'banned author out of feed';
  assert (select count(*) from public.get_comments('31000000-0000-0000-0000-000000000001')) = 0, 'banned author comments hidden';
end $$;
reset role;
select pg_temp.as_user('30000000-0000-0000-0000-000000000004');
set role authenticated;
do $$ begin
  begin
    perform public.create_blurb(gen_random_uuid(), '30000000-0000-0000-0000-000000000004/z.m4a', 20000);
    assert false, 'banned cannot post';
  exception when insufficient_privilege then assert sqlerrm like 'This account was suspended%', sqlerrm; end;
end $$;
reset role;

-- Automated decisions from the worker.
select pg_temp.as_service();
set role service_role;
select public.log_moderation_event('blurb', '31000000-0000-0000-0000-000000000007', 'auto_hold', 'moderation_unavailable', '{"x":1}', 'Your blurb is being reviewed.');
reset role;
do $$ begin
  assert exists (select 1 from public.mod_actions where moderator_id is null and action = 'auto_hold'
                 and subject_id = '30000000-0000-0000-0000-000000000002'), 'automated action audited';
end $$;

-- ---------------------------------------------------------------- rate limits
select pg_temp.as_user('30000000-0000-0000-0000-000000000006');
set role authenticated;
do $$ begin
  for i in 1..20 loop
    insert into public.comments (blurb_id, author_id, body) values ('31000000-0000-0000-0000-000000000006', '30000000-0000-0000-0000-000000000006', 'c' || i);
  end loop;
  begin
    insert into public.comments (blurb_id, author_id, body) values ('31000000-0000-0000-0000-000000000006', '30000000-0000-0000-0000-000000000006', 'one too many');
    assert false, 'comment rate limit';
  exception when sqlstate '53400' then null; end;
end $$;
reset role;

-- ---------------------------------------------------------------- push tokens (B1) + push batches (B11)
select pg_temp.as_user('30000000-0000-0000-0000-000000000002');
set role authenticated;
select public.register_push_token('ExponentPushToken[shared-phone]', 'ios');
reset role;
select pg_temp.as_user('30000000-0000-0000-0000-000000000003');
set role authenticated;
select public.register_push_token('ExponentPushToken[shared-phone]', 'ios');
reset role;
select pg_temp.as_user('30000000-0000-0000-0000-000000000002');
set role authenticated;
select public.unregister_push_token('ExponentPushToken[shared-phone]');
reset role;
do $$ begin
  assert (select user_id from public.push_tokens where token = 'ExponentPushToken[shared-phone]') = '30000000-0000-0000-0000-000000000003',
    'a device token belongs to whoever signed in last';
end $$;

-- Drain anything older, then: a follow (on by default) and a like (off by default) for bob.
select pg_temp.as_service();
set role service_role;
select public.claim_push_batch(500);
reset role;
select pg_temp.as_user('30000000-0000-0000-0000-000000000006');
set role authenticated;
insert into public.follows (follower_id, followee_id) values ('30000000-0000-0000-0000-000000000006', '30000000-0000-0000-0000-000000000003');
insert into public.likes (user_id, blurb_id) values ('30000000-0000-0000-0000-000000000006', '31000000-0000-0000-0000-000000000006');
reset role;
select pg_temp.as_service();
set role service_role;
do $$
declare v jsonb;
begin
  v := public.claim_push_batch(100);
  assert (select count(*) from jsonb_array_elements(v) x where x ->> 'user_id' = '30000000-0000-0000-0000-000000000003' and x ->> 'type' = 'follow') = 1, 'follow pushed: ' || v::text;
  assert (select count(*) from jsonb_array_elements(v) x where x ->> 'type' = 'like') = 0, 'likes are off by default';
  assert (select x -> 'tokens' from jsonb_array_elements(v) x where x ->> 'type' = 'follow' limit 1) = '["ExponentPushToken[shared-phone]"]'::jsonb, 'tokens attached';
  assert public.claim_push_batch(100) = '[]'::jsonb, 'claimed notifications are never sent twice';
end $$;
reset role;

-- ---------------------------------------------------------------- settings
select pg_temp.as_user('30000000-0000-0000-0000-000000000003');
set role authenticated;
do $$
declare s jsonb;
begin
  s := public.get_my_settings();
  assert (s -> 'push' ->> 'likes')::boolean = false and (s ->> 'autoplay')::boolean, 'defaults';
  s := public.update_my_settings('{"push":{"likes":true,"bogus":true},"evil":1,"narrator":"yes","earcons":false,"playback_rate":9}');
  assert (s -> 'push' ->> 'likes')::boolean and not (s -> 'push' ? 'bogus') and not (s ? 'evil'), 'filtered: ' || s::text;
  assert (s ->> 'narrator')::boolean = false and (s ->> 'earcons')::boolean = false and (s ->> 'playback_rate')::numeric = 1, 'types checked';
end $$;
reset role;
select pg_temp.as_user('30000000-0000-0000-0000-000000000007');
set role authenticated;
insert into public.likes (user_id, blurb_id) values ('30000000-0000-0000-0000-000000000007', '31000000-0000-0000-0000-000000000006');
reset role;
select pg_temp.as_service();
set role service_role;
do $$ begin
  assert (select count(*) from jsonb_array_elements(public.claim_push_batch(100)) x where x ->> 'type' = 'like') = 1, 'likes pushed once enabled';
end $$;
reset role;

-- ---------------------------------------------------------------- analytics + AI spend
select pg_temp.as_user('30000000-0000-0000-0000-000000000002');
set role authenticated;
do $$ begin
  perform public.track_event('app_open', '{"v":1}');
  begin
    perform public.track_event('pwned', '{}');
    assert false, 'unknown event';
  exception when invalid_parameter_value then null; end;
  begin
    perform count(*) from public.metrics_daily;
    assert false, 'metrics are service-role only';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select pg_temp.as_service();
set role service_role;
do $$ begin
  assert (select count(*) from public.metrics_daily) = 90, '90 days';
  assert (select listens > 0 and active_users > 0 from public.metrics_daily where day = current_date), 'today has activity';
  perform public.record_ai_usage('openai', 'transcribe', 2.5, 0.015);
  perform public.record_ai_usage('openai', 'transcribe', 2.5, 0.015);
  assert public.ai_spend_today() = 0.030, 'spend: ' || public.ai_spend_today();
  assert public.refresh_blurb_scores() >= 0, 'scores refreshed under the advisory lock';
end $$;
reset role;
select pg_temp.as_user('30000000-0000-0000-0000-000000000002');
set role authenticated;
do $$ begin
  begin
    perform public.claim_push_batch(1);
    assert false, 'claim_push_batch is service-role only';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- ---------------------------------------------------------------- export + deletion
select pg_temp.as_user('30000000-0000-0000-0000-000000000002');
set role authenticated;
do $$
declare e jsonb;
begin
  e := public.export_my_data();
  assert e -> 'profile' ->> 'id' = '30000000-0000-0000-0000-000000000002' and e ->> 'birthdate' = '1990-01-01', 'export profile';
  assert jsonb_array_length(e -> 'blurbs') = 4 and jsonb_array_length(e -> 'comments') = 1, 'export content: ' || (e -> 'blurbs')::text;
  assert jsonb_array_length(e -> 'moderation_notices') >= 1, 'export moderation notices';
end $$;
reset role;

insert into storage.objects (bucket_id, name) values
  ('uploads', '30000000-0000-0000-0000-000000000003/leftover.m4a'),
  ('avatars', '30000000-0000-0000-0000-000000000003/avatar-1.jpg');
select pg_temp.as_user('30000000-0000-0000-0000-000000000003');
set role authenticated;
select public.delete_my_account();
do $$ begin
  begin
    insert into public.likes (user_id, blurb_id) values ('30000000-0000-0000-0000-000000000003', '31000000-0000-0000-0000-000000000002');
    assert false, 'deleting account cannot act';
  exception when insufficient_privilege then assert sqlerrm = 'This account is being deleted.', sqlerrm; end;
end $$;
reset role;
select pg_temp.as_user('30000000-0000-0000-0000-000000000002');
set role authenticated;
do $$ begin
  assert public.get_profile('30000000-0000-0000-0000-000000000003') is null, 'deleted profile hidden immediately';
end $$;
reset role;
do $$ begin
  assert exists (select 1 from public.jobs where type = 'delete_account' and payload ->> 'user_id' = '30000000-0000-0000-0000-000000000003'), 'deletion job';
  assert not exists (select 1 from public.push_tokens where user_id = '30000000-0000-0000-0000-000000000003'), 'push tokens dropped';
end $$;
select pg_temp.as_service();
set role service_role;
do $$
declare p jsonb;
begin
  p := public.account_storage_paths('30000000-0000-0000-0000-000000000003');
  assert p -> 'uploads' = '["30000000-0000-0000-0000-000000000003/leftover.m4a"]'::jsonb, 'uploads listed: ' || p::text;
  assert p -> 'avatars' = '["30000000-0000-0000-0000-000000000003/avatar-1.jpg"]'::jsonb, 'avatars listed';
  assert p -> 'audio' = '["blurbs/31000000-0000-0000-0000-000000000006.m4a"]'::jsonb, 'audio listed';
  assert public.finish_account_deletion('30000000-0000-0000-0000-000000000003'), 'finished';
  begin
    perform public.finish_account_deletion('30000000-0000-0000-0000-000000000002');
    assert false, 'only accounts marked for deletion';
  exception when invalid_parameter_value then null; end;
end $$;
reset role;
do $$ begin
  assert not exists (select 1 from auth.users where id = '30000000-0000-0000-0000-000000000003'), 'auth user gone';
  assert not exists (select 1 from public.profiles where id = '30000000-0000-0000-0000-000000000003'), 'profile gone';
  assert not exists (select 1 from public.blurbs where author_id = '30000000-0000-0000-0000-000000000003'), 'content gone';
end $$;

\echo '  safety assertions passed'
