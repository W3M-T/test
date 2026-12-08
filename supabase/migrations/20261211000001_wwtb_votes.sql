-- WWTB: more topics, thumbs-ups, and the top 5 fill the show.
--
-- * Up to 20 topics per person per week (was 5), so the team can put up as many as it likes.
-- * Thumbs-up: each member can thumbs-up any topic on the open board, once each (their own too).
--   Voting closes when submissions close.
-- * When the board locks, the five topics with the most thumbs-ups (ties: the one added first)
--   become the picks, in that order, if nobody has picked yet. Only topics with at least one
--   thumbs-up are used. Anyone can still swap, deselect and reorder them as before.
--   Nothing runs on a schedule, so this happens on the first look after the lock (the board, or any
--   select / deselect / reorder), once per week (weeks.autofilled_at). Reopening the week clears it.

-- ------------------------------------------------------------------ tables
alter table wwtb.weeks add column autofilled_at timestamptz;
-- Weeks that already locked keep the picks they have.
update wwtb.weeks set autofilled_at = coalesce(closed_at, locks_at) where locks_at <= now() or closed_at is not null;

create table wwtb.votes (
  topic_id integer not null references wwtb.topics (id) on delete cascade,
  member_id integer not null references wwtb.members (id),
  created_at timestamptz not null,
  primary key (topic_id, member_id)
);
create index wwtb_votes_member_idx on wwtb.votes (member_id);
alter table wwtb.votes enable row level security;
revoke all on wwtb.votes from public, anon, authenticated;

-- ------------------------------------------------------------------ board payload
-- Each topic carries its thumbs-up count and who gave them (the page shows "you" and names).
create or replace function wwtb.topics_json(p_week integer) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(
      wwtb.topic_json(t, s.position, m) || jsonb_build_object('votes', coalesce(v.n, 0), 'voter_ids', coalesce(v.ids, '[]'::jsonb))
      order by t.created_at desc, t.id desc), '[]'::jsonb)
  from wwtb.topics t
  join wwtb.members m on m.id = t.member_id
  left join wwtb.selections s on s.topic_id = t.id and s.week_id = t.week_id
  left join lateral (
    select count(*)::integer as n, jsonb_agg(x.member_id order by x.created_at, x.member_id) as ids
    from wwtb.votes x where x.topic_id = t.id
  ) v on true
  where t.week_id = p_week and t.withdrawn_at is null and t.removed_at is null
$$;

-- ------------------------------------------------------------------ the top 5 fill the show
create or replace function wwtb.autofill(p_week integer, p_now timestamptz) returns void
language plpgsql set search_path = '' as $$
declare w wwtb.weeks; v_titles text;
begin
  select * into w from wwtb.weeks where id = p_week;
  if w.id is null or w.autofilled_at is not null or wwtb.status(w, p_now) <> 'locked' then return; end if;
  -- One at a time per week (the same row lock select / deselect / reorder take).
  select * into w from wwtb.weeks where id = p_week for update;
  if w.autofilled_at is not null or wwtb.status(w, p_now) <> 'locked' then return; end if;
  update wwtb.weeks set autofilled_at = p_now where id = p_week;
  if exists (select 1 from wwtb.selections where week_id = p_week) then return; end if;

  insert into wwtb.selections (week_id, topic_id, position, selected_by, selected_at)
  select p_week, r.id, r.pos, null, p_now
  from (
    select t.id, row_number() over (order by count(*) desc, t.created_at, t.id)::integer as pos
    from wwtb.topics t join wwtb.votes v on v.topic_id = t.id
    where t.week_id = p_week and t.withdrawn_at is null and t.removed_at is null
    group by t.id, t.created_at
  ) r
  where r.pos <= 5;
  if not found then return; end if;

  select string_agg(s.position || '. ' || wwtb.q(t.title), ', ' order by s.position) into v_titles
  from wwtb.selections s join wwtb.topics t on t.id = s.topic_id where s.week_id = p_week;
  perform wwtb.log(p_now, null, 'WWTB', 'autofilled', p_week, null,
    left('Put the top thumbs-ups in the rundown: ' || v_titles, 1000));
end $$;

-- The board fills the five on the first look after the lock.
create or replace function wwtb.board(p_uid uuid, p_now timestamptz) returns jsonb
language plpgsql set search_path = '' as $$
declare v record; w wwtb.weeks; m wwtb.members;
begin
  select * into v from wwtb.viewer(p_uid);
  w := wwtb.current_week(p_now);
  perform wwtb.autofill(w.id, p_now);
  select * into m from wwtb.members where id = v.member_id;
  return jsonb_build_object(
    'now', p_now,
    'me', jsonb_build_object('member_id', m.id, 'name', coalesce(m.display_name, 'Admin'), 'hue', m.hue, 'is_admin', v.is_admin),
    'week', wwtb.week_json(w, p_now),
    'topics', wwtb.topics_json(w.id),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.display_name, 'hue', x.hue) order by x.id), '[]')
                from wwtb.members x where x.active and x.user_id is not null));
end $$;

-- So does any select / deselect / reorder (a page left open over the lock).
create or replace function wwtb.selecting_week_for_update(p_week integer, p_now timestamptz) returns wwtb.weeks
language plpgsql set search_path = '' as $$
declare w wwtb.weeks; st text;
begin
  perform wwtb.autofill(p_week, p_now);
  select * into w from wwtb.weeks where id = p_week for update;
  if w.id is null then perform wwtb.fail('That board no longer exists.'); end if;
  st := wwtb.status(w, p_now);
  if st = 'archived' then perform wwtb.fail('This week is archived and read-only.'); end if;
  if st = 'open' then perform wwtb.fail('Selecting opens when submissions close.'); end if;
  return w;
end $$;

-- Reopening submissions means the five can be filled again at the new lock (if still empty).
create or replace function wwtb.admin_reopen(p_uid uuid, p_week integer, p_until timestamptz, p_now timestamptz)
returns jsonb language plpgsql set search_path = '' as $$
declare v_label text; w wwtb.weeks;
begin
  v_label := wwtb.require_admin(p_uid);
  select * into w from wwtb.weeks where id = p_week for update;
  if w.id is null then perform wwtb.fail('Week not found.'); end if;
  if wwtb.status(w, p_now) = 'archived' then perform wwtb.fail('That week is archived.'); end if;
  if p_until is null or p_until <= p_now then perform wwtb.fail('Pick a time in the future.'); end if;
  if p_until > w.show_at then perform wwtb.fail('Submissions must close before the show.'); end if;
  update wwtb.weeks set locks_at = p_until, autofilled_at = null where id = p_week;
  perform wwtb.log(p_now, (select id from wwtb.members where user_id = p_uid), v_label, 'week_reopened', p_week, null,
    'Reopened submissions until ' || wwtb.fmt(p_until, w.board_tz));
  select * into w from wwtb.weeks where id = p_week;
  return wwtb.week_json(w, p_now);
end $$;

-- ------------------------------------------------------------------ topics and thumbs-ups
create or replace function wwtb.add_topic(p_uid uuid, p_week integer, p_title text, p_description text, p_link text, p_now timestamptz)
returns integer language plpgsql set search_path = '' as $$
declare m wwtb.members; c record; v_id integer;
begin
  m := wwtb.require_member(p_uid);
  select * into c from wwtb.clean_topic(p_title, p_description, p_link);
  perform wwtb.open_week_for_update(p_week, p_now);
  if (select count(*) from wwtb.topics where week_id = p_week and member_id = m.id and withdrawn_at is null and removed_at is null) >= 20 then
    perform wwtb.fail('You''ve already added 20 topics this week. Withdraw one to add another.');
  end if;
  insert into wwtb.topics (week_id, member_id, title, description, link, created_at)
  values (p_week, m.id, c.title, c.description, c.link, p_now) returning id into v_id;
  perform wwtb.enqueue_summary(v_id, p_now);
  perform wwtb.log(p_now, m.id, m.display_name, 'topic_added', p_week, v_id, 'Added ' || wwtb.q(c.title));
  return v_id;
end $$;

-- Thumbs-up on (p_on) or off. Returns the topic's count.
create or replace function wwtb.vote_topic(p_uid uuid, p_topic integer, p_on boolean, p_now timestamptz)
returns integer language plpgsql set search_path = '' as $$
declare m wwtb.members; t wwtb.topics; w wwtb.weeks;
begin
  m := wwtb.require_member(p_uid);
  select * into t from wwtb.topics where id = p_topic and withdrawn_at is null and removed_at is null;
  if t.id is null then perform wwtb.fail('That topic is no longer on the board.'); end if;
  select * into w from wwtb.weeks where id = t.week_id;
  if wwtb.status(w, p_now) <> 'open' then perform wwtb.fail('Thumbs-ups closed when submissions closed.'); end if;
  if coalesce(p_on, true) then
    insert into wwtb.votes (topic_id, member_id, created_at) values (p_topic, m.id, p_now) on conflict do nothing;
  else
    delete from wwtb.votes where topic_id = p_topic and member_id = m.id;
  end if;
  return (select count(*)::integer from wwtb.votes where topic_id = p_topic);
end $$;

-- ------------------------------------------------------------------ the room hears about it
create or replace function wwtb.chat_post_event() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if new.kind in ('topic_added', 'week_closed', 'week_reopened', 'week_moved', 'autofilled') and new.detail <> '' then
    insert into wwtb.messages (kind, member_id, body, topic_id, created_at)
    values ('system', new.actor_member_id,
      left(new.actor_label || ' ' || lower(left(new.detail, 1)) || substr(new.detail, 2), 4000),
      case when new.kind = 'topic_added' then new.topic_id end, new.at)
    returning id into v_id;
    perform wwtb.notify_board(v_id, new.kind);
  end if;
  return null;
end $$;

-- ------------------------------------------------------------------ API
create or replace function public.wwtb_vote(p_topic integer, p_on boolean) returns integer
language sql security definer set search_path = '' as $$ select wwtb.vote_topic(auth.uid(), p_topic, p_on, now()) $$;

revoke execute on all functions in schema wwtb from public, anon, authenticated;
revoke execute on function public.wwtb_vote(integer, boolean) from public, anon, authenticated, service_role;
grant execute on function public.wwtb_vote(integer, boolean) to authenticated;
