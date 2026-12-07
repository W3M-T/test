-- End-to-end database tests. Each block asserts; any failure aborts the run.
\set QUIET on

-- Helpers to switch identity the way PostgREST does.
create or replace function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, false);
$$;
create or replace function pg_temp.as_service() returns void language sql as $$
  select set_config('request.jwt.claims', '{"role":"service_role"}', false);
$$;
create or replace function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', '{"role":"anon"}', false);
$$;

-- ---------------------------------------------------------------- users + profiles
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'maya@example.com', '{"display_name":"Maya"}'),
  ('00000000-0000-0000-0000-00000000000b', 'dre@example.com', '{}'),
  ('00000000-0000-0000-0000-00000000000c', 'maya@other.com', '{}'),
  ('00000000-0000-0000-0000-00000000000d', 'x@example.com', '{}');

do $$ begin
  assert (select count(*) from public.profiles) = 4, 'profiles auto-created';
  assert (select handle::text from public.profiles where id = '00000000-0000-0000-0000-00000000000a') = 'maya', 'handle from email';
  assert (select handle::text from public.profiles where id = '00000000-0000-0000-0000-00000000000c') ~ '^maya[0-9]{4}$', 'handle collision suffix';
  assert (select handle::text from public.profiles where id = '00000000-0000-0000-0000-00000000000d') = 'voice', 'short handle fallback';
  assert (select display_name from public.profiles where id = '00000000-0000-0000-0000-00000000000a') = 'maya', 'display name is the username, not the metadata name';
  assert (select count(*) from public.user_settings) = 4, 'settings rows';
end $$;

-- Posting needs a completed age gate (20261203 safety migration); anonymous posting also needs
-- an adult account older than 3 days. Fixture: confirmed adults, accounts a week old.
insert into public.user_private (user_id, birthdate, age_confirmed_at)
  select id, '1990-01-01', now() from public.profiles;
update public.profiles set created_at = now() - interval '7 days';

-- ---------------------------------------------------------------- ranking parity with packages/core
do $$ begin
  -- qualityScore({listens:100, completions:85, likes:20, voiceReplies:10}) === 0.85 in ranking.ts
  assert abs(public.quality_score(100, 85, 0, 20, 0, 0, 10, 0) - 0.85) < 1e-5, 'quality parity';
  assert abs(public.quality_score(0, 0, 0, 0, 0, 0, 0, 0) - 0.325) < 1e-5, 'prior parity';
  assert public.tier_for(60, 0.5) = 1 and public.tier_for(600, 0.5) = 1 and public.tier_for(600, 0.6) = 2
     and public.tier_for(10000, 0.7) = 3 and public.tier_for(10, 0.9) = 0, 'tier parity';
  assert public.kind_for_duration(30000) = 'thought' and public.kind_for_duration(48000) = 'blurb'
     and public.kind_for_duration(240000) = 'extended' and public.kind_for_duration(720000) = 'deep_dive', 'kind parity';
end $$;

do $$
declare
  r uuid[] := array(select ('00000000-0000-0000-0001-' || lpad(i::text, 12, '0'))::uuid from generate_series(1, 20) i);
  e uuid[] := array(select ('00000000-0000-0000-0002-' || lpad(i::text, 12, '0'))::uuid from generate_series(1, 20) i);
  x uuid[] := array(select ('00000000-0000-0000-0003-' || lpad(i::text, 12, '0'))::uuid from generate_series(1, 20) i);
  mixed uuid[];
  pattern text := '';
  id uuid;
begin
  mixed := public.mix_feed(r, e, x, 10);
  foreach id in array mixed loop
    pattern := pattern || case substr(id::text, 22, 2) when '01' then 'r' when '02' then 'e' else 'x' end;
  end loop;
  assert pattern = 'rrrerrrerx', 'mix pattern parity, got ' || pattern;
  assert cardinality(public.mix_feed(r[1:3], '{}', array[r[1]], 10)) = 3, 'mix dedupes and falls back';
end $$;

-- ---------------------------------------------------------------- posting flow
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
set role authenticated;
select public.create_blurb('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a/one.m4a', 48000, 'first!', 'tips');
select public.create_blurb('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a/two.m4a', 20000, null, 'venting', true);

do $$ begin
  begin
    perform public.create_blurb(gen_random_uuid(), '00000000-0000-0000-0000-00000000000b/steal.m4a', 48000);
    assert false, 'must not upload into another user folder';
  exception when insufficient_privilege then null; end;
  begin
    perform public.create_blurb(gen_random_uuid(), '00000000-0000-0000-0000-00000000000a/short.m4a', 1000);
    assert false, 'too short must fail';
  exception when invalid_parameter_value then null; end;
  begin
    update public.blurbs set like_count = 999;
    assert false, 'clients cannot update blurbs directly';
  exception when insufficient_privilege then null; end;
  begin
    perform * from public.claim_job('evil');
    assert false, 'clients cannot claim jobs';
  exception when insufficient_privilege then null; end;
  assert (select count(*) from public.blurbs) = 2, 'author sees own processing blurbs';
end $$;
reset role;

do $$ begin
  assert (select count(*) from public.jobs where type = 'process_audio' and status = 'queued') = 2, 'jobs enqueued';
end $$;

-- Worker (service role) processes both jobs.
select pg_temp.as_service();
set role service_role;
do $$
declare j public.jobs;
begin
  for i in 1..2 loop
    select * into j from public.claim_job('worker-1');
    assert j.id is not null and j.status = 'running' and j.attempts = 1, 'claimed';
    update public.blurbs set status = 'ready', duration_ms = case when id = '10000000-0000-0000-0000-000000000001' then 48000 else 20000 end,
      audio_url = 'https://cdn.example/' || id || '.m4a', waveform = array[0.1, 0.5, 1.0],
      transcript = case when id = '10000000-0000-0000-0000-000000000001'
        then 'I think having an opinion is more valuable than having an audience.' else 'Something anonymous about love.' end,
      title = case when id = '10000000-0000-0000-0000-000000000001' then 'Opinions over audiences' else null end
    where id = j.blurb_id;
    perform public.complete_job(j.id);
  end loop;
  assert (select count(*) from public.claim_job('worker-1')) = 0, 'queue drained';
end $$;
reset role;

do $$ begin
  assert (select count(*) from public.blurbs where status = 'ready' and published_at is not null) = 2, 'published';
  assert (select kind from public.blurbs where id = '10000000-0000-0000-0000-000000000002') = 'thought', 'kind from final duration';
  assert (select blurb_count from public.profiles where id = '00000000-0000-0000-0000-00000000000a') = 1, 'anonymous posts not counted on profile';
  assert (select score from public.blurbs where id = '10000000-0000-0000-0000-000000000001') > 0.3, 'initial score = prior quality';
end $$;

-- Retry + failure path
insert into public.jobs (type, blurb_id, max_attempts) values ('process_audio', '10000000-0000-0000-0000-000000000001', 1);
select pg_temp.as_service();
set role service_role;
do $$
declare j public.jobs;
begin
  select * into j from public.claim_job('worker-1');
  perform public.fail_job(j.id, 'boom');
  assert (select status from public.jobs where id = j.id) = 'failed', 'job fails after max attempts';
end $$;
reset role;

-- ---------------------------------------------------------------- reading as anon
select pg_temp.as_anon();
set role anon;
do $$
declare c public.blurb_card;
begin
  assert (select count(*) from public.blurbs) = 0, 'anon cannot read blurbs table';
  assert (select count(*) from public.get_feed('for_you')) = 2, 'anon for-you feed';
  select * into c from public.get_feed('for_you') where is_anonymous;
  assert c.author ->> 'handle' = 'anonymous' and c.author ->> 'id' is null, 'anonymous author masked';
  assert (select count(*) from public.get_feed('following')) = 0, 'anon following feed empty';
  assert (select count(*) from public.search_blurbs('audience')) = 1, 'full-text search over transcripts';
  assert (select count(*) from public.get_feed('topic', 'tips')) = 1, 'category feed';
  begin
    perform public.create_blurb(gen_random_uuid(), 'x/y.m4a', 5000);
    assert false, 'anon cannot post';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- ---------------------------------------------------------------- social actions as Dre
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
set role authenticated;
insert into public.likes (user_id, blurb_id) values ('00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001');
insert into public.saves (user_id, blurb_id) values ('00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001');
insert into public.follows (follower_id, followee_id, source_blurb_id) values ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001');
insert into public.comments (blurb_id, author_id, body) values ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'Hard agree');
select public.record_share('10000000-0000-0000-0000-000000000001', 'link');
select public.record_listen('10000000-0000-0000-0000-000000000001', 47000, false, false, 'feed');
do $$
declare c public.blurb_card;
begin
  begin
    insert into public.likes (user_id, blurb_id) values ('00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000002');
    assert false, 'cannot like as someone else';
  exception when insufficient_privilege then null; end;
  select * into c from public.get_blurb('10000000-0000-0000-0000-000000000001');
  assert c.like_count = 1 and c.save_count = 1 and c.comment_count = 1 and c.share_count = 1 and c.listen_count = 1, 'counters';
  assert (c.viewer ->> 'liked')::boolean and (c.viewer ->> 'saved')::boolean and (c.viewer ->> 'following')::boolean, 'viewer state';
  assert (select count(*) from public.get_feed('following')) = 1, 'following feed excludes anonymous posts';
  assert (select count(*) from public.get_comments('10000000-0000-0000-0000-000000000001')) = 1, 'comments readable';
  assert (select count(*) from public.get_profile_blurbs('00000000-0000-0000-0000-00000000000a', 'blurbs')) = 1, 'anonymous hidden on public profile';
  assert (select count(*) from public.get_profile_blurbs('00000000-0000-0000-0000-00000000000a', 'saved')) = 0, 'cannot read others saved';
  assert (select count(*) from public.get_profile_blurbs('00000000-0000-0000-0000-00000000000b', 'saved')) = 1, 'own saved';
  assert ((public.get_profile('maya')) ->> 'viewer_follows')::boolean, 'profile viewer_follows';
  assert (select count(*) from public.search_profiles('may')) = 2, 'profile search';
  -- Completed listens stay in For You, behind everything not yet heard.
  assert (select count(*) from public.get_feed('for_you') where id = '10000000-0000-0000-0000-000000000001') = 1, 'heard pod still in the feed';
  assert (select array_position(array_agg(id), '10000000-0000-0000-0000-000000000001') from public.get_feed('for_you'))
    = (select count(*) from public.get_feed('for_you')), 'heard pod at the back';
end $$;

-- Voice reply (duet) to Maya's blurb
select public.create_blurb('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000b/reply.m4a', 30000, null, 'tips', false, '10000000-0000-0000-0000-000000000001', true);
reset role;
update public.blurbs set status = 'ready', audio_url = 'https://cdn.example/r.m4a' where id = '10000000-0000-0000-0000-000000000003';

do $$ begin
  assert (select reply_count from public.blurbs where id = '10000000-0000-0000-0000-000000000001') = 1, 'reply count';
  assert (select root_id from public.blurbs where id = '10000000-0000-0000-0000-000000000003') = '10000000-0000-0000-0000-000000000001', 'root id';
  assert (select follower_count from public.profiles where id = '00000000-0000-0000-0000-00000000000a') = 1, 'follower count';
  assert (select follow_from_count from public.blurbs where id = '10000000-0000-0000-0000-000000000001') = 1, 'follow attribution';
  assert (select array_agg(type::text order by type::text) from public.notifications where user_id = '00000000-0000-0000-0000-00000000000a')
    = array['comment', 'duet', 'follow', 'like'], 'notifications fan out';
end $$;

-- Maya reads her inbox and the thread
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
set role authenticated;
do $$
declare c public.blurb_card;
begin
  assert (select count(*) from public.get_notifications()) = 4, 'inbox';
  perform public.mark_notifications_read();
  assert (select count(*) from public.notifications where read_at is null) = 0, 'marked read';
  select * into c from public.get_replies('10000000-0000-0000-0000-000000000001');
  assert c.is_duet and c.parent ->> 'author_handle' = 'maya', 'thread replies with parent summary';
  -- Author sees their own anonymous blurb unmasked.
  select * into c from public.get_blurb('10000000-0000-0000-0000-000000000002');
  assert c.author ->> 'handle' = 'maya' and (c.viewer ->> 'is_author')::boolean, 'author unmasked for self';
  -- Duet shows up in For You for others but not own.
  assert (select count(*) from public.get_feed('for_you') where id = '10000000-0000-0000-0000-000000000003') = 1, 'duet in feed';
end $$;
-- Maya blocks Dre: Dre's duet disappears for her and the follow is removed.
insert into public.blocks (blocker_id, blocked_id) values ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b');
do $$ begin
  assert (select count(*) from public.get_feed('for_you') where id = '10000000-0000-0000-0000-000000000003') = 0, 'blocked hidden';
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.follows) = 0, 'block removes follows';
  assert (select follower_count from public.profiles where id = '00000000-0000-0000-0000-00000000000a') = 0, 'counts follow the unfollow';
end $$;
delete from public.blocks;

-- ---------------------------------------------------------------- listening signals + ranking refresh
insert into auth.users (id, email)
  select ('20000000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid, 'listener' || i || '@example.com' from generate_series(1, 60) i;
select pg_temp.as_service();
set role service_role;
do $$
declare b public.blurbs;
begin
  -- Plays from unlinked devices (no user) are shown but never ranked.
  perform public.record_listen('10000000-0000-0000-0000-000000000001', 46000, false, false, 'alexa', 'device-x', null);
  assert (select listen_count from public.blurbs where id = '10000000-0000-0000-0000-000000000001') = 1, 'unlinked play not ranked';
  assert (select anon_play_count from public.blurbs where id = '10000000-0000-0000-0000-000000000001') = 1, 'unlinked play shown';
  -- 60 linked listeners (e.g. Alexa users acting through the device API).
  for i in 1..60 loop
    perform public.record_listen('10000000-0000-0000-0000-000000000001', case when i % 5 = 0 then 5000 else 46000 end,
      false, false, 'alexa', null, ('20000000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid);
  end loop;
  -- A burst from the same listener within 5s is ignored.
  perform public.record_listen('10000000-0000-0000-0000-000000000001', 46000, false, false, 'feed', null, '20000000-0000-0000-0000-000000000001');
  select * into b from public.blurbs where id = '10000000-0000-0000-0000-000000000001';
  assert b.listen_count = 61, 'unique listens: ' || b.listen_count;
  assert b.completion_count = 49, 'completions: ' || b.completion_count;
  assert public.refresh_blurb_scores() >= 2, 'refreshed';
  select * into b from public.blurbs where id = '10000000-0000-0000-0000-000000000001';
  -- follow_from 0: the follow that credited this pod was removed by the block above (20261208000001).
  assert abs(b.quality - public.quality_score(61, 49, 0, 1, 1, 1, 1, 0)) < 1e-5, 'quality refreshed';
  assert b.tier = 1, 'promoted to rising after first test batch: tier ' || b.tier;
  assert b.trending_score > 0, 'trending velocity';
  -- Service role can read a feed on behalf of a linked device user.
  assert (select count(*) from public.get_feed('following', null, 10, '{}', null, '00000000-0000-0000-0000-00000000000b')) = 0, 'viewer override';
end $$;
reset role;

-- ---------------------------------------------------------------- device pairing (glasses / Alexa / VR)
select pg_temp.as_service();
set role service_role;
create temp table link as select * from public.start_device_link('alexa', 'Kitchen Echo', 'secret-hash', 'amzn1.ask.account.TEST');
reset role;
grant select on link to authenticated;
do $$ begin
  assert (select code from link) ~ '^[0-9]{6}$', 'six digit code';
end $$;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
set role authenticated;
do $$
declare res jsonb;
begin
  res := public.claim_device_link('000000');
  assert not (res ->> 'ok')::boolean or (select code from link) = '000000', 'wrong code rejected';
  res := public.claim_device_link((select substr(code, 1, 3) || ' ' || substr(code, 4) from link));
  assert (res ->> 'ok')::boolean and res ->> 'device_label' = 'Kitchen Echo', 'claimed with spaced code';
  assert (select count(*) from public.list_my_devices()) = 1, 'device listed';
end $$;
reset role;

select pg_temp.as_service();
set role service_role;
do $$
declare res jsonb;
begin
  res := public.poll_device_link((select link_id from link), 'wrong', 'tok');
  assert res ->> 'status' = 'expired', 'bad secret';
  res := public.poll_device_link((select link_id from link), 'secret-hash', 'token-hash-1');
  assert res ->> 'status' = 'linked' and res -> 'user' ->> 'handle' = 'dre', 'poll returns user';
  assert public.resolve_device('token-hash-1') = '00000000-0000-0000-0000-00000000000b', 'token resolves';
  assert public.resolve_device(null, 'alexa', 'amzn1.ask.account.TEST') = '00000000-0000-0000-0000-00000000000b', 'alexa ref resolves';
  res := public.poll_device_link((select link_id from link), 'secret-hash', 'token-hash-2');
  assert res ->> 'status' = 'expired', 'link can only be consumed once';
end $$;
reset role;

-- ---------------------------------------------------------------- delete
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
set role authenticated;
select public.delete_blurb('10000000-0000-0000-0000-000000000001');
do $$ begin
  assert (select count(*) from public.get_blurb('10000000-0000-0000-0000-000000000001')) = 0, 'deleted blurb hidden';
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.jobs where type = 'delete_audio') = 1, 'storage cleanup job queued';
  assert (select blurb_count from public.profiles where id = '00000000-0000-0000-0000-00000000000a') = 0, 'profile count decremented';
end $$;

\echo '  all assertions passed'
