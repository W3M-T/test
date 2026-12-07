-- Audit fixes (20261208000001_audit_fixes.sql). Runs in a transaction that is rolled back, so
-- nothing here leaks into the tests that run after it.
begin;

create or replace function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, false);
$$;
create or replace function pg_temp.as_service() returns void language sql as $$
  select set_config('request.jwt.claims', '{"role":"service_role"}', false);
$$;
-- The error a statement raises, as 'SQLSTATE: message', or null if it succeeds.
create or replace function pg_temp.err(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlstate || ': ' || sqlerrm;
end $$;
-- Rows a statement touched (RLS can make an UPDATE/DELETE match nothing).
create or replace function pg_temp.touched(p_sql text) returns integer language plpgsql as $$
declare n integer;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

-- Cast: alice (A) posts, bob (B) replies and duets, carol (C) posts and listens, dan (D) is a
-- bystander, mo / mia are moderators, ada is an admin.
insert into auth.users (id, email, raw_user_meta_data) values
  ('ad000000-0000-0000-0000-00000000000a', 'audit-alice@example.com', '{}'),
  ('ad000000-0000-0000-0000-00000000000b', 'audit-bob@example.com', '{}'),
  ('ad000000-0000-0000-0000-00000000000c', 'audit-carol@example.com', '{}'),
  ('ad000000-0000-0000-0000-00000000000d', 'audit-dan@example.com', '{}'),
  ('ad000000-0000-0000-0000-0000000000e1', 'audit-mo@example.com', '{}'),
  ('ad000000-0000-0000-0000-0000000000e2', 'audit-mia@example.com', '{}'),
  ('ad000000-0000-0000-0000-0000000000f1', 'audit-ada@example.com', '{}');
insert into public.user_private (user_id, birthdate, age_confirmed_at)
  select id, '1990-01-01', now() from public.profiles where id::text like 'ad000000-%';
update public.profiles set created_at = now() - interval '7 days', onboarded_at = now() - interval '7 days'
  where id::text like 'ad000000-%';
update public.profiles set role = 'moderator' where id in ('ad000000-0000-0000-0000-0000000000e1', 'ad000000-0000-0000-0000-0000000000e2');
update public.profiles set role = 'admin' where id = 'ad000000-0000-0000-0000-0000000000f1';
-- Only this file's jobs matter below.
update public.jobs set status = 'done' where status in ('queued', 'running');

-- Pods: alice's P, carol's P2 (both live).
select pg_temp.as_user('ad000000-0000-0000-0000-00000000000a');
set role authenticated;
select public.create_blurb('ad100000-0000-0000-0000-000000000001', 'ad000000-0000-0000-0000-00000000000a/p.m4a', 48000, null, 'tips');
reset role;
select pg_temp.as_user('ad000000-0000-0000-0000-00000000000c');
set role authenticated;
select public.create_blurb('ad100000-0000-0000-0000-000000000002', 'ad000000-0000-0000-0000-00000000000c/p2.m4a', 48000, null, 'tips');
reset role;
update public.blurbs set status = 'ready' where id in ('ad100000-0000-0000-0000-000000000001', 'ad100000-0000-0000-0000-000000000002');

-- bob: reply R and duet D to P, reply R2 to P2.
select pg_temp.as_user('ad000000-0000-0000-0000-00000000000b');
set role authenticated;
select public.create_blurb('ad100000-0000-0000-0000-000000000011', 'ad000000-0000-0000-0000-00000000000b/r.m4a', 48000, null, 'tips', false, 'ad100000-0000-0000-0000-000000000001');
select public.create_blurb('ad100000-0000-0000-0000-000000000012', 'ad000000-0000-0000-0000-00000000000b/d.m4a', 48000, null, 'tips', false, 'ad100000-0000-0000-0000-000000000001', true);
select public.create_blurb('ad100000-0000-0000-0000-000000000013', 'ad000000-0000-0000-0000-00000000000b/r2.m4a', 48000, null, 'tips', false, 'ad100000-0000-0000-0000-000000000002');
reset role;
update public.blurbs set status = 'ready' where id in ('ad100000-0000-0000-0000-000000000011', 'ad100000-0000-0000-0000-000000000012', 'ad100000-0000-0000-0000-000000000013');
-- carol follows bob (her Following feed shows his pods and duets).
insert into public.follows (follower_id, followee_id) values ('ad000000-0000-0000-0000-00000000000c', 'ad000000-0000-0000-0000-00000000000b');

do $$ begin
  assert (select reply_count from public.blurbs where id = 'ad100000-0000-0000-0000-000000000001') = 2, 'P has 2 replies';
  perform pg_temp.as_user('ad000000-0000-0000-0000-00000000000c');
  assert exists (select 1 from public.get_feed('following') where id = 'ad100000-0000-0000-0000-000000000012'), 'duet in carol''s Following before';
end $$;

-- ---------------------------------------------------------------- 7. reply_count / comment_count
do $$ begin
  -- bob hidden (ban / deleting) → his live reply stops counting; shown again → counts again.
  update public.blurbs set author_hidden = true where author_id = 'ad000000-0000-0000-0000-00000000000b';
  assert (select reply_count from public.blurbs where id = 'ad100000-0000-0000-0000-000000000002') = 0, 'hidden reply not counted';
  update public.blurbs set author_hidden = false where author_id = 'ad000000-0000-0000-0000-00000000000b';
  assert (select reply_count from public.blurbs where id = 'ad100000-0000-0000-0000-000000000002') = 1, 'unhidden reply counted again';
  -- removed while hidden: not subtracted twice
  update public.blurbs set author_hidden = true where id = 'ad100000-0000-0000-0000-000000000013';
  update public.blurbs set status = 'removed' where id = 'ad100000-0000-0000-0000-000000000013';
  assert (select reply_count from public.blurbs where id = 'ad100000-0000-0000-0000-000000000002') = 0, 'no double decrement';
  update public.blurbs set status = 'ready', author_hidden = false where id = 'ad100000-0000-0000-0000-000000000013';
  assert (select reply_count from public.blurbs where id = 'ad100000-0000-0000-0000-000000000002') = 1, 'ready + shown again';
end $$;

-- bob comments on P2; carol is notified with the comment's id.
select pg_temp.as_user('ad000000-0000-0000-0000-00000000000b');
set role authenticated;
insert into public.comments (id, blurb_id, author_id, body) values
  ('ad200000-0000-0000-0000-000000000001', 'ad100000-0000-0000-0000-000000000002', 'ad000000-0000-0000-0000-00000000000b', 'first'),
  ('ad200000-0000-0000-0000-000000000002', 'ad100000-0000-0000-0000-000000000002', 'ad000000-0000-0000-0000-00000000000b', 'second');
-- 4. created_at is the server's clock for clients
insert into public.comments (id, blurb_id, author_id, body, created_at) values
  ('ad200000-0000-0000-0000-000000000003', 'ad100000-0000-0000-0000-000000000002', 'ad000000-0000-0000-0000-00000000000b', 'pinned?', '2099-01-01');
insert into public.likes (user_id, blurb_id, created_at) values ('ad000000-0000-0000-0000-00000000000b', 'ad100000-0000-0000-0000-000000000002', '2099-01-01');
insert into public.saves (user_id, blurb_id, created_at) values ('ad000000-0000-0000-0000-00000000000b', 'ad100000-0000-0000-0000-000000000002', '2099-01-01');
reset role;
do $$ begin
  assert (select created_at from public.comments where id = 'ad200000-0000-0000-0000-000000000003') <= now(), 'comment created_at forced';
  assert (select created_at from public.likes where user_id = 'ad000000-0000-0000-0000-00000000000b' and blurb_id = 'ad100000-0000-0000-0000-000000000002') <= now(), 'like created_at forced';
  assert (select created_at from public.saves where user_id = 'ad000000-0000-0000-0000-00000000000b' and blurb_id = 'ad100000-0000-0000-0000-000000000002') <= now(), 'save created_at forced';
  assert (select comment_count from public.blurbs where id = 'ad100000-0000-0000-0000-000000000002') = 3, '3 comments';
  assert (select count(*) from public.notifications where comment_id = 'ad200000-0000-0000-0000-000000000001'
          and user_id = 'ad000000-0000-0000-0000-00000000000c' and type = 'comment') = 1, 'comment notification carries comment_id';
  -- 14. hidden → not counted, notification gone; restored → counted (notification stays gone)
  update public.comments set hidden_at = now() where id = 'ad200000-0000-0000-0000-000000000001';
  assert (select comment_count from public.blurbs where id = 'ad100000-0000-0000-0000-000000000002') = 2, 'hidden comment not counted';
  assert not exists (select 1 from public.notifications where comment_id = 'ad200000-0000-0000-0000-000000000001'), 'hidden comment notification removed';
  assert exists (select 1 from public.notifications where comment_id = 'ad200000-0000-0000-0000-000000000002'), 'other comment notification kept';
  update public.comments set hidden_at = null where id = 'ad200000-0000-0000-0000-000000000001';
  assert (select comment_count from public.blurbs where id = 'ad100000-0000-0000-0000-000000000002') = 3, 'restored comment counted';
  -- deleting a hidden comment doesn't subtract again
  update public.comments set hidden_at = now() where id = 'ad200000-0000-0000-0000-000000000001';
  delete from public.comments where id = 'ad200000-0000-0000-0000-000000000001';
  assert (select comment_count from public.blurbs where id = 'ad100000-0000-0000-0000-000000000002') = 2, 'no double decrement on delete';
end $$;

-- ---------------------------------------------------------------- 9. delete_comment
select pg_temp.as_user('ad000000-0000-0000-0000-00000000000c');
set role authenticated;
do $$ begin
  -- RLS hides bob's comment from carol, so a direct delete matches nothing …
  assert pg_temp.touched($q$delete from public.comments where id = 'ad200000-0000-0000-0000-000000000002'$q$) = 0, 'direct delete by pod owner matches nothing';
  -- … the RPC works for the pod's author.
  perform public.delete_comment('ad200000-0000-0000-0000-000000000002');
end $$;
reset role;
select pg_temp.as_user('ad000000-0000-0000-0000-00000000000d');
set role authenticated;
do $$ begin
  assert pg_temp.err($q$select public.delete_comment('ad200000-0000-0000-0000-000000000003')$q$) = '42501: You can’t delete that comment.', 'strangers refused';
  assert pg_temp.err($q$select public.delete_comment('ad200000-0000-0000-0000-0000000000ff')$q$) like 'P0002:%', 'missing comment';
end $$;
reset role;
select pg_temp.as_user('ad000000-0000-0000-0000-00000000000b');
set role authenticated;
select public.delete_comment('ad200000-0000-0000-0000-000000000003');
reset role;
do $$ begin
  assert not exists (select 1 from public.comments where id in ('ad200000-0000-0000-0000-000000000002', 'ad200000-0000-0000-0000-000000000003')), 'both deleted';
  assert (select comment_count from public.blurbs where id = 'ad100000-0000-0000-0000-000000000002') = 0, 'comment_count 0';
  assert not has_function_privilege('anon', 'public.delete_comment(uuid)', 'execute'), 'anon can''t call delete_comment';
end $$;

-- ---------------------------------------------------------------- 5. saves + blocks
insert into public.collections (id, owner_id, name) values
  ('ad300000-0000-0000-0000-000000000001', 'ad000000-0000-0000-0000-00000000000b', 'mine'),
  ('ad300000-0000-0000-0000-000000000002', 'ad000000-0000-0000-0000-00000000000c', 'carol''s');
select pg_temp.as_user('ad000000-0000-0000-0000-00000000000b');
set role authenticated;
do $$ begin
  assert pg_temp.err($q$update public.saves set blurb_id = 'ad100000-0000-0000-0000-000000000001' where user_id = 'ad000000-0000-0000-0000-00000000000b'$q$) like '42501:%', 'save can''t be re-pointed';
  assert pg_temp.err($q$update public.saves set collection_id = 'ad300000-0000-0000-0000-000000000002' where user_id = 'ad000000-0000-0000-0000-00000000000b'$q$) like '42501:%', 'not into someone else''s collection';
  assert pg_temp.touched($q$update public.saves set collection_id = 'ad300000-0000-0000-0000-000000000001' where user_id = 'ad000000-0000-0000-0000-00000000000b'$q$) = 1, 'into own collection';
  insert into public.blocks (blocker_id, blocked_id) values ('ad000000-0000-0000-0000-00000000000b', 'ad000000-0000-0000-0000-00000000000d');
  assert pg_temp.err($q$update public.blocks set blocked_id = 'ad000000-0000-0000-0000-00000000000c' where blocker_id = 'ad000000-0000-0000-0000-00000000000b'$q$) like '42501:%', 'blocks can''t be edited';
  assert pg_temp.touched($q$delete from public.blocks where blocker_id = 'ad000000-0000-0000-0000-00000000000b'$q$) = 1, 'unblock by delete';
end $$;
reset role;

-- ---------------------------------------------------------------- 6. follow_from_count
insert into public.blurbs (id, author_id, status, is_anonymous, raw_path, duration_ms)
  values ('ad100000-0000-0000-0000-000000000003', 'ad000000-0000-0000-0000-00000000000c', 'ready', true, 'x', 48000);
select pg_temp.as_user('ad000000-0000-0000-0000-00000000000d');
set role authenticated;
do $$ begin
  insert into public.follows (follower_id, followee_id, source_blurb_id) values ('ad000000-0000-0000-0000-00000000000d', 'ad000000-0000-0000-0000-00000000000c', 'ad100000-0000-0000-0000-000000000001');
  delete from public.follows where follower_id = 'ad000000-0000-0000-0000-00000000000d';
  insert into public.follows (follower_id, followee_id, source_blurb_id) values ('ad000000-0000-0000-0000-00000000000d', 'ad000000-0000-0000-0000-00000000000c', 'ad100000-0000-0000-0000-000000000003');
  delete from public.follows where follower_id = 'ad000000-0000-0000-0000-00000000000d';
  insert into public.follows (follower_id, followee_id, source_blurb_id, created_at) values ('ad000000-0000-0000-0000-00000000000d', 'ad000000-0000-0000-0000-00000000000c', 'ad100000-0000-0000-0000-000000000002', '2099-01-01');
end $$;
reset role;
do $$ begin
  assert (select follow_from_count from public.blurbs where id = 'ad100000-0000-0000-0000-000000000001') = 0, 'someone else''s pod not credited';
  assert (select follow_from_count from public.blurbs where id = 'ad100000-0000-0000-0000-000000000003') = 0, 'anonymous pod not credited';
  assert (select follow_from_count from public.blurbs where id = 'ad100000-0000-0000-0000-000000000002') = 1, 'followee''s pod credited';
  assert (select created_at from public.follows where follower_id = 'ad000000-0000-0000-0000-00000000000d') <= now(), 'follow created_at forced';
  delete from public.follows where follower_id = 'ad000000-0000-0000-0000-00000000000d';
  assert (select follow_from_count from public.blurbs where id = 'ad100000-0000-0000-0000-000000000002') = 0, 'unfollow subtracts';
end $$;

-- ---------------------------------------------------------------- 8. get_replies / get_comments
select pg_temp.as_user('ad000000-0000-0000-0000-00000000000b');
set role authenticated;
select public.create_blurb('ad100000-0000-0000-0000-000000000014', 'ad000000-0000-0000-0000-00000000000b/r3.m4a', 48000, null, 'tips', false, 'ad100000-0000-0000-0000-000000000002');
insert into public.comments (id, blurb_id, author_id, body) values
  ('ad200000-0000-0000-0000-000000000004', 'ad100000-0000-0000-0000-000000000002', 'ad000000-0000-0000-0000-00000000000b', 'soon hidden');
reset role;
update public.profiles set suspended_until = 'infinity', suspension_reason = 'age' where id = 'ad000000-0000-0000-0000-00000000000b';
do $$ begin
  perform pg_temp.as_user('ad000000-0000-0000-0000-00000000000b');
  assert exists (select 1 from public.get_replies('ad100000-0000-0000-0000-000000000002') where id = 'ad100000-0000-0000-0000-000000000014'), 'author sees own processing reply';
  assert exists (select 1 from public.get_comments('ad100000-0000-0000-0000-000000000002') where id = 'ad200000-0000-0000-0000-000000000004'), 'author sees own comment';
  perform pg_temp.as_user('ad000000-0000-0000-0000-00000000000c');
  assert not exists (select 1 from public.get_replies('ad100000-0000-0000-0000-000000000002') where id = 'ad100000-0000-0000-0000-000000000014'), 'others don''t see a processing reply';
  assert not exists (select 1 from public.get_comments('ad100000-0000-0000-0000-000000000002') where id = 'ad200000-0000-0000-0000-000000000004'), 'age-suspended author''s comment hidden';
end $$;
update public.profiles set suspended_until = null, suspension_reason = null where id = 'ad000000-0000-0000-0000-00000000000b';

-- ---------------------------------------------------------------- 1 + 11. account deletion with a duet
-- alice listens to carol's pod (listener_key = her uid), then deletes her account.
select pg_temp.as_user('ad000000-0000-0000-0000-00000000000a');
set role authenticated;
select public.record_listen('ad100000-0000-0000-0000-000000000002', 48000, true);
select public.delete_my_account();
reset role;
select pg_temp.as_service();
set role service_role;
select public.finish_account_deletion('ad000000-0000-0000-0000-00000000000a');
reset role;
do $$ begin
  assert not exists (select 1 from public.profiles where id = 'ad000000-0000-0000-0000-00000000000a'), 'alice deleted despite the duet';
  assert (select count(*) from public.listens where listener_key = 'ad000000-0000-0000-0000-00000000000a') = 0, 'listens unlinked';
  assert (select count(*) from public.listens where blurb_id = 'ad100000-0000-0000-0000-000000000002' and listener_key = 'deleted') = 1, 'listen kept, anonymised';
  assert (select parent_id is null and parent_deleted and not is_duet and status = 'ready' from public.blurbs where id = 'ad100000-0000-0000-0000-000000000012'), 'duet became a reply to a deleted pod';
  assert (select parent_id is null and parent_deleted from public.blurbs where id = 'ad100000-0000-0000-0000-000000000011'), 'reply marked';
  assert not (select parent_deleted from public.blurbs where id = 'ad100000-0000-0000-0000-000000000013'), 'other replies untouched';
  perform pg_temp.as_user('ad000000-0000-0000-0000-00000000000c');
  assert not exists (select 1 from public.get_feed('following', p_limit => 50) where id in ('ad100000-0000-0000-0000-000000000011', 'ad100000-0000-0000-0000-000000000012')), 'not in Following';
  assert not exists (select 1 from public.get_feed('for_you', p_limit => 50) where id in ('ad100000-0000-0000-0000-000000000011', 'ad100000-0000-0000-0000-000000000012')), 'not in For You';
  assert not exists (select 1 from public.get_feed('trending', p_limit => 50) where id in ('ad100000-0000-0000-0000-000000000011', 'ad100000-0000-0000-0000-000000000012')), 'not in Trending';
  assert (select count(*) from public.get_profile_blurbs('ad000000-0000-0000-0000-00000000000b', 'replies', 50)
          where id in ('ad100000-0000-0000-0000-000000000011', 'ad100000-0000-0000-0000-000000000012')) = 2, 'still on bob''s Replies tab';
  assert not exists (select 1 from public.get_profile_blurbs('ad000000-0000-0000-0000-00000000000b', 'blurbs', 50)
          where id in ('ad100000-0000-0000-0000-000000000011', 'ad100000-0000-0000-0000-000000000012')), 'not on bob''s Pods tab';
end $$;

-- A reply deleted outright (its author's account deleted) stops counting.
do $$ begin
  assert (select reply_count from public.blurbs where id = 'ad100000-0000-0000-0000-000000000002') = 1, 'R2 counted';
  delete from public.blurbs where id = 'ad100000-0000-0000-0000-000000000013';
  assert (select reply_count from public.blurbs where id = 'ad100000-0000-0000-0000-000000000002') = 0, 'deleted reply subtracted';
end $$;

-- ---------------------------------------------------------------- 10. usernames are screened
delete from public.jobs where type = 'moderate_profile';
select pg_temp.as_user('ad000000-0000-0000-0000-00000000000d');
set role authenticated;
update public.profiles set handle = 'audit.badname' where id = 'ad000000-0000-0000-0000-00000000000d';
reset role;
do $$
declare v text;
begin
  assert (select count(*) from public.jobs where type = 'moderate_profile' and payload ->> 'profile_id' = 'ad000000-0000-0000-0000-00000000000d') = 1,
    'a username change queues screening';
  perform pg_temp.as_service();
  assert public.clear_flagged_handle('ad000000-0000-0000-0000-00000000000d', 'someoldname') is null, 'stale screening changes nothing';
  v := public.clear_flagged_handle('ad000000-0000-0000-0000-00000000000d', 'audit.badname');
  assert v ~ '^user[0-9a-f]{8}$', 'replacement username: ' || coalesce(v, 'null');
  assert (select handle::text from public.profiles where id = 'ad000000-0000-0000-0000-00000000000d') = v, 'handle replaced';
  assert (select display_name from public.profiles where id = 'ad000000-0000-0000-0000-00000000000d') = v, 'display name follows';
  assert not exists (select 1 from public.handle_history where old_handle = 'audit.badname'), 'flagged name doesn''t redirect';
  assert public.handle_problem('audit.badname', null) = 'That username is reserved.', 'flagged name can''t be taken';
  assert not has_function_privilege('authenticated', 'public.clear_flagged_handle(uuid, text)', 'execute'), 'service role only';
end $$;

-- ---------------------------------------------------------------- 2 + 11. job queue
insert into public.blurbs (id, author_id, status, raw_path, duration_ms) values
  ('ad100000-0000-0000-0000-000000000021', 'ad000000-0000-0000-0000-00000000000c', 'processing', 'ad000000-0000-0000-0000-00000000000c/s.m4a', 48000),
  ('ad100000-0000-0000-0000-000000000022', 'ad000000-0000-0000-0000-00000000000c', 'processing', 'ad000000-0000-0000-0000-00000000000c/t.m4a', 48000);
update public.jobs set status = 'done' where status in ('queued', 'running');
delete from public.notifications where user_id = 'ad000000-0000-0000-0000-00000000000c' and type = 'moderation';
-- A job whose worker died on its last attempt, and one that still has attempts left.
insert into public.jobs (type, blurb_id, status, attempts, max_attempts, locked_by, locked_at) values
  ('process_audio', 'ad100000-0000-0000-0000-000000000021', 'running', 3, 3, 'dead', now() - interval '11 minutes'),
  ('process_audio', 'ad100000-0000-0000-0000-000000000022', 'running', 1, 3, 'dead', now() - interval '11 minutes');
select pg_temp.as_service();
set role service_role;
do $$
declare j public.jobs;
begin
  select * into j from public.claim_job('w1', array['process_audio']);
  assert j.blurb_id = 'ad100000-0000-0000-0000-000000000022' and j.attempts = 2 and j.locked_by = 'w1', 'stale job with attempts left re-claimed';
  assert (select status from public.jobs where blurb_id = 'ad100000-0000-0000-0000-000000000021' and type = 'process_audio' and locked_by is null and attempts = 3) = 'failed',
    'stale job past its cap failed, not re-claimed';
  assert (select status from public.blurbs where id = 'ad100000-0000-0000-0000-000000000021') = 'failed', 'its pod failed';
  assert exists (select 1 from public.notifications where user_id = 'ad000000-0000-0000-0000-00000000000c' and type = 'moderation'
                 and blurb_id = 'ad100000-0000-0000-0000-000000000021' and message like 'Your pod couldn’t be posted%'), 'author told';
  assert exists (select 1 from public.jobs where type = 'delete_audio' and blurb_id = 'ad100000-0000-0000-0000-000000000021' and status = 'queued'), 'upload cleanup queued';
  assert (select count(*) from public.claim_job('w2', array['process_audio'])) = 0, 'nothing else to claim';

  -- Only the holder can finish the job.
  perform public.complete_job(j.id, 'w2');
  perform public.fail_job(j.id, 'boom', 'w2');
  assert (select status = 'running' and locked_by = 'w1' from public.jobs where id = j.id), 'other workers can''t finish it';
  perform public.fail_job(j.id, 'boom', 'w1');
  assert (select status = 'queued' and last_error = 'boom' from public.jobs where id = j.id), 'holder fails it for a retry';
  update public.jobs set run_after = now() where id = j.id;
  select * into j from public.claim_job('w1', array['process_audio']);
  assert j.attempts = 3, 'third attempt';
  perform public.fail_job(j.id, 'still broken', 'w1');
  assert (select status from public.jobs where id = j.id) = 'failed', 'final failure';
  assert (select status = 'failed' and processing_error = 'still broken' from public.blurbs where id = 'ad100000-0000-0000-0000-000000000022'), 'pod failed';
  assert exists (select 1 from public.notifications where type = 'moderation' and blurb_id = 'ad100000-0000-0000-0000-000000000022'), 'author told again';
  -- Older workers (no p_worker) still work.
  perform public.complete_job((select id from public.jobs where type = 'delete_audio' and blurb_id = 'ad100000-0000-0000-0000-000000000021' limit 1));
  assert (select status from public.jobs where type = 'delete_audio' and blurb_id = 'ad100000-0000-0000-0000-000000000021' limit 1) = 'done', 'complete_job without a worker id';
  -- The worker's own permanent failures go through mark_processing_failed.
  assert not public.mark_processing_failed('ad100000-0000-0000-0000-000000000022', 'again', 'The recording was silent'), 'only processing pods';
end $$;
reset role;

-- ---------------------------------------------------------------- 12. uploads: overwrite own files
insert into storage.objects (bucket_id, name, owner) values
  ('uploads', 'ad000000-0000-0000-0000-00000000000b/u.m4a', 'ad000000-0000-0000-0000-00000000000b');
select pg_temp.as_user('ad000000-0000-0000-0000-00000000000b');
set role authenticated;
do $$ begin
  assert pg_temp.touched($q$update storage.objects set owner = owner where bucket_id = 'uploads' and name = 'ad000000-0000-0000-0000-00000000000b/u.m4a'$q$) = 1, 'owner can upsert';
end $$;
reset role;
select pg_temp.as_user('ad000000-0000-0000-0000-00000000000c');
set role authenticated;
do $$ begin
  assert pg_temp.touched($q$update storage.objects set owner = owner where bucket_id = 'uploads' and name = 'ad000000-0000-0000-0000-00000000000b/u.m4a'$q$) = 0, 'others can''t';
end $$;
reset role;

-- ---------------------------------------------------------------- 13. no under-16 account left active
do $$ begin
  assert not exists (
    select 1 from public.profiles p join public.user_private u on u.user_id = p.id
    where u.age_confirmed_at is not null and extract(year from age(current_date, u.birthdate)) < 16
      and p.suspension_reason is distinct from 'age'), 'every confirmed under-16 account is age-blocked';
end $$;

-- ---------------------------------------------------------------- 15. staff hierarchy
update public.profiles set suspended_until = now() + interval '30 days', suspension_reason = 'guidelines'
  where id in ('ad000000-0000-0000-0000-0000000000e1');
do $$ begin
  assert not public.is_moderator('ad000000-0000-0000-0000-0000000000e1'), 'suspended moderator has no powers';
  assert public.is_moderator('ad000000-0000-0000-0000-0000000000e2'), 'active moderator';
  assert public.is_admin('ad000000-0000-0000-0000-0000000000f1'), 'active admin';
end $$;
select pg_temp.as_user('ad000000-0000-0000-0000-0000000000e1');
set role authenticated;
do $$ begin
  assert pg_temp.err($q$select public.mod_act('unsuspend', 'profile', 'ad000000-0000-0000-0000-0000000000e1')$q$) = '42501: Moderators only.', 'suspended mod can''t unsuspend themselves';
end $$;
reset role;
select pg_temp.as_user('ad000000-0000-0000-0000-0000000000e2');
set role authenticated;
do $$ begin
  assert pg_temp.err($q$select public.mod_act('warn', 'profile', 'ad000000-0000-0000-0000-0000000000e2')$q$) = '42501: You can’t moderate your own account.', 'no self-moderation';
  assert pg_temp.err($q$select public.mod_act('ban', 'profile', 'ad000000-0000-0000-0000-0000000000f1')$q$) = '42501: Only admins can take action on staff accounts.', 'mod can''t ban an admin';
  assert pg_temp.err($q$select public.mod_act('unsuspend', 'profile', 'ad000000-0000-0000-0000-0000000000e1')$q$) = '42501: Only admins can take action on staff accounts.', 'mod can''t unsuspend another mod';
  assert pg_temp.err($q$select public.mod_act('warn', 'profile', 'ad000000-0000-0000-0000-00000000000b')$q$) is null, 'mod warns a member';
end $$;
reset role;
select pg_temp.as_user('ad000000-0000-0000-0000-0000000000f1');
set role authenticated;
do $$ begin
  assert pg_temp.err($q$select public.mod_act('unsuspend', 'profile', 'ad000000-0000-0000-0000-0000000000e1')$q$) is null, 'admin can unsuspend a mod';
end $$;
reset role;
do $$ begin
  assert public.is_moderator('ad000000-0000-0000-0000-0000000000e1'), 'reinstated';
  update public.profiles set suspended_until = now() + interval '1 day' where id = 'ad000000-0000-0000-0000-0000000000f1';
  assert not public.is_admin('ad000000-0000-0000-0000-0000000000f1'), 'suspended admin has no powers';
  update public.profiles set suspended_until = null where id = 'ad000000-0000-0000-0000-0000000000f1';
end $$;

-- ---------------------------------------------------------------- 16. admin devices = active tokens
insert into public.device_links (id, code, poll_secret_hash, device_kind, device_label, user_id, status, linked_at) values
  ('ad400000-0000-0000-0000-000000000001', '111111', 'h', 'glasses', 'Glasses', 'ad000000-0000-0000-0000-00000000000b', 'consumed', now()),
  ('ad400000-0000-0000-0000-000000000002', '222222', 'h', 'alexa', 'Echo', 'ad000000-0000-0000-0000-00000000000b', 'linked', now());
insert into public.device_tokens (user_id, link_id, device_kind, device_label, revoked_at) values
  ('ad000000-0000-0000-0000-00000000000b', 'ad400000-0000-0000-0000-000000000001', 'glasses', 'Glasses', null),
  ('ad000000-0000-0000-0000-00000000000b', 'ad400000-0000-0000-0000-000000000002', 'alexa', 'Echo', now());
select pg_temp.as_user('ad000000-0000-0000-0000-0000000000f1');
do $$
declare v jsonb;
begin
  v := public.admin_person('ad000000-0000-0000-0000-00000000000b') -> 'devices';
  assert jsonb_array_length(v) = 1 and v -> 0 ->> 'device' = 'glasses' and v -> 0 ->> 'label' = 'Glasses' and v -> 0 ? 'linked_at',
    'paired (consumed) device listed, revoked one not: ' || v::text;
  v := public.admin_overview(30) -> 'breakdowns' -> 'devices';
  assert (select coalesce(sum((e ->> 'n')::int), 0) from jsonb_array_elements(v) e)
       = (select count(*) from public.device_tokens where revoked_at is null), 'overview counts active tokens: ' || v::text;
end $$;

rollback;

-- Device pairing throttle kinds are accepted.
begin;
insert into public.auth_attempts (kind, key_hash) values ('device_pair_start', 'audit-x'), ('device_pair_poll', 'audit-y');
rollback;
