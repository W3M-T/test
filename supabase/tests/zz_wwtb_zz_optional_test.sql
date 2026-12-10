-- WWTB topics with only context and/or a link (20261218000001): no typed title, a heading made
-- from the context or the link's site, replaced by the AI headline. Own people and week, rolled back.
begin;

insert into auth.users (id, email, email_confirmed_at) values
  ('c8b00000-0000-0000-0000-000000000001', 'opt1@example.com', now());
insert into wwtb.members (display_name, hue, user_id, linked_at) values
  ('Opt', 40, 'c8b00000-0000-0000-0000-000000000001', now());

create or replace function pg_temp.oraises(p_sql text, p_like text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if position(p_like in sqlerrm) = 0 then raise notice 'unexpected error: %', sqlerrm; return false; end if;
  return true;
end $$;

do $$
declare
  u uuid := 'c8b00000-0000-0000-0000-000000000001';
  t_open timestamptz := '2027-07-06 12:00-05';
  w integer; a integer; b integer; c integer; j jsonb;
begin
  w := (wwtb.board(u, t_open) -> 'week' ->> 'id')::integer;

  -- Neither context nor link: refused.
  assert pg_temp.oraises(format($q$select wwtb.add_topic(%L, %s, '', '', '', %L)$q$, u, w, t_open), 'Add some context or a link'), 'empty refused';

  -- Context only: heading is its first line.
  a := wwtb.add_topic(u, w, '', E'Schools are trying four-day weeks\nMore detail here.', '', t_open);
  assert (select title || '/' || title_auto from wwtb.topics where id = a) = 'Schools are trying four-day weeks/true', 'heading from context';

  -- A long first line is cut at a word with an ellipsis.
  c := wwtb.add_topic(u, w, null, repeat('word ', 40), null, t_open);
  assert (select title from wwtb.topics where id = c) = repeat('word ', 15) || 'word…', 'long context cut at a word';

  -- Link only: heading is the site, description stays empty.
  b := wwtb.add_topic(u, w, '', '', 'https://www.example.com/news/story', t_open);
  assert (select title || '|' || description from wwtb.topics where id = b) = 'example.com|', 'heading from link site';
  j := public.wwtb_summary_input(b, 0);
  assert (j ->> 'title_auto')::boolean and j ->> 'link' = 'https://www.example.com/news/story', 'summary input says the title is automatic';

  -- The AI headline replaces an automatic heading...
  assert public.wwtb_summary_done(b, 0, 'A summary.', false, '  City votes on new bike lanes ');
  assert (select title from wwtb.topics where id = b) = 'City votes on new bike lanes', 'AI headline stored';
  -- ...the four-argument call still works (older worker), and leaves the heading alone.
  assert public.wwtb_summary_done(a, 0, 'Another summary.', false);
  assert (select title from wwtb.topics where id = a) = 'Schools are trying four-day weeks';

  -- A typed title is kept, even when the job sends a headline.
  c := wwtb.add_topic(u, w, 'Typed title', 'ctx', null, t_open);
  assert not (select title_auto from wwtb.topics where id = c);
  assert public.wwtb_summary_done(c, 0, 'S.', false, 'AI headline');
  assert (select title from wwtb.topics where id = c) = 'Typed title', 'typed title kept';

  -- Editing to context only makes the heading automatic again.
  perform wwtb.edit_topic(u, c, '', 'New context', null, t_open + interval '1 minute');
  assert (select title || '/' || title_auto from wwtb.topics where id = c) = 'New context/true';

  -- The board shows title_auto.
  assert (select bool_and(x ? 'title_auto') from jsonb_array_elements(wwtb.board(u, t_open) -> 'topics') x), 'board has title_auto';
  assert not has_function_privilege('authenticated', 'public.wwtb_summary_done(integer, integer, text, boolean, text)', 'execute'), 'worker function hidden';
end $$;

rollback;
