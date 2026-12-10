-- WWTB (20261207000001, team codes in 20261207000003): access, the weekly cycle in Central time (DST weeks too), the cutoff,
-- caps, the five picks, the admin tools, the summary queue and API privileges.
-- Times are written with explicit offsets: December is CST (-06), the March DST weekend switches
-- to CDT (-05) on Sunday the 14th, November 1 2026 switches back.

insert into auth.users (id, email, email_confirmed_at) values
  ('b7700000-0000-0000-0000-00000000000a', 'boss@example.com', now()),
  ('b7700000-0000-0000-0000-000000000001', 'jason@example.com', now()),
  ('b7700000-0000-0000-0000-000000000002', 'jayce@example.com', now()),
  ('b7700000-0000-0000-0000-000000000003', 'darris@example.com', now()),
  ('b7700000-0000-0000-0000-0000000000ff', 'stranger@example.com', now());
update public.profiles set role = 'admin' where id = 'b7700000-0000-0000-0000-00000000000a';

create temporary table ids (k text primary key, v uuid);
insert into ids values
  ('boss', 'b7700000-0000-0000-0000-00000000000a'), ('jason', 'b7700000-0000-0000-0000-000000000001'),
  ('jayce', 'b7700000-0000-0000-0000-000000000002'), ('darris', 'b7700000-0000-0000-0000-000000000003'),
  ('stranger', 'b7700000-0000-0000-0000-0000000000ff');
create temporary table t (k text primary key, v integer);
grant all on ids, t to public;

create or replace function pg_temp.uid(p text) returns uuid language sql as $$ select v from ids where k = p $$;
-- True when the statement raises an error whose message contains p_like.
create or replace function pg_temp.raises(p_sql text, p_like text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if position(p_like in sqlerrm) = 0 then raise notice 'unexpected error: %', sqlerrm; return false; end if;
  return true;
end $$;

-- ------------------------------------------------------------------ roster and access
do $$ begin
  assert (select count(*) from wwtb.members) = 5, 'roster seeded by name';
  assert (select count(*) from wwtb.members where user_id is not null) = 0, 'no accounts linked yet';
  assert (wwtb.me(pg_temp.uid('stranger')) ->> 'allowed') = 'false', 'stranger not allowed';
  assert (wwtb.me(pg_temp.uid('boss')) ->> 'allowed') = 'true', 'a Poddn admin is allowed before linking';
  assert pg_temp.raises($q$select wwtb.board('b7700000-0000-0000-0000-0000000000ff', '2026-12-10 12:00-06')$q$, 'not on the WWTB team'), 'stranger refused';
  assert pg_temp.raises($q$select wwtb.board(null, '2026-12-10 12:00-06')$q$, 'Sign in'), 'signed out refused';
  assert pg_temp.raises($q$select wwtb.admin_roster('b7700000-0000-0000-0000-000000000001')$q$, 'not on the WWTB team'), 'unlinked member refused';
end $$;

-- The admin links accounts by email or by Poddn username.
do $$
declare v_handle text;
begin
  perform wwtb.admin_update_member(pg_temp.uid('boss'), (select id from wwtb.members where display_name = 'Jonathan'), 'Jonathan', null, 'BOSS@example.com', '2026-12-08 09:00-06');
  perform wwtb.admin_update_member(pg_temp.uid('boss'), (select id from wwtb.members where display_name = 'Jason'), 'Jason', null, 'jason@example.com', '2026-12-08 09:00-06');
  select handle into v_handle from public.profiles where id = pg_temp.uid('jayce');
  perform wwtb.admin_update_member(pg_temp.uid('boss'), (select id from wwtb.members where display_name = 'Jayce'), 'Jayce', null, '@' || v_handle, '2026-12-08 09:00-06');
  perform wwtb.admin_update_member(pg_temp.uid('boss'), (select id from wwtb.members where display_name = 'Darris'), 'Darris', null, 'darris@example.com', '2026-12-08 09:00-06');
  assert (select count(*) from wwtb.members where user_id is not null) = 4, 'four linked';
  assert pg_temp.raises($q$select wwtb.admin_update_member('b7700000-0000-0000-0000-00000000000a', (select id from wwtb.members where display_name = 'Jay J'), 'Jay J', null, 'jason@example.com', now())$q$, 'already on the roster'), 'one account, one row';
  assert pg_temp.raises($q$select wwtb.admin_update_member('b7700000-0000-0000-0000-00000000000a', (select id from wwtb.members where display_name = 'Jay J'), 'Jay J', null, 'nobody@example.com', now())$q$, 'No Poddn account'), 'unknown account';
  assert pg_temp.raises($q$select wwtb.admin_update_member('b7700000-0000-0000-0000-000000000001', 1, 'x', null, '', now())$q$, 'Only the admin'), 'members cannot edit the roster';
  assert (wwtb.me(pg_temp.uid('jason')) ->> 'name') = 'Jason', 'linked member allowed';
  assert (wwtb.admin_roster(pg_temp.uid('boss')) -> 0 ->> 'is_me') = 'true', 'admin first in roster';
end $$;

-- ------------------------------------------------------------------ schedule and DST
do $$
declare s record;
begin
  select * into s from wwtb.schedule('2026-12-14');
  assert s.opens_at = '2026-12-08 00:00-06', 'opens Tuesday 12:00 AM';
  assert s.locks_at = '2026-12-12 00:00-06', 'locks Saturday 12:00:00 AM';
  assert s.show_at = '2026-12-14 17:30-06', 'show Monday 5:30 PM';
  assert s.rollover_at = '2026-12-15 00:00-06', 'next board Tuesday';
  -- DST starts Sunday March 14 2027: lock in CST, show in CDT.
  select * into s from wwtb.schedule('2027-03-15');
  assert s.locks_at = '2027-03-13 06:00+00', 'DST start: lock Sat 00:00 CST';
  assert s.show_at = '2027-03-15 22:30+00', 'DST start: show 5:30 PM CDT';
  assert to_char(s.show_at at time zone 'America/Chicago', 'Dy HH24:MI') = 'Mon 17:30';
  assert to_char((s.locks_at - interval '1 second') at time zone 'America/Chicago', 'Dy HH24:MI:SS') = 'Fri 23:59:59';
  -- DST ends Sunday November 1 2026: lock in CDT, show in CST.
  select * into s from wwtb.schedule('2026-11-02');
  assert s.locks_at = '2026-10-31 05:00+00', 'DST end: lock Sat 00:00 CDT';
  assert s.show_at = '2026-11-02 23:30+00', 'DST end: show 5:30 PM CST';
  assert to_char(s.show_at at time zone 'America/Chicago', 'Dy HH24:MI') = 'Mon 17:30';
  assert to_char((s.locks_at - interval '1 second') at time zone 'America/Chicago', 'Dy HH24:MI:SS') = 'Fri 23:59:59';
  -- The coming Monday.
  assert wwtb.next_show_date('2026-12-08 00:00-06') = '2026-12-14';
  assert wwtb.next_show_date('2026-12-14 23:59-06') = '2026-12-14';
  assert wwtb.next_show_date('2026-12-15 00:00-06') = '2026-12-21';
end $$;

-- ------------------------------------------------------------------ the cutoff (fake clock), caps, links
do $$
declare b jsonb; w integer; v integer;
begin
  b := wwtb.board(pg_temp.uid('jason'), '2026-12-10 12:00-06');
  w := (b -> 'week' ->> 'id')::int;
  insert into t values ('week', w);
  assert b -> 'week' ->> 'show_date' = '2026-12-14', 'current week';
  assert b -> 'week' ->> 'status' = 'open';
  -- 11:59:59 PM Friday is accepted; 12:00:00 AM Saturday is refused, even with the week id from a stale page.
  v := wwtb.add_topic(pg_temp.uid('jason'), w, 'Why self-checkout lanes are disappearing', 'Some grocery chains are scaling back.', 'https://example.com/a', '2026-12-11 23:59:59-06');
  insert into t values ('t1', v);
  assert pg_temp.raises(format($q$select wwtb.add_topic(pg_temp.uid('jason'), %s, 'Too late', 'desc', null, '2026-12-12 00:00:00-06')$q$, w), 'Submissions are closed'), 'refused at midnight';
  assert pg_temp.raises(format($q$select wwtb.add_topic(pg_temp.uid('jason'), %s, 'Too late', 'desc', null, '2026-12-12 00:00:00.001-06')$q$, w), 'Submissions are closed'), 'refused just after';
  assert (select count(*) from wwtb.topics where title = 'Too late') = 0;
  -- Edits and withdrawals stop at the cutoff too.
  assert pg_temp.raises(format($q$select wwtb.edit_topic(pg_temp.uid('jason'), %s, 'x', 'y', null, '2026-12-12 00:00-06')$q$, v), 'Submissions are closed');
  assert pg_temp.raises(format($q$select wwtb.withdraw_topic(pg_temp.uid('jason'), %s, '2026-12-12 00:00-06')$q$, v), 'Submissions are closed');
  -- Only your own.
  assert pg_temp.raises(format($q$select wwtb.edit_topic(pg_temp.uid('jayce'), %s, 'x', 'y', null, '2026-12-10 12:00-06')$q$, v), 'your own');
  perform wwtb.edit_topic(pg_temp.uid('jason'), v, 'Why self-checkout lanes are disappearing', 'Edited description.', 'https://example.com/a', '2026-12-10 22:10-06');
  assert (select edited_at from wwtb.topics where id = v) = '2026-12-10 22:10-06', 'edited mark';
  assert (select summary_version from wwtb.topics where id = v) = 1, 'edit bumps the summary version';
  -- Links: http(s) only.
  assert pg_temp.raises(format($q$select wwtb.add_topic(pg_temp.uid('jayce'), %s, 'x', 'y', 'javascript:alert(1)', '2026-12-10 12:00-06')$q$, w), 'http:// or https://'), 'javascript: refused';
  assert pg_temp.raises(format($q$select wwtb.add_topic(pg_temp.uid('jayce'), %s, 'x', 'y', 'https://user:pw@example.com/', '2026-12-10 12:00-06')$q$, w), 'http:// or https://'), 'credentials refused';
  assert pg_temp.raises(format($q$select wwtb.add_topic(pg_temp.uid('jayce'), %s, '', '  ', null, '2026-12-10 12:00-06')$q$, w), 'Add some context or a link');
  assert pg_temp.raises(format($q$select wwtb.add_topic(pg_temp.uid('jayce'), %s, repeat('x', 121), 'y', null, '2026-12-10 12:00-06')$q$, w), '120 characters');
  assert pg_temp.raises(format($q$select wwtb.add_topic(pg_temp.uid('jayce'), %s, 'x', repeat('y', 501), null, '2026-12-10 12:00-06')$q$, w), '500 characters');
  -- Plain text is stored as typed.
  v := wwtb.add_topic(pg_temp.uid('jayce'), w, '<b>Bold</b> & <script>x</script>', 'desc', null, '2026-12-10 12:00-06');
  assert (select title from wwtb.topics where id = v) = '<b>Bold</b> & <script>x</script>';
  perform wwtb.withdraw_topic(pg_temp.uid('jayce'), v, '2026-12-10 12:01-06');
  -- More than five topics per person is fine now (the cap is 20; zz_wwtb_z_votes_test checks it).
  for i in 1..4 loop
    perform wwtb.add_topic(pg_temp.uid('jason'), w, 'Jason topic ' || i, 'desc', null, '2026-12-10 12:00-06');
  end loop;
  v := wwtb.add_topic(pg_temp.uid('jason'), w, 'Sixth', 'desc', null, '2026-12-10 12:00-06');
  assert v is not null, 'a sixth topic is accepted';
  perform wwtb.withdraw_topic(pg_temp.uid('jason'), v, '2026-12-10 12:00-06');
  -- Others are unaffected.
  for i in 1..3 loop
    perform wwtb.add_topic(pg_temp.uid('jayce'), w, 'Jayce topic ' || i, 'desc', null, '2026-12-10 13:00-06');
    perform wwtb.add_topic(pg_temp.uid('darris'), w, 'Darris topic ' || i, 'desc', null, '2026-12-10 14:00-06');
  end loop;
  assert jsonb_array_length(wwtb.board(pg_temp.uid('darris'), '2026-12-10 15:00-06') -> 'topics') = 11, 'eleven live topics';
  -- A non-member admin can see the board but not post.
  update wwtb.members set user_id = null where display_name = 'Jonathan';
  assert jsonb_array_length(wwtb.board(pg_temp.uid('boss'), '2026-12-10 15:00-06') -> 'topics') = 11, 'admin can see';
  assert pg_temp.raises(format($q$select wwtb.add_topic(pg_temp.uid('boss'), %s, 'x', 'y', null, '2026-12-10 15:00-06')$q$, w), 'Link your account'), 'admin must be on the roster to post';
  update wwtb.members set user_id = pg_temp.uid('boss') where display_name = 'Jonathan';
end $$;

-- ------------------------------------------------------------------ summary queue
do $$
declare v integer := (select v from t where k = 't1'); j public.jobs;
begin
  assert (select count(*) from public.jobs where type = 'wwtb_summary') = 14, 'one job per add or edit (13 adds, 1 edit)';
  select * into j from public.jobs where type = 'wwtb_summary' and (payload ->> 'topic_id')::int = v order by id desc limit 1;
  assert (j.payload ->> 'version')::int = 1 and j.max_attempts = 4, 'latest job is for the edited version';
  assert public.wwtb_summary_input(v, 0) is null, 'stale version gets nothing';
  assert public.wwtb_summary_input(v, 1) ->> 'title' = 'Why self-checkout lanes are disappearing';
  assert public.wwtb_summary_input(v, 1) ? 'link' and not (public.wwtb_summary_input(v, 1) ? 'member_name'), 'no names';
  assert not public.wwtb_summary_done(v, 0, 'old', false), 'stale result discarded';
  assert public.wwtb_summary_done(v, 1, 'A neutral summary.', true);
  assert (select summary_status || '/' || summary_note from wwtb.topics where id = v) = 'ready/description_only';
  -- A failure, then Retry.
  perform wwtb.edit_topic(pg_temp.uid('jason'), v, 'Why self-checkout lanes are disappearing', 'Again.', null, '2026-12-11 08:00-06');
  perform public.wwtb_summary_failed(v, 2);
  assert (select summary_status from wwtb.topics where id = v) = 'failed';
  assert wwtb.retry_summary(pg_temp.uid('darris'), v, '2026-12-11 08:05-06'), 'any member can retry';
  assert (select summary_status || '/' || summary_version from wwtb.topics where id = v) = 'pending/3';
  -- At most 10 runs.
  update wwtb.topics set summary_runs = 10, summary_status = 'failed' where id = v;
  assert pg_temp.raises(format($q$select wwtb.retry_summary(pg_temp.uid('darris'), %s, '2026-12-11 08:06-06')$q$, v), 'cannot be retried');
  update wwtb.topics set summary_runs = 3 where id = v;
end $$;

-- ------------------------------------------------------------------ selecting the five
do $$
declare w integer := (select v from t where k = 'week'); ids integer[]; p integer;
begin
  select array_agg(id order by id) into ids from wwtb.topics where week_id = w and withdrawn_at is null;
  assert pg_temp.raises(format($q$select wwtb.select_topic(pg_temp.uid('jason'), %s, %s, '2026-12-11 23:59:59-06')$q$, w, ids[1]), 'Selecting opens'), 'not while open';
  for i in 1..5 loop
    p := wwtb.select_topic(pg_temp.uid(case when i % 2 = 0 then 'jayce' else 'darris' end), w, ids[i], '2026-12-12 10:00-06');
    assert p = i, 'numbered in order';
  end loop;
  assert wwtb.select_topic(pg_temp.uid('jason'), w, ids[1], '2026-12-12 10:01-06') = 1, 'selecting again is a no-op';
  assert pg_temp.raises(format($q$select wwtb.select_topic(pg_temp.uid('jason'), %s, %s, '2026-12-12 10:02-06')$q$, w, ids[6]), 'Five already selected. Deselect one first.'), 'sixth refused';
  -- Reorder and deselect keep 1..n.
  perform wwtb.move_selection(pg_temp.uid('jason'), w, ids[3], 'up', '2026-12-12 10:03-06');
  assert (select array_agg(topic_id order by position) from wwtb.selections where week_id = w) = array[ids[1], ids[3], ids[2], ids[4], ids[5]];
  assert wwtb.move_selection(pg_temp.uid('jason'), w, ids[1], 'up', '2026-12-12 10:03-06') = 1, 'first stays first';
  perform wwtb.deselect_topic(pg_temp.uid('jason'), w, ids[1], '2026-12-12 10:04-06');
  assert (select array_agg(position order by position) from wwtb.selections where week_id = w) = array[1, 2, 3, 4];
  assert (select topic_id from wwtb.selections where week_id = w and position = 1) = ids[3];
  -- A topic with an unavailable summary can be selected.
  update wwtb.topics set summary_status = 'failed' where id = ids[7];
  assert wwtb.select_topic(pg_temp.uid('jason'), w, ids[7], '2026-12-12 10:05-06') = 5;
  -- Audit.
  assert (select count(*) from wwtb.events where kind = 'selected' and week_id = w) = 6;
  assert exists (select 1 from wwtb.events where kind = 'reordered' and detail like 'Moved % from 3 to 2');
  assert exists (select 1 from wwtb.events where kind = 'deselected' and actor_label = 'Jason');
  -- Admin removal after the cutoff renumbers and is logged.
  perform wwtb.admin_remove_topic(pg_temp.uid('boss'), ids[2], 'duplicate', '2026-12-13 09:00-06');
  assert (select array_agg(position order by position) from wwtb.selections where week_id = w) = array[1, 2, 3, 4];
  assert exists (select 1 from wwtb.events where kind = 'topic_removed' and detail like '% (duplicate)' and actor_label = 'Jonathan');
  -- Read-only after the show.
  assert pg_temp.raises(format($q$select wwtb.select_topic(pg_temp.uid('jason'), %s, %s, '2026-12-14 17:30-06')$q$, w, ids[8]), 'archived'), 'archived after the show';
  assert pg_temp.raises(format($q$select wwtb.admin_remove_topic(pg_temp.uid('boss'), %s, '', '2026-12-14 18:00-06')$q$, ids[8]), 'archived');
end $$;

-- ------------------------------------------------------------------ rollover, past weeks, week controls
do $$
declare w integer := (select v from t where k = 'week'); b jsonb; w2 integer; r jsonb;
begin
  b := wwtb.board(pg_temp.uid('jason'), '2026-12-14 23:59:59-06');
  assert (b -> 'week' ->> 'id')::int = w and b -> 'week' ->> 'status' = 'archived', 'done but not rolled over';
  b := wwtb.board(pg_temp.uid('jason'), '2026-12-15 00:00-06');
  w2 := (b -> 'week' ->> 'id')::int;
  assert w2 <> w and b -> 'week' ->> 'show_date' = '2026-12-21' and jsonb_array_length(b -> 'topics') = 0, 'new board Tuesday';
  r := wwtb.past_weeks(pg_temp.uid('jason'), '2026-12-15 00:00-06');
  assert jsonb_array_length(r) = 1 and (r -> 0 ->> 'pick_count')::int = 4, 'past week listed';
  assert jsonb_array_length(wwtb.past_week(pg_temp.uid('jason'), '2026-12-14', '2026-12-15 00:00-06') -> 'topics') = 10;
  assert wwtb.past_week(pg_temp.uid('jason'), '2026-12-21', '2026-12-15 00:00-06') is null, 'current week is not past';
  -- Move the show to Tuesday 6 PM: lock and rollover move with it.
  r := wwtb.admin_move_show(pg_temp.uid('boss'), w2, '2026-12-22', '18:00', '2026-12-16 09:00-06');
  assert (r ->> 'show_at')::timestamptz = '2026-12-22 18:00-06' and (r ->> 'locks_at')::timestamptz = '2026-12-20 00:00-06'
     and (r ->> 'rollover_at')::timestamptz = '2026-12-23 00:00-06', 'moved';
  -- Reopen until Sunday 8 PM.
  perform wwtb.admin_reopen(pg_temp.uid('boss'), w2, '2026-12-21 20:00-06', '2026-12-20 09:00-06');
  perform wwtb.add_topic(pg_temp.uid('jason'), w2, 'Reopened', 'desc', null, '2026-12-21 19:59:59-06');
  assert pg_temp.raises(format($q$select wwtb.add_topic(pg_temp.uid('jason'), %s, 'x', 'y', null, '2026-12-21 20:00-06')$q$, w2), 'closed');
  -- Close early: archived now, next board opens now, after the latest week.
  perform wwtb.admin_close_week(pg_temp.uid('boss'), w2, '2026-12-21 21:00-06');
  b := wwtb.board(pg_temp.uid('jason'), '2026-12-21 21:00-06');
  assert b -> 'week' ->> 'show_date' = '2026-12-28' and (b -> 'week' ->> 'opens_at')::timestamptz = '2026-12-21 21:00-06', 'next board opens now';
  assert exists (select 1 from wwtb.events where kind = 'week_moved') and exists (select 1 from wwtb.events where kind = 'week_reopened')
     and exists (select 1 from wwtb.events where kind = 'week_closed');
  assert (wwtb.admin_events(pg_temp.uid('boss'), 5, 0) ->> 'total')::int > 20;
end $$;

-- ------------------------------------------------------------------ removing access takes effect at once
do $$
declare m integer := (select id from wwtb.members where display_name = 'Darris');
begin
  perform wwtb.admin_set_active(pg_temp.uid('boss'), m, false, '2026-12-22 09:00-06');
  assert pg_temp.raises($q$select wwtb.board('b7700000-0000-0000-0000-000000000003', '2026-12-22 09:01-06')$q$, 'not on the WWTB team'), 'deactivated';
  assert pg_temp.raises(format($q$select wwtb.admin_set_active(pg_temp.uid('boss'), %s, false, now())$q$, (select id from wwtb.members where display_name = 'Jonathan')), 'yourself');
  perform wwtb.admin_set_active(pg_temp.uid('boss'), m, true, '2026-12-22 09:02-06');
  perform wwtb.admin_update_member(pg_temp.uid('boss'), m, 'Darris', null, '', '2026-12-22 09:03-06');
  assert pg_temp.raises($q$select wwtb.board('b7700000-0000-0000-0000-000000000003', '2026-12-22 09:04-06')$q$, 'not on the WWTB team'), 'unlinked';
  assert (select topic_count from (select (x ->> 'topic_count')::int as topic_count from jsonb_array_elements(wwtb.past_weeks(pg_temp.uid('jason'), '2026-12-22 09:04-06')) x) y order by 1 desc limit 1) > 0, 'past topics keep their rows';
  perform wwtb.admin_update_member(pg_temp.uid('boss'), m, 'Darris', null, 'darris@example.com', '2026-12-22 09:05-06');
end $$;

-- ------------------------------------------------------------------ team codes (20261207000003)
insert into auth.users (id, email, email_confirmed_at) values
  ('b7700000-0000-0000-0000-000000000004', 'jayj@example.com', now()),
  ('b7700000-0000-0000-0000-000000000005', 'guesser@example.com', now());
insert into ids values ('jayj', 'b7700000-0000-0000-0000-000000000004'), ('guesser', 'b7700000-0000-0000-0000-000000000005');
do $$
declare m integer := (select id from wwtb.members where display_name = 'Jay J'); c1 text; c2 text; r jsonb;
begin
  assert pg_temp.raises(format($q$select wwtb.admin_create_code(pg_temp.uid('jason'), %s, now())$q$, m), 'Only the admin'), 'members cannot make codes';
  assert pg_temp.raises(format($q$select wwtb.admin_create_code(pg_temp.uid('boss'), %s, now())$q$, (select id from wwtb.members where display_name = 'Jason')), 'already linked'), 'no codes for linked rows';
  c1 := wwtb.admin_create_code(pg_temp.uid('boss'), m, '2026-12-22 10:00-06');
  assert c1 ~ '^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$', 'code looks like XXXX-XXXX: ' || c1;
  assert (select invite_hash from wwtb.members where id = m) <> c1 and position(replace(c1, '-', '') in (select invite_hash from wwtb.members where id = m)) = 0, 'only a fingerprint is stored';
  assert (select (x ->> 'code_pending')::boolean from jsonb_array_elements(wwtb.admin_roster(pg_temp.uid('boss'))) x where (x ->> 'id')::int = m), 'roster shows the pending code';
  c2 := wwtb.admin_create_code(pg_temp.uid('boss'), m, '2026-12-22 10:01-06');
  assert c1 <> c2, 'a new code';
  r := wwtb.redeem_code(pg_temp.uid('jayj'), c1, '2026-12-22 10:02-06');
  assert not (r ->> 'ok')::boolean, 'the replaced code no longer works';
  assert (wwtb.me(pg_temp.uid('jayj')) ->> 'allowed') = 'false', 'not linked yet';
  assert (wwtb.redeem_code(pg_temp.uid('jayj'), '', now()) ->> 'ok') = 'false', 'empty code';
  -- lower case, no dash, spaces: still the same code
  r := wwtb.redeem_code(pg_temp.uid('jayj'), ' ' || lower(replace(c2, '-', ' ')) || ' ', '2026-12-22 10:03-06');
  assert (r ->> 'ok')::boolean and r ->> 'name' = 'Jay J', 'redeemed: ' || r::text;
  assert (select user_id from wwtb.members where id = m) = pg_temp.uid('jayj'), 'linked to that row';
  assert (select invite_hash is null from wwtb.members where id = m), 'code used up';
  assert (wwtb.me(pg_temp.uid('jayj')) ->> 'name') = 'Jay J', 'now on the team';
  assert (wwtb.redeem_code(pg_temp.uid('jayj'), 'whatever', now()) ->> 'ok') = 'true', 'already a member: fine';
  assert exists (select 1 from wwtb.events where kind = 'code_redeemed' and actor_member_id = m), 'logged';
  assert (wwtb.redeem_code(pg_temp.uid('guesser'), c2, now()) ->> 'ok') = 'false', 'a used code does not work again';
  -- linking by email clears an outstanding code
  perform wwtb.admin_update_member(pg_temp.uid('boss'), m, 'Jay J', null, '', '2026-12-22 10:04-06');
  c1 := wwtb.admin_create_code(pg_temp.uid('boss'), m, '2026-12-22 10:05-06');
  perform wwtb.admin_update_member(pg_temp.uid('boss'), m, 'Jay J', null, 'jayj@example.com', '2026-12-22 10:06-06');
  assert (select invite_hash is null from wwtb.members where id = m), 'linking another way clears the code';
  assert (wwtb.redeem_code(pg_temp.uid('guesser'), c1, now()) ->> 'ok') = 'false', 'cleared code refused';
  -- deactivated rows can't get codes
  perform wwtb.admin_update_member(pg_temp.uid('boss'), m, 'Jay J', null, '', '2026-12-22 10:07-06');
  perform wwtb.admin_set_active(pg_temp.uid('boss'), m, false, '2026-12-22 10:08-06');
  assert pg_temp.raises(format($q$select wwtb.admin_create_code(pg_temp.uid('boss'), %s, now())$q$, m), 'Reactivate'), 'inactive refused';
  perform wwtb.admin_set_active(pg_temp.uid('boss'), m, true, '2026-12-22 10:09-06');
  -- 10 wrong tries an hour
  c1 := wwtb.admin_create_code(pg_temp.uid('boss'), m, '2026-12-22 10:10-06');
  for i in 1..9 loop perform wwtb.redeem_code(pg_temp.uid('guesser'), 'AAAA-AAA' || i, '2026-12-22 10:11-06'); end loop;
  assert (wwtb.redeem_code(pg_temp.uid('guesser'), 'nope', '2026-12-22 10:12-06') ->> 'ok') = 'false', 'tenth wrong try';
  r := wwtb.redeem_code(pg_temp.uid('guesser'), c1, '2026-12-22 10:13-06');
  assert r ->> 'error' like 'Too many tries%', 'locked out even with the right code: ' || r::text;
  r := wwtb.redeem_code(pg_temp.uid('guesser'), c1, '2026-12-22 11:13-06');
  assert (r ->> 'ok')::boolean and r ->> 'name' = 'Jay J', 'an hour later it works';
  assert (wwtb.redeem_code(null, c1, now()) ->> 'ok') = 'false', 'signed out';
end $$;

-- ------------------------------------------------------------------ joining with a code (20261207000004)
insert into auth.users (id, email, email_confirmed_at) values ('b7700000-0000-0000-0000-000000000006', 'joiner@example.com', now());
do $$
declare m integer := (select id from wwtb.members where display_name = 'Jay J'); c text;
begin
  perform wwtb.admin_update_member(pg_temp.uid('boss'), m, 'Jay J', null, '', '2026-12-22 12:00-06');
  c := wwtb.admin_create_code(pg_temp.uid('boss'), m, '2026-12-22 12:01-06');
  assert public.wwtb_peek_code(lower(c)) = 'Jay J', 'peek names the row';
  assert public.wwtb_peek_code('ZZZZ-ZZZZ') is null and public.wwtb_peek_code(null) is null, 'unknown code';
  assert (select invite_hash is not null from wwtb.members where id = m), 'peeking does not use the code';
  assert (public.wwtb_join_redeem('b7700000-0000-0000-0000-000000000006', c) ->> 'ok')::boolean, 'join links';
  assert (select user_id from wwtb.members where id = m) = 'b7700000-0000-0000-0000-000000000006', 'linked to the new account';
  assert public.wwtb_peek_code(c) is null, 'used up';
  insert into public.auth_attempts (kind, key_hash) values ('wwtb_join', 'x'), ('wwtb_google', 'y');
end $$;

-- ------------------------------------------------------------------ not reachable except through the API wrappers
select set_config('request.jwt.claims', json_build_object('sub', 'b7700000-0000-0000-0000-000000000001', 'role', 'authenticated')::text, false);
set role authenticated;
do $$ begin
  assert pg_temp.raises('select count(*) from wwtb.topics', 'permission denied'), 'tables hidden';
  assert pg_temp.raises($q$select wwtb.board('b7700000-0000-0000-0000-00000000000a', now())$q$, 'permission denied'), 'internal functions hidden (no impersonation)';
  assert pg_temp.raises($q$select public.wwtb_summary_done(1, 0, 'x', false)$q$, 'permission denied'), 'worker functions hidden';
  assert pg_temp.raises($q$select public.wwtb_admin_roster()$q$, 'Only the admin'), 'admin functions check the role';
  assert (public.wwtb_me() ->> 'name') = 'Jason', 'wrapper uses auth.uid()';
  assert public.wwtb_board() ? 'week', 'board through the API';
  assert pg_temp.raises('select public.wwtb_admin_create_code(1)', 'Only the admin'), 'codes are admin-only';
  assert (public.wwtb_redeem_code('x') ->> 'ok') = 'true', 'redeem through the API (already a member)';
  assert pg_temp.raises($q$select wwtb.redeem_code('b7700000-0000-0000-0000-00000000000a', 'x', now())$q$, 'permission denied'), 'internal redeem hidden';
  assert pg_temp.raises($q$select public.wwtb_peek_code('x')$q$, 'permission denied'), 'signed-in people cannot peek';
  assert pg_temp.raises($q$select public.wwtb_join_redeem('b7700000-0000-0000-0000-000000000001', 'x')$q$, 'permission denied'), 'only the server links new accounts';
end $$;
reset role;
select set_config('request.jwt.claims', '', false);
set role anon;
do $$ begin
  assert pg_temp.raises('select public.wwtb_board()', 'permission denied'), 'anon cannot call';
  assert pg_temp.raises('select public.wwtb_me()', 'permission denied'), 'anon cannot call me';
  assert pg_temp.raises($q$select public.wwtb_redeem_code('x')$q$, 'permission denied'), 'anon cannot redeem';
  assert pg_temp.raises($q$select public.wwtb_peek_code('x')$q$, 'permission denied'), 'anon cannot peek';
end $$;
reset role;
set role service_role;
do $$ begin
  assert public.wwtb_summary_input(-1, 0) is null, 'worker can call its functions';
  assert public.wwtb_peek_code('ZZZZ-ZZZZ') is null, 'the server can peek';
end $$;
reset role;

do $$ begin
  assert (select bool_and(c.relrowsecurity) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'wwtb' and c.relkind = 'r'), 'RLS on every table';
  assert not exists (select 1 from pg_policies where schemaname = 'wwtb'), 'no policies';
  raise notice 'wwtb assertions passed';
end $$;
