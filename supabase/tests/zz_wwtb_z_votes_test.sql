-- WWTB thumbs-ups and the top 5 (20261211000001): more than five topics each, voting while the
-- board is open, and the five filled from the top thumbs-ups on the first look after the lock.
-- Self-contained: its own people and weeks in June 2027 (Central daylight time, UTC-5), all rolled
-- back at the end so later tests see no extra weeks.
begin;

insert into auth.users (id, email, email_confirmed_at) values
  ('c8a00000-0000-0000-0000-00000000000a', 'vboss@example.com', now()),
  ('c8a00000-0000-0000-0000-000000000001', 'ann@example.com', now()),
  ('c8a00000-0000-0000-0000-000000000002', 'ben@example.com', now()),
  ('c8a00000-0000-0000-0000-000000000003', 'cat@example.com', now());
update public.profiles set role = 'admin' where id = 'c8a00000-0000-0000-0000-00000000000a';
insert into wwtb.members (display_name, hue, user_id, linked_at) values
  ('Ann', 10, 'c8a00000-0000-0000-0000-000000000001', now()),
  ('Ben', 200, 'c8a00000-0000-0000-0000-000000000002', now()),
  ('Cat', 120, 'c8a00000-0000-0000-0000-000000000003', now());

create temporary table vids (k text primary key, v uuid);
insert into vids values
  ('boss', 'c8a00000-0000-0000-0000-00000000000a'), ('ann', 'c8a00000-0000-0000-0000-000000000001'),
  ('ben', 'c8a00000-0000-0000-0000-000000000002'), ('cat', 'c8a00000-0000-0000-0000-000000000003');
grant all on vids to public;
create or replace function pg_temp.vu(p text) returns uuid language sql as $$ select v from vids where k = p $$;
create or replace function pg_temp.vraises(p_sql text, p_like text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if position(p_like in sqlerrm) = 0 then raise notice 'unexpected error: %', sqlerrm; return false; end if;
  return true;
end $$;
-- Topic ids in pick order.
create or replace function pg_temp.picks(p_week integer) returns integer[] language sql as $$
  select coalesce(array_agg(topic_id order by position), '{}') from wwtb.selections where week_id = p_week $$;

do $$
declare
  t_open timestamptz := '2027-06-01 12:00-05';   -- Tuesday: the board for Monday June 7 is open
  t_lock timestamptz := '2027-06-05 00:00-05';   -- Saturday 12:00 AM: submissions closed
  w integer; b jsonb; t integer[] := '{}'; v integer; extra integer[] := '{}'; top integer[]; msg text;
begin
  b := wwtb.board(pg_temp.vu('ann'), t_open);
  w := (b -> 'week' ->> 'id')::integer;
  assert b -> 'week' ->> 'show_date' = '2027-06-07' and b -> 'week' ->> 'status' = 'open', 'board for June 7 is open';

  -- More than five each: Ann adds seven, a minute apart (so "added first" is clear).
  for i in 1..7 loop
    t := t || wwtb.add_topic(pg_temp.vu('ann'), w, 'Ann topic ' || i, 'desc', null, t_open + make_interval(mins => i));
  end loop;
  t := t || wwtb.add_topic(pg_temp.vu('ben'), w, 'Ben topic', 'desc', null, t_open + interval '10 minutes');
  -- The cap is 20 a person.
  for i in 1..20 loop
    extra := extra || wwtb.add_topic(pg_temp.vu('cat'), w, 'Cat topic ' || i, 'desc', null, t_open + interval '20 minutes');
  end loop;
  assert pg_temp.vraises(format($q$select wwtb.add_topic(pg_temp.vu('cat'), %s, 'One too many', 'desc', null, '2027-06-01 13:00-05')$q$, w),
    'already added 20'), 'the 21st is refused';
  foreach v in array extra loop perform wwtb.withdraw_topic(pg_temp.vu('cat'), v, t_open + interval '30 minutes'); end loop;

  -- Thumbs-ups: t[3] three, t[1] and t[5] two each (t[1] added first), then ones.
  perform wwtb.vote_topic(pg_temp.vu('ann'), t[3], true, t_open);
  perform wwtb.vote_topic(pg_temp.vu('ben'), t[3], true, t_open);
  assert wwtb.vote_topic(pg_temp.vu('cat'), t[3], true, t_open) = 3, 'returns the count';
  assert wwtb.vote_topic(pg_temp.vu('cat'), t[3], true, t_open) = 3, 'once each';
  perform wwtb.vote_topic(pg_temp.vu('ben'), t[5], true, t_open);
  perform wwtb.vote_topic(pg_temp.vu('cat'), t[5], true, t_open);
  perform wwtb.vote_topic(pg_temp.vu('ben'), t[1], true, t_open);
  perform wwtb.vote_topic(pg_temp.vu('ann'), t[1], true, t_open); -- your own counts too
  perform wwtb.vote_topic(pg_temp.vu('cat'), t[7], true, t_open);
  perform wwtb.vote_topic(pg_temp.vu('cat'), t[4], true, t_open);
  perform wwtb.vote_topic(pg_temp.vu('ann'), t[8], true, t_open);
  perform wwtb.vote_topic(pg_temp.vu('ben'), t[2], true, t_open);
  perform wwtb.vote_topic(pg_temp.vu('ann'), t[6], true, t_open);
  assert wwtb.vote_topic(pg_temp.vu('ann'), t[6], false, t_open) = 0, 'thumbs-up off';
  assert pg_temp.vraises(format($q$select wwtb.vote_topic(pg_temp.vu('boss'), %s, true, '2027-06-01 12:00-05')$q$, t[1]), 'Link your account'),
    'an admin without a roster row can''t vote';
  assert pg_temp.vraises(format($q$select wwtb.vote_topic(pg_temp.vu('ann'), %s, true, '2027-06-01 12:00-05')$q$, extra[1]), 'no longer on the board'),
    'withdrawn topics can''t be voted on';

  b := wwtb.board(pg_temp.vu('ben'), t_open);
  assert jsonb_path_exists(b, '$.topics[*] ? (@.id == $id && @.votes == 3)', jsonb_build_object('id', t[3])), 'board shows the count';
  assert (select x -> 'voter_ids' from jsonb_array_elements(b -> 'topics') x where (x ->> 'id')::integer = t[1])
    = jsonb_build_array((select id from wwtb.members where user_id = pg_temp.vu('ann')), (select id from wwtb.members where user_id = pg_temp.vu('ben'))),
    'and who (same moment: by roster order)';
  assert jsonb_path_exists(b, '$.topics[*] ? (@.id == $id && @.votes == 0 && @.voter_ids.size() == 0)', jsonb_build_object('id', t[6])), 'none is zero';
  assert pg_temp.picks(w) = '{}', 'nothing picked while open';

  -- Locked: voting stops, and the first look fills the five.
  assert pg_temp.vraises(format($q$select wwtb.vote_topic(pg_temp.vu('ann'), %s, true, '2027-06-05 00:00-05')$q$, t[2]), 'closed when submissions closed'),
    'no thumbs-ups after the lock';
  b := wwtb.board(pg_temp.vu('cat'), t_lock);
  top := array[t[3], t[1], t[5], t[2], t[4]];
  assert pg_temp.picks(w) = top, format('top five by thumbs-ups, ties to the earliest: got %s want %s', pg_temp.picks(w), top);
  assert (select selected_by from wwtb.selections where week_id = w and position = 1) is null, 'filled by WWTB, not a person';
  assert jsonb_path_exists(b, '$.topics[*] ? (@.id == $id && @.position == 1)', jsonb_build_object('id', t[3])), 'the board shows them picked';
  assert (select autofilled_at from wwtb.weeks where id = w) = t_lock, 'once per week';
  assert (select count(*) from wwtb.events where week_id = w and kind = 'autofilled') = 1, 'logged';
  select body into msg from wwtb.messages where kind = 'system' and body like 'WWTB put the top thumbs-ups%' order by id desc limit 1;
  assert msg like '%1. “Ann topic 3”%' and msg like '%5. “Ann topic 4”%', 'the room is told: ' || coalesce(msg, 'nothing');

  -- People can change them, and it isn't redone.
  perform wwtb.deselect_topic(pg_temp.vu('ben'), w, t[4], t_lock + interval '1 minute');
  perform wwtb.select_topic(pg_temp.vu('ben'), w, t[7], t_lock + interval '2 minutes');
  perform wwtb.deselect_topic(pg_temp.vu('ben'), w, t[2], t_lock + interval '3 minutes');
  perform wwtb.board(pg_temp.vu('ann'), t_lock + interval '1 hour');
  assert pg_temp.picks(w) = array[t[3], t[1], t[5], t[7]], 'changes stick';
  assert (select count(*) from wwtb.events where week_id = w and kind = 'autofilled') = 1, 'still once';

  -- Reopened and locked again: picks already there, so they stay.
  perform wwtb.admin_reopen(pg_temp.vu('boss'), w, '2027-06-06 12:00-05', t_lock + interval '2 hours');
  assert (select autofilled_at from wwtb.weeks where id = w) is null, 'reopen clears the mark';
  perform wwtb.board(pg_temp.vu('ann'), '2027-06-06 12:00-05');
  assert pg_temp.picks(w) = array[t[3], t[1], t[5], t[7]], 'existing picks are kept at the new lock';
  assert (select autofilled_at from wwtb.weeks where id = w) is not null, 'marked again';
end $$;

-- A week with no thumbs-ups: nothing is filled.
do $$
declare w integer;
begin
  w := (wwtb.board(pg_temp.vu('ann'), '2027-06-15 12:00-05') -> 'week' ->> 'id')::integer;
  assert (select show_date from wwtb.weeks where id = w) = '2027-06-21', 'next board';
  perform wwtb.add_topic(pg_temp.vu('ann'), w, 'Quiet one', 'desc', null, '2027-06-15 12:00-05');
  perform wwtb.add_topic(pg_temp.vu('ben'), w, 'Quiet two', 'desc', null, '2027-06-15 12:01-05');
  perform wwtb.board(pg_temp.vu('ann'), '2027-06-19 00:00-05');
  assert pg_temp.picks(w) = '{}', 'no thumbs-ups, no picks';
  assert not exists (select 1 from wwtb.events where week_id = w and kind = 'autofilled'), 'nothing logged';
end $$;

-- A page left open over the lock: selecting fills the five first, then adds the choice.
do $$
declare w integer; a integer; c integer; d integer;
begin
  w := (wwtb.board(pg_temp.vu('ann'), '2027-06-22 12:00-05') -> 'week' ->> 'id')::integer;
  a := wwtb.add_topic(pg_temp.vu('ann'), w, 'Voted A', 'desc', null, '2027-06-22 12:00-05');
  c := wwtb.add_topic(pg_temp.vu('ben'), w, 'Voted C', 'desc', null, '2027-06-22 12:01-05');
  d := wwtb.add_topic(pg_temp.vu('cat'), w, 'Not voted', 'desc', null, '2027-06-22 12:02-05');
  perform wwtb.vote_topic(pg_temp.vu('ben'), a, true, '2027-06-22 13:00-05');
  perform wwtb.vote_topic(pg_temp.vu('ann'), c, true, '2027-06-22 13:00-05');
  perform wwtb.vote_topic(pg_temp.vu('cat'), c, true, '2027-06-22 13:00-05');
  assert wwtb.select_topic(pg_temp.vu('cat'), w, d, '2027-06-26 00:05-05') = 3, 'the choice goes after the filled ones';
  assert pg_temp.picks(w) = array[c, a, d], 'filled first';
end $$;

-- Only signed-in people can call it.
do $$
begin
  assert has_function_privilege('authenticated', 'public.wwtb_vote(integer, boolean)', 'execute'), 'members can vote';
  assert not has_function_privilege('anon', 'public.wwtb_vote(integer, boolean)', 'execute'), 'anon cannot';
  assert not has_function_privilege('authenticated', 'wwtb.vote_topic(uuid, integer, boolean, timestamptz)', 'execute'), 'inner function is private';
  assert not has_function_privilege('authenticated', 'wwtb.autofill(integer, timestamptz)', 'execute'), 'autofill is private';
end $$;

rollback;
