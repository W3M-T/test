-- Silent reads (20261217000001): reading a pod with the sound off is recorded on its own and is
-- never a listen: listen counts, completions and scores don't move.
create or replace function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, false);
$$;
create or replace function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', '{"role":"anon"}', false);
$$;
grant execute on all functions in schema pg_temp to authenticated, anon;

insert into auth.users (id, email, raw_user_meta_data) values
  ('2a000000-0000-0000-0000-000000000001', 'reads-author@example.com', '{}'),
  ('2a000000-0000-0000-0000-000000000002', 'reads-reader@example.com', '{}');
update public.profiles set onboarded_at = now() where id::text like '2a000000-%';
insert into public.blurbs (id, author_id, status, duration_ms, audio_url, raw_path) values
  ('2b000000-0000-0000-0000-000000000001', '2a000000-0000-0000-0000-000000000001', 'ready', 60000, 'https://cdn.example/reads.m4a', 'x/reads.m4a'),
  ('2b000000-0000-0000-0000-000000000002', '2a000000-0000-0000-0000-000000000001', 'held', 60000, null, 'x/held.m4a');

select pg_temp.as_user('2a000000-0000-0000-0000-000000000002');
set role authenticated;
do $$
begin
  -- Swiping past isn't a read.
  perform public.record_read('2b000000-0000-0000-0000-000000000001', 600, false, 'web');
  -- A real, partial read.
  perform public.record_read('2b000000-0000-0000-0000-000000000001', 20000, false, 'web');
  -- A burst right after is ignored.
  perform public.record_read('2b000000-0000-0000-0000-000000000001', 60000, true, 'web');
  -- Held pods can't be read.
  perform public.record_read('2b000000-0000-0000-0000-000000000002', 30000, false, 'web');
  -- The table itself is closed to clients.
  begin
    perform 1 from public.reads;
    assert false, 'clients cannot read the reads table';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

do $$
declare b public.blurbs;
begin
  select * into b from public.blurbs where id = '2b000000-0000-0000-0000-000000000001';
  assert b.read_count = 1 and b.read_complete_count = 0 and b.anon_read_count = 0, format('one partial read (%s/%s/%s)', b.read_count, b.read_complete_count, b.anon_read_count);
  assert b.listen_count = 0 and b.completion_count = 0 and b.replay_count = 0 and b.anon_play_count = 0, 'a read is never a listen';
  assert (select count(*) from public.listens where blurb_id = b.id) = 0, 'no listen rows';
  assert (select count(*) from public.reads where blurb_id = b.id) = 1, 'one read row';
  assert (select read_ms from public.reads where blurb_id = b.id) = 20000, 'time read';
  assert (select count(*) from public.reads where blurb_id = '2b000000-0000-0000-0000-000000000002') = 0, 'held pod not recorded';
  -- Later, the same person reads it to the end: still one reader, now complete. (Past the 5 s burst window.)
  update public.reads set created_at = now() - interval '1 minute' where blurb_id = b.id;
end $$;

select pg_temp.as_user('2a000000-0000-0000-0000-000000000002');
set role authenticated;
select public.record_read('2b000000-0000-0000-0000-000000000001', 999999, false, 'feed');
-- Turning sound on part-way is an ordinary listen for the part heard.
select public.record_listen('2b000000-0000-0000-0000-000000000001', 30000, false, false, 'web');
reset role;

select pg_temp.as_anon();
set role anon;
select public.record_read('2b000000-0000-0000-0000-000000000001', 30000, true, 'web');
-- Signed-out callers can't record a read as someone else.
select public.record_read('2b000000-0000-0000-0000-000000000001', 30000, true, 'web', '2a000000-0000-0000-0000-000000000001');
reset role;

do $$
declare b public.blurbs;
begin
  select * into b from public.blurbs where id = '2b000000-0000-0000-0000-000000000001';
  assert b.read_count = 1 and b.read_complete_count = 1, format('same reader, now complete (%s/%s)', b.read_count, b.read_complete_count);
  assert (select max(read_ms) from public.reads where blurb_id = b.id) = 60000, 'read time capped at the pod length';
  assert b.anon_read_count = 2, format('signed-out reads are only counted (%s)', b.anon_read_count);
  assert (select count(*) from public.reads where blurb_id = b.id) = 2, 'no rows for signed-out reads';
  assert b.listen_count = 1, 'the heard part counted as a listen';
  -- Reads go with the account.
  delete from auth.users where id = '2a000000-0000-0000-0000-000000000002';
  assert (select count(*) from public.reads where blurb_id = b.id) = 0, 'reads deleted with the reader';
end $$;

delete from auth.users where id::text like '2a000000-%';
