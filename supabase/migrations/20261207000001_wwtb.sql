-- WWTB ("What We Talkn About"): the podcast team's weekly topic board at wwtb.poddn.com.
-- Same database, same accounts and same worker as Poddn; it is to the team what /admin is to staff.
--
-- * Tables live in their own schema (wwtb), which the API does not expose and which anon /
--   authenticated cannot use at all. Row-level security is on for every table, with no policies.
-- * Clients reach it only through the public.wwtb_* functions below. Each is SECURITY DEFINER and
--   checks, on every call, that the caller is an active roster member linked to their Poddn
--   account (or a Poddn admin). Removing or deactivating someone takes effect on their next call.
-- * The submitter / selector / actor is always auth.uid(); no function takes a member id from the
--   client for attribution.
-- * Time: every week's lock, show and rollover are computed from Central wall-clock time for that
--   week (Postgres time zone rules, so daylight-saving weekends are right) and stored in UTC.
--   Status is decided from those stored times on every call; nothing needs to run on a schedule.
-- * The logic lives in wwtb.* functions that take the caller and the time as arguments (so the
--   tests can use a fake clock); the public wrappers pass auth.uid() and now().
-- * AI summaries are 'wwtb_summary' jobs in public.jobs, run by the worker on Railway.

create schema if not exists wwtb;
revoke all on schema wwtb from public;
revoke all on schema wwtb from anon, authenticated;

-- ------------------------------------------------------------------ tables
create table wwtb.members (
  id integer generated always as identity primary key,
  user_id uuid unique references auth.users (id) on delete set null,
  display_name text not null check (char_length(display_name) between 1 and 60),
  note text check (note is null or char_length(note) <= 120),
  hue integer check (hue is null or hue between 0 and 359),
  active boolean not null default true,
  linked_at timestamptz,
  created_at timestamptz not null default now()
);

create table wwtb.weeks (
  id integer generated always as identity primary key,
  show_date date not null unique,
  board_tz text not null default 'America/Chicago',
  opens_at timestamptz not null,
  locks_at timestamptz not null,
  show_at timestamptz not null,
  rollover_at timestamptz not null,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  check (locks_at <= show_at and show_at < rollover_at)
);

create table wwtb.topics (
  id integer generated always as identity primary key,
  week_id integer not null references wwtb.weeks (id),
  member_id integer not null references wwtb.members (id),
  title text not null check (char_length(title) between 1 and 120),
  description text not null check (char_length(description) between 1 and 500),
  link text check (link is null or (char_length(link) <= 2000 and link ~* '^https?://[^[:space:]]+$')),
  summary text check (summary is null or char_length(summary) <= 800),
  summary_status text not null default 'pending' check (summary_status in ('pending', 'ready', 'failed')),
  summary_note text check (summary_note is null or summary_note in ('description_only', 'limit')),
  summary_runs integer not null default 0,
  summary_version integer not null default 0,
  summary_requested_at timestamptz,
  created_at timestamptz not null,
  edited_at timestamptz,
  withdrawn_at timestamptz,
  removed_at timestamptz,
  removed_reason text check (removed_reason is null or char_length(removed_reason) <= 200)
);
create index wwtb_topics_week_idx on wwtb.topics (week_id);
create index wwtb_topics_member_idx on wwtb.topics (member_id, week_id);

-- At most five picks a week: positions 1-5, one topic per position. Deferred so a reorder can swap.
create table wwtb.selections (
  week_id integer not null references wwtb.weeks (id),
  topic_id integer not null references wwtb.topics (id),
  position integer not null check (position between 1 and 5),
  selected_by integer references wwtb.members (id),
  selected_at timestamptz not null,
  primary key (week_id, topic_id),
  constraint wwtb_selections_position_key unique (week_id, position) deferrable initially deferred
);
create index wwtb_selections_topic_idx on wwtb.selections (topic_id);
create index wwtb_selections_selected_by_idx on wwtb.selections (selected_by);

-- Audit log: topics, picks, roster and week changes. actor_label keeps the name as it was.
create table wwtb.events (
  id bigint generated always as identity primary key,
  at timestamptz not null,
  actor_member_id integer references wwtb.members (id),
  actor_label text not null,
  kind text not null,
  week_id integer references wwtb.weeks (id),
  topic_id integer references wwtb.topics (id),
  detail text not null default ''
);
create index wwtb_events_at_idx on wwtb.events (at desc, id desc);
create index wwtb_events_actor_idx on wwtb.events (actor_member_id);
create index wwtb_events_week_idx on wwtb.events (week_id);
create index wwtb_events_topic_idx on wwtb.events (topic_id);

alter table wwtb.members enable row level security;
alter table wwtb.weeks enable row level security;
alter table wwtb.topics enable row level security;
alter table wwtb.selections enable row level security;
alter table wwtb.events enable row level security;
revoke all on all tables in schema wwtb from public, anon, authenticated;

-- The roster by name. Accounts are linked in WWTB's Admin screen; no emails are stored here.
insert into wwtb.members (display_name, hue, note) values
  ('Jonathan', 330, null),
  ('Jason', 198, null),
  ('Jayce', 262, null),
  ('Darris', 158, null),
  ('Jay J', 24, 'is this Jay Henry?');

-- ------------------------------------------------------------------ helpers
create or replace function wwtb.fail(p_message text) returns void
language plpgsql as $$
begin
  raise exception using message = p_message, errcode = 'P0001';
end $$;

-- Lock, show and rollover for a show date, from Central wall-clock time on those dates:
-- opens Tuesday 12:00 AM (six days before), locks at 12:00:00 AM two days before (so Friday
-- 11:59:59 PM is the last accepted second), show at p_time, next board 12:00 AM the day after.
create or replace function wwtb.schedule(p_show date, p_time time default '17:30', p_tz text default 'America/Chicago')
returns table (opens_at timestamptz, locks_at timestamptz, show_at timestamptz, rollover_at timestamptz)
language sql stable set search_path = '' as $$
  select (p_show - 6)::timestamp at time zone p_tz,
         (p_show - 2)::timestamp at time zone p_tz,
         (p_show + p_time) at time zone p_tz,
         (p_show + 1)::timestamp at time zone p_tz
$$;

-- The Monday whose board is current at p_now (today if it is Monday).
create or replace function wwtb.next_show_date(p_now timestamptz, p_tz text default 'America/Chicago') returns date
language sql stable set search_path = '' as $$
  select d + ((8 - extract(isodow from d)::int) % 7)
  from (select (p_now at time zone p_tz)::date as d) x
$$;

create or replace function wwtb.status(p_week wwtb.weeks, p_now timestamptz) returns text
language sql stable set search_path = '' as $$
  select case
    when p_week.closed_at is not null or p_now >= p_week.show_at then 'archived'
    when p_now >= p_week.locks_at then 'locked'
    else 'open'
  end
$$;

-- The board shown at p_now: the earliest week not closed and not rolled over. If there is none the
-- next one is created on the spot (after the latest existing week, so a closed or moved week is
-- never reused).
create or replace function wwtb.current_week(p_now timestamptz) returns wwtb.weeks
language plpgsql set search_path = '' as $$
declare
  w wwtb.weeks;
  v_show date;
  v_latest date;
  s record;
begin
  for i in 1..3 loop
    select * into w from wwtb.weeks where closed_at is null and rollover_at > p_now order by show_at limit 1;
    if found then return w; end if;
    v_show := wwtb.next_show_date(p_now);
    select max(show_date) into v_latest from wwtb.weeks;
    if v_latest is not null and v_latest >= v_show then
      v_show := v_latest + coalesce(nullif((8 - extract(isodow from v_latest)::int) % 7, 0), 7);
    end if;
    select * into s from wwtb.schedule(v_show);
    insert into wwtb.weeks (show_date, opens_at, locks_at, show_at, rollover_at, created_at)
    values (v_show, least(s.opens_at, p_now), s.locks_at, s.show_at, s.rollover_at, p_now)
    on conflict (show_date) do nothing;
  end loop;
  raise exception 'Could not determine the current week';
end $$;

-- Who is calling: an active linked member, a Poddn admin, or neither (refused).
create or replace function wwtb.viewer(p_uid uuid, out member_id integer, out member_name text, out is_admin boolean)
language plpgsql stable set search_path = '' as $$
begin
  if p_uid is null then perform wwtb.fail('Sign in first.'); end if;
  select m.id, m.display_name into member_id, member_name from wwtb.members m where m.user_id = p_uid and m.active;
  is_admin := public.is_admin(p_uid);
  if member_id is null and not is_admin then
    raise exception using message = 'This account is not on the WWTB team.', errcode = '42501';
  end if;
end $$;

create or replace function wwtb.require_member(p_uid uuid) returns wwtb.members
language plpgsql stable set search_path = '' as $$
declare m wwtb.members;
begin
  perform wwtb.viewer(p_uid);
  select * into m from wwtb.members where user_id = p_uid and active;
  if m.id is null then perform wwtb.fail('Link your account to the roster in Admin to do that.'); end if;
  return m;
end $$;

create or replace function wwtb.require_admin(p_uid uuid) returns text
language plpgsql stable set search_path = '' as $$
declare v record;
begin
  select * into v from wwtb.viewer(p_uid);
  if not v.is_admin then raise exception using message = 'Only the admin can do that.', errcode = '42501'; end if;
  return coalesce(v.member_name, 'Admin');
end $$;

create or replace function wwtb.log(p_at timestamptz, p_member integer, p_label text, p_kind text, p_week integer, p_topic integer, p_detail text)
returns void language sql set search_path = '' as $$
  insert into wwtb.events (at, actor_member_id, actor_label, kind, week_id, topic_id, detail)
  values (p_at, p_member, p_label, p_kind, p_week, p_topic, p_detail)
$$;

create or replace function wwtb.q(p_title text) returns text
language sql immutable set search_path = '' as $$
  select '“' || case when char_length(p_title) > 80 then left(p_title, 79) || '…' else p_title end || '”'
$$;

-- Validated topic fields: trimmed, lengths checked, link http(s) only.
create or replace function wwtb.clean_topic(p_title text, p_description text, p_link text,
  out title text, out description text, out link text)
language plpgsql immutable set search_path = '' as $$
begin
  title := btrim(regexp_replace(coalesce(p_title, ''), '[[:cntrl:]]+', ' ', 'g'));
  description := btrim(regexp_replace(coalesce(p_description, ''), '[\x01-\x09\x0b-\x1f\x7f]+', ' ', 'g'));
  link := nullif(btrim(coalesce(p_link, '')), '');
  if title = '' then perform wwtb.fail('Add a title.'); end if;
  if char_length(title) > 120 then perform wwtb.fail('Titles can be up to 120 characters.'); end if;
  if description = '' then perform wwtb.fail('Add a short description.'); end if;
  if char_length(description) > 500 then perform wwtb.fail('Descriptions can be up to 500 characters.'); end if;
  if link is not null then
    if char_length(link) > 2000 then perform wwtb.fail('Links can be up to 2,000 characters.'); end if;
    if link !~* '^https?://[^[:space:]/?#@]+([/?#][^[:space:]]*)?$' then
      perform wwtb.fail('Links must start with http:// or https://.');
    end if;
  end if;
end $$;

-- Queue a summary run for the topic's current version (at most 10 runs per topic).
create or replace function wwtb.enqueue_summary(p_topic integer, p_now timestamptz) returns boolean
language plpgsql set search_path = '' as $$
declare t wwtb.topics;
begin
  select * into t from wwtb.topics where id = p_topic for update;
  if t.summary_runs >= 10 then
    update wwtb.topics set summary_status = 'failed', summary_note = 'limit' where id = p_topic;
    return false;
  end if;
  update wwtb.topics set summary_runs = summary_runs + 1, summary_status = 'pending', summary_note = null,
    summary_requested_at = p_now where id = p_topic;
  insert into public.jobs (type, payload, max_attempts)
  values ('wwtb_summary', jsonb_build_object('topic_id', p_topic, 'version', t.summary_version), 4);
  return true;
end $$;

create or replace function wwtb.topic_json(t wwtb.topics, p_position integer, m wwtb.members) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', t.id, 'week_id', t.week_id, 'member_id', t.member_id, 'member_name', m.display_name, 'member_hue', m.hue,
    'title', t.title, 'description', t.description, 'link', t.link,
    'summary', t.summary, 'summary_status', t.summary_status, 'summary_note', t.summary_note,
    'summary_runs', t.summary_runs, 'summary_requested_at', t.summary_requested_at,
    'created_at', t.created_at, 'edited_at', t.edited_at, 'position', p_position)
$$;

create or replace function wwtb.week_json(w wwtb.weeks, p_now timestamptz) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', w.id, 'show_date', w.show_date, 'tz', w.board_tz, 'opens_at', w.opens_at,
    'locks_at', w.locks_at, 'show_at', w.show_at, 'rollover_at', w.rollover_at, 'closed_at', w.closed_at,
    'status', wwtb.status(w, p_now))
$$;

create or replace function wwtb.topics_json(p_week integer) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(wwtb.topic_json(t, s.position, m) order by t.created_at desc, t.id desc), '[]'::jsonb)
  from wwtb.topics t
  join wwtb.members m on m.id = t.member_id
  left join wwtb.selections s on s.topic_id = t.id and s.week_id = t.week_id
  where t.week_id = p_week and t.withdrawn_at is null and t.removed_at is null
$$;

-- ------------------------------------------------------------------ reads
create or replace function wwtb.me(p_uid uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare m wwtb.members; v_admin boolean;
begin
  if p_uid is null then return null; end if;
  select * into m from wwtb.members where user_id = p_uid and active;
  v_admin := public.is_admin(p_uid);
  if m.id is null and not v_admin then return jsonb_build_object('allowed', false); end if;
  return jsonb_build_object('allowed', true, 'is_admin', v_admin, 'member_id', m.id,
    'name', coalesce(m.display_name, 'Admin'), 'hue', m.hue);
end $$;

create or replace function wwtb.board(p_uid uuid, p_now timestamptz) returns jsonb
language plpgsql set search_path = '' as $$
declare v record; w wwtb.weeks; m wwtb.members;
begin
  select * into v from wwtb.viewer(p_uid);
  w := wwtb.current_week(p_now);
  select * into m from wwtb.members where id = v.member_id;
  return jsonb_build_object(
    'now', p_now,
    'me', jsonb_build_object('member_id', m.id, 'name', coalesce(m.display_name, 'Admin'), 'hue', m.hue, 'is_admin', v.is_admin),
    'week', wwtb.week_json(w, p_now),
    'topics', wwtb.topics_json(w.id),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.display_name, 'hue', x.hue) order by x.id), '[]')
                from wwtb.members x where x.active and x.user_id is not null));
end $$;

create or replace function wwtb.past_weeks(p_uid uuid, p_now timestamptz) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  perform wwtb.viewer(p_uid);
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'show_date', w.show_date, 'show_at', w.show_at, 'closed_at', w.closed_at,
      'topic_count', (select count(*) from wwtb.topics t where t.week_id = w.id and t.withdrawn_at is null and t.removed_at is null),
      'pick_count', (select count(*) from wwtb.selections s where s.week_id = w.id))
    order by w.show_date desc), '[]'::jsonb)
    from wwtb.weeks w where w.closed_at is not null or w.show_at <= p_now);
end $$;

create or replace function wwtb.past_week(p_uid uuid, p_show date, p_now timestamptz) returns jsonb
language plpgsql stable set search_path = '' as $$
declare w wwtb.weeks;
begin
  perform wwtb.viewer(p_uid);
  select * into w from wwtb.weeks where show_date = p_show;
  if w.id is null or wwtb.status(w, p_now) <> 'archived' then return null; end if;
  return jsonb_build_object('now', p_now, 'week', wwtb.week_json(w, p_now), 'topics', wwtb.topics_json(w.id));
end $$;

-- ------------------------------------------------------------------ topics
create or replace function wwtb.open_week_for_update(p_week integer, p_now timestamptz) returns wwtb.weeks
language plpgsql set search_path = '' as $$
declare w wwtb.weeks; st text;
begin
  select * into w from wwtb.weeks where id = p_week for update;
  if w.id is null then perform wwtb.fail('That board no longer exists.'); end if;
  st := wwtb.status(w, p_now);
  if st = 'archived' then perform wwtb.fail('This week is archived and read-only.'); end if;
  if st = 'locked' then perform wwtb.fail('Submissions are closed for this week. Your text is still here if you want to keep it.'); end if;
  return w;
end $$;

-- p_week is the week the form was opened for: a stale page can't slip into a later week, and the
-- server clock decides the cutoff whatever the page still shows.
create or replace function wwtb.add_topic(p_uid uuid, p_week integer, p_title text, p_description text, p_link text, p_now timestamptz)
returns integer language plpgsql set search_path = '' as $$
declare m wwtb.members; c record; v_id integer;
begin
  m := wwtb.require_member(p_uid);
  select * into c from wwtb.clean_topic(p_title, p_description, p_link);
  perform wwtb.open_week_for_update(p_week, p_now);
  if (select count(*) from wwtb.topics where week_id = p_week and member_id = m.id and withdrawn_at is null and removed_at is null) >= 5 then
    perform wwtb.fail('You''ve already added 5 topics this week. Withdraw one to add another.');
  end if;
  insert into wwtb.topics (week_id, member_id, title, description, link, created_at)
  values (p_week, m.id, c.title, c.description, c.link, p_now) returning id into v_id;
  perform wwtb.enqueue_summary(v_id, p_now);
  perform wwtb.log(p_now, m.id, m.display_name, 'topic_added', p_week, v_id, 'Added ' || wwtb.q(c.title));
  return v_id;
end $$;

create or replace function wwtb.own_topic_for_update(p_uid uuid, p_topic integer, out m wwtb.members, out t wwtb.topics)
language plpgsql set search_path = '' as $$
begin
  m := wwtb.require_member(p_uid);
  select * into t from wwtb.topics where id = p_topic and withdrawn_at is null and removed_at is null for update;
  if t.id is null or t.member_id <> m.id then perform wwtb.fail('You can only change your own topics.'); end if;
end $$;

create or replace function wwtb.edit_topic(p_uid uuid, p_topic integer, p_title text, p_description text, p_link text, p_now timestamptz)
returns integer language plpgsql set search_path = '' as $$
declare o record; c record;
begin
  select * into o from wwtb.own_topic_for_update(p_uid, p_topic);
  select * into c from wwtb.clean_topic(p_title, p_description, p_link);
  perform wwtb.open_week_for_update((o.t).week_id, p_now);
  update wwtb.topics set title = c.title, description = c.description, link = c.link, edited_at = p_now,
    summary = null, summary_version = summary_version + 1
  where id = p_topic;
  perform wwtb.enqueue_summary(p_topic, p_now);
  perform wwtb.log(p_now, (o.m).id, (o.m).display_name, 'topic_edited', (o.t).week_id, p_topic, 'Edited ' || wwtb.q(c.title));
  return p_topic;
end $$;

create or replace function wwtb.renumber_after_removal(p_week integer, p_topic integer) returns integer
language plpgsql set search_path = '' as $$
declare v_pos integer;
begin
  delete from wwtb.selections where week_id = p_week and topic_id = p_topic returning position into v_pos;
  if v_pos is not null then
    update wwtb.selections set position = position - 1 where week_id = p_week and position > v_pos;
  end if;
  return v_pos;
end $$;

create or replace function wwtb.withdraw_topic(p_uid uuid, p_topic integer, p_now timestamptz)
returns void language plpgsql set search_path = '' as $$
declare o record;
begin
  select * into o from wwtb.own_topic_for_update(p_uid, p_topic);
  perform wwtb.open_week_for_update((o.t).week_id, p_now);
  update wwtb.topics set withdrawn_at = p_now where id = p_topic;
  perform wwtb.renumber_after_removal((o.t).week_id, p_topic);
  perform wwtb.log(p_now, (o.m).id, (o.m).display_name, 'topic_withdrawn', (o.t).week_id, p_topic, 'Withdrew ' || wwtb.q((o.t).title));
end $$;

-- Retry a summary that failed (or never finished). Any member can press Retry.
create or replace function wwtb.retry_summary(p_uid uuid, p_topic integer, p_now timestamptz)
returns boolean language plpgsql set search_path = '' as $$
declare t wwtb.topics; w wwtb.weeks;
begin
  perform wwtb.require_member(p_uid);
  select * into t from wwtb.topics where id = p_topic and withdrawn_at is null and removed_at is null for update;
  if t.id is null then perform wwtb.fail('That topic is no longer on the board.'); end if;
  select * into w from wwtb.weeks where id = t.week_id;
  if wwtb.status(w, p_now) = 'archived' then perform wwtb.fail('This week is archived and read-only.'); end if;
  if not (t.summary_status = 'failed' or (t.summary_status = 'pending' and t.summary_requested_at < p_now - interval '15 minutes')) then
    return false;
  end if;
  if t.summary_runs >= 10 then perform wwtb.fail('This summary cannot be retried again.'); end if;
  update wwtb.topics set summary_version = summary_version + 1 where id = p_topic;
  return wwtb.enqueue_summary(p_topic, p_now);
end $$;

-- ------------------------------------------------------------------ selecting
-- Locks the week row, so every select / deselect / reorder for a week runs one after another:
-- two people clicking at once are decided in order and the sixth is refused.
create or replace function wwtb.selecting_week_for_update(p_week integer, p_now timestamptz) returns wwtb.weeks
language plpgsql set search_path = '' as $$
declare w wwtb.weeks; st text;
begin
  select * into w from wwtb.weeks where id = p_week for update;
  if w.id is null then perform wwtb.fail('That board no longer exists.'); end if;
  st := wwtb.status(w, p_now);
  if st = 'archived' then perform wwtb.fail('This week is archived and read-only.'); end if;
  if st = 'open' then perform wwtb.fail('Selecting opens when submissions close.'); end if;
  return w;
end $$;

create or replace function wwtb.select_topic(p_uid uuid, p_week integer, p_topic integer, p_now timestamptz)
returns integer language plpgsql set search_path = '' as $$
declare m wwtb.members; t wwtb.topics; v_pos integer; n integer;
begin
  m := wwtb.require_member(p_uid);
  perform wwtb.selecting_week_for_update(p_week, p_now);
  select * into t from wwtb.topics where id = p_topic and week_id = p_week and withdrawn_at is null and removed_at is null;
  if t.id is null then perform wwtb.fail('That topic is no longer on the board.'); end if;
  select position into v_pos from wwtb.selections where week_id = p_week and topic_id = p_topic;
  if v_pos is not null then return v_pos; end if;
  select count(*) into n from wwtb.selections where week_id = p_week;
  if n >= 5 then perform wwtb.fail('Five already selected. Deselect one first.'); end if;
  insert into wwtb.selections (week_id, topic_id, position, selected_by, selected_at) values (p_week, p_topic, n + 1, m.id, p_now);
  perform wwtb.log(p_now, m.id, m.display_name, 'selected', p_week, p_topic, 'Selected ' || wwtb.q(t.title) || ' as ' || (n + 1));
  return n + 1;
end $$;

create or replace function wwtb.deselect_topic(p_uid uuid, p_week integer, p_topic integer, p_now timestamptz)
returns void language plpgsql set search_path = '' as $$
declare m wwtb.members; v_pos integer;
begin
  m := wwtb.require_member(p_uid);
  perform wwtb.selecting_week_for_update(p_week, p_now);
  v_pos := wwtb.renumber_after_removal(p_week, p_topic);
  if v_pos is not null then
    perform wwtb.log(p_now, m.id, m.display_name, 'deselected', p_week, p_topic,
      'Deselected ' || wwtb.q((select title from wwtb.topics where id = p_topic)) || ' (was ' || v_pos || ')');
  end if;
end $$;

create or replace function wwtb.move_selection(p_uid uuid, p_week integer, p_topic integer, p_direction text, p_now timestamptz)
returns integer language plpgsql set search_path = '' as $$
declare m wwtb.members; v_pos integer; v_target integer; v_other integer;
begin
  m := wwtb.require_member(p_uid);
  perform wwtb.selecting_week_for_update(p_week, p_now);
  select position into v_pos from wwtb.selections where week_id = p_week and topic_id = p_topic;
  if v_pos is null then perform wwtb.fail('That topic is not selected.'); end if;
  v_target := v_pos + case when p_direction = 'up' then -1 else 1 end;
  select topic_id into v_other from wwtb.selections where week_id = p_week and position = v_target;
  if v_other is null then return v_pos; end if;
  update wwtb.selections set position = v_target where week_id = p_week and topic_id = p_topic;
  update wwtb.selections set position = v_pos where week_id = p_week and topic_id = v_other;
  perform wwtb.log(p_now, m.id, m.display_name, 'reordered', p_week, p_topic,
    'Moved ' || wwtb.q((select title from wwtb.topics where id = p_topic)) || ' from ' || v_pos || ' to ' || v_target);
  return v_target;
end $$;

-- ------------------------------------------------------------------ admin
-- An account given as an email or a Poddn username (with or without @). Null if blank.
create or replace function wwtb.resolve_account(p_account text) returns uuid
language plpgsql stable set search_path = '' as $$
declare v text := btrim(coalesce(p_account, '')); v_id uuid;
begin
  if v = '' then return null; end if;
  if position('@' in v) > 1 then
    select id into v_id from auth.users where lower(email) = lower(v);
  else
    select id into v_id from public.profiles where handle = ltrim(v, '@')::extensions.citext;
  end if;
  if v_id is null then perform wwtb.fail('No Poddn account matches ' || v || '. They need to sign up at poddn.com first.'); end if;
  return v_id;
end $$;

create or replace function wwtb.admin_roster(p_uid uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  perform wwtb.require_admin(p_uid);
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', m.id, 'name', m.display_name, 'note', m.note, 'hue', m.hue, 'active', m.active, 'linked_at', m.linked_at,
      'linked', m.user_id is not null, 'email', u.email, 'handle', p.handle::text,
      'is_admin', coalesce(public.is_admin(m.user_id), false), 'is_me', m.user_id = p_uid)
    order by (m.user_id = p_uid) desc nulls last, m.active desc, m.id), '[]'::jsonb)
    from wwtb.members m left join auth.users u on u.id = m.user_id left join public.profiles p on p.id = m.user_id);
end $$;

create or replace function wwtb.admin_add_member(p_uid uuid, p_name text, p_account text, p_now timestamptz)
returns integer language plpgsql set search_path = '' as $$
declare v_label text; v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')); v_user uuid; v_id integer;
begin
  v_label := wwtb.require_admin(p_uid);
  if v_name = '' or char_length(v_name) > 60 then perform wwtb.fail('Add a name (up to 60 characters).'); end if;
  v_user := wwtb.resolve_account(p_account);
  if v_user is not null and exists (select 1 from wwtb.members where user_id = v_user) then
    perform wwtb.fail('That account is already on the roster.');
  end if;
  insert into wwtb.members (display_name, user_id, linked_at, hue, created_at)
  values (v_name, v_user, case when v_user is not null then p_now end,
          (array[330, 198, 262, 158, 24, 290, 120, 210])[1 + ((select count(*) from wwtb.members) % 8)::int], p_now)
  returning id into v_id;
  perform wwtb.log(p_now, (select id from wwtb.members where user_id = p_uid), v_label, 'member_added', null, null, 'Added ' || v_name || ' to the roster');
  return v_id;
end $$;

-- Rename, change the note, and link / relink / unlink the Poddn account (p_account '' unlinks).
create or replace function wwtb.admin_update_member(p_uid uuid, p_id integer, p_name text, p_note text, p_account text, p_now timestamptz)
returns void language plpgsql set search_path = '' as $$
declare v_label text; cur wwtb.members; v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_note text := nullif(btrim(coalesce(p_note, '')), ''); v_user uuid; changes text[] := '{}';
begin
  v_label := wwtb.require_admin(p_uid);
  select * into cur from wwtb.members where id = p_id for update;
  if cur.id is null then perform wwtb.fail('Member not found.'); end if;
  if v_name = '' or char_length(v_name) > 60 then perform wwtb.fail('Add a name (up to 60 characters).'); end if;
  if char_length(v_note) > 120 then perform wwtb.fail('Notes can be up to 120 characters.'); end if;
  v_user := wwtb.resolve_account(p_account);
  if v_user is not null and exists (select 1 from wwtb.members where user_id = v_user and id <> p_id) then
    perform wwtb.fail('That account is already on the roster.');
  end if;
  update wwtb.members set display_name = v_name, note = v_note, user_id = v_user,
    linked_at = case when v_user is distinct from cur.user_id then case when v_user is null then null else p_now end else linked_at end
  where id = p_id;
  if cur.display_name <> v_name then changes := changes || ('renamed ' || cur.display_name || ' to ' || v_name); end if;
  if v_user is distinct from cur.user_id then
    changes := changes || (case when v_user is null then 'unlinked ' || v_name || '’s account'
                                when cur.user_id is null then 'linked ' || v_name || '’s account'
                                else 'changed ' || v_name || '’s account' end);
  end if;
  if coalesce(cur.note, '') <> coalesce(v_note, '') then changes := changes || ('updated ' || v_name || '’s note'); end if;
  if array_length(changes, 1) > 0 then
    perform wwtb.log(p_now, (select id from wwtb.members where user_id = p_uid), v_label, 'member_edited', null, null,
      upper(left(array_to_string(changes, ', '), 1)) || substr(array_to_string(changes, ', '), 2));
  end if;
end $$;

create or replace function wwtb.admin_set_active(p_uid uuid, p_id integer, p_active boolean, p_now timestamptz)
returns void language plpgsql set search_path = '' as $$
declare v_label text; m wwtb.members;
begin
  v_label := wwtb.require_admin(p_uid);
  select * into m from wwtb.members where id = p_id for update;
  if m.id is null then perform wwtb.fail('Member not found.'); end if;
  if m.user_id = p_uid and not p_active then perform wwtb.fail('You cannot deactivate yourself.'); end if;
  update wwtb.members set active = p_active where id = p_id;
  perform wwtb.log(p_now, (select id from wwtb.members where user_id = p_uid), v_label,
    case when p_active then 'member_reactivated' else 'member_deactivated' end, null, null,
    case when p_active then 'Reactivated ' else 'Deactivated ' end || m.display_name);
end $$;

create or replace function wwtb.fmt(p_at timestamptz, p_tz text default 'America/Chicago') returns text
language sql stable set search_path = '' as $$
  select to_char(p_at at time zone p_tz, 'Dy Mon FMDD · FMHH12:MI AM') || ' CT'
$$;

create or replace function wwtb.admin_move_show(p_uid uuid, p_week integer, p_show date, p_time time, p_now timestamptz)
returns jsonb language plpgsql set search_path = '' as $$
declare v_label text; w wwtb.weeks; s record;
begin
  v_label := wwtb.require_admin(p_uid);
  select * into w from wwtb.weeks where id = p_week for update;
  if w.id is null then perform wwtb.fail('Week not found.'); end if;
  if wwtb.status(w, p_now) = 'archived' then perform wwtb.fail('That week is archived.'); end if;
  if p_show is null or p_time is null then perform wwtb.fail('Pick a date and a time.'); end if;
  select * into s from wwtb.schedule(p_show, p_time, w.board_tz);
  if s.show_at <= p_now then perform wwtb.fail('The new show time is already past.'); end if;
  if exists (select 1 from wwtb.weeks where show_date = p_show and id <> p_week) then
    perform wwtb.fail('Another week already uses that show date.');
  end if;
  update wwtb.weeks set show_date = p_show, locks_at = s.locks_at, show_at = s.show_at, rollover_at = s.rollover_at where id = p_week;
  perform wwtb.log(p_now, (select id from wwtb.members where user_id = p_uid), v_label, 'week_moved', p_week, null,
    'Moved the show from ' || wwtb.fmt(w.show_at, w.board_tz) || ' to ' || wwtb.fmt(s.show_at, w.board_tz));
  select * into w from wwtb.weeks where id = p_week;
  return wwtb.week_json(w, p_now);
end $$;

-- Reopen (or extend) submissions until a chosen time before the show.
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
  update wwtb.weeks set locks_at = p_until where id = p_week;
  perform wwtb.log(p_now, (select id from wwtb.members where user_id = p_uid), v_label, 'week_reopened', p_week, null,
    'Reopened submissions until ' || wwtb.fmt(p_until, w.board_tz));
  select * into w from wwtb.weeks where id = p_week;
  return wwtb.week_json(w, p_now);
end $$;

-- Close the week now (holiday, no show): it archives with its picks and the next board opens.
create or replace function wwtb.admin_close_week(p_uid uuid, p_week integer, p_now timestamptz)
returns void language plpgsql set search_path = '' as $$
declare v_label text; w wwtb.weeks;
begin
  v_label := wwtb.require_admin(p_uid);
  select * into w from wwtb.weeks where id = p_week for update;
  if w.id is null then perform wwtb.fail('Week not found.'); end if;
  if w.closed_at is not null then perform wwtb.fail('That week is already closed.'); end if;
  update wwtb.weeks set closed_at = p_now where id = p_week;
  perform wwtb.log(p_now, (select id from wwtb.members where user_id = p_uid), v_label, 'week_closed', p_week, null,
    'Closed the week of ' || wwtb.fmt(w.show_at, w.board_tz));
end $$;

create or replace function wwtb.admin_remove_topic(p_uid uuid, p_topic integer, p_reason text, p_now timestamptz)
returns void language plpgsql set search_path = '' as $$
declare v_label text; t wwtb.topics; w wwtb.weeks; v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 200), '');
begin
  v_label := wwtb.require_admin(p_uid);
  select * into t from wwtb.topics where id = p_topic and withdrawn_at is null and removed_at is null for update;
  if t.id is null then perform wwtb.fail('That topic is already gone.'); end if;
  select * into w from wwtb.weeks where id = t.week_id for update;
  if wwtb.status(w, p_now) = 'archived' then perform wwtb.fail('This week is archived and read-only.'); end if;
  update wwtb.topics set removed_at = p_now, removed_reason = v_reason where id = p_topic;
  perform wwtb.renumber_after_removal(t.week_id, p_topic);
  perform wwtb.log(p_now, (select id from wwtb.members where user_id = p_uid), v_label, 'topic_removed', t.week_id, p_topic,
    'Removed ' || wwtb.q(t.title) || coalesce(' (' || v_reason || ')', ''));
end $$;

create or replace function wwtb.admin_events(p_uid uuid, p_limit integer, p_offset integer) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  perform wwtb.require_admin(p_uid);
  return jsonb_build_object(
    'total', (select count(*) from wwtb.events),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'at', e.at, 'who', e.actor_label, 'kind', e.kind, 'detail', e.detail)
                     order by e.at desc, e.id desc), '[]'::jsonb)
             from (select * from wwtb.events order by at desc, id desc
                   limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)) e));
end $$;

-- ------------------------------------------------------------------ worker (service role)
-- The fields to summarize, if this job is still for the topic's current version. Only the title,
-- description and link: never names or emails.
create or replace function public.wwtb_summary_input(p_topic integer, p_version integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('title', t.title, 'description', t.description, 'link', t.link)
  from wwtb.topics t
  where t.id = p_topic and t.summary_version = p_version and t.summary_status = 'pending'
    and t.withdrawn_at is null and t.removed_at is null
$$;

create or replace function public.wwtb_summary_done(p_topic integer, p_version integer, p_summary text, p_description_only boolean)
returns boolean language sql security definer set search_path = '' as $$
  with u as (
    update wwtb.topics set summary = left(btrim(p_summary), 800), summary_status = 'ready',
      summary_note = case when p_description_only then 'description_only' end
    where id = p_topic and summary_version = p_version and summary_status = 'pending' and btrim(coalesce(p_summary, '')) <> ''
    returning 1)
  select exists (select 1 from u)
$$;

create or replace function public.wwtb_summary_failed(p_topic integer, p_version integer) returns void
language sql security definer set search_path = '' as $$
  update wwtb.topics set summary_status = 'failed'
  where id = p_topic and summary_version = p_version and summary_status = 'pending'
$$;

-- ------------------------------------------------------------------ API wrappers (signed-in callers)
create or replace function public.wwtb_me() returns jsonb
language sql stable security definer set search_path = '' as $$ select wwtb.me(auth.uid()) $$;
create or replace function public.wwtb_board() returns jsonb
language sql security definer set search_path = '' as $$ select wwtb.board(auth.uid(), now()) $$;
create or replace function public.wwtb_past_weeks() returns jsonb
language sql stable security definer set search_path = '' as $$ select wwtb.past_weeks(auth.uid(), now()) $$;
create or replace function public.wwtb_past_week(p_show date) returns jsonb
language sql stable security definer set search_path = '' as $$ select wwtb.past_week(auth.uid(), p_show, now()) $$;
create or replace function public.wwtb_add_topic(p_week integer, p_title text, p_description text, p_link text) returns integer
language sql security definer set search_path = '' as $$ select wwtb.add_topic(auth.uid(), p_week, p_title, p_description, p_link, now()) $$;
create or replace function public.wwtb_edit_topic(p_topic integer, p_title text, p_description text, p_link text) returns integer
language sql security definer set search_path = '' as $$ select wwtb.edit_topic(auth.uid(), p_topic, p_title, p_description, p_link, now()) $$;
create or replace function public.wwtb_withdraw_topic(p_topic integer) returns void
language sql security definer set search_path = '' as $$ select wwtb.withdraw_topic(auth.uid(), p_topic, now()) $$;
create or replace function public.wwtb_retry_summary(p_topic integer) returns boolean
language sql security definer set search_path = '' as $$ select wwtb.retry_summary(auth.uid(), p_topic, now()) $$;
create or replace function public.wwtb_select(p_week integer, p_topic integer) returns integer
language sql security definer set search_path = '' as $$ select wwtb.select_topic(auth.uid(), p_week, p_topic, now()) $$;
create or replace function public.wwtb_deselect(p_week integer, p_topic integer) returns void
language sql security definer set search_path = '' as $$ select wwtb.deselect_topic(auth.uid(), p_week, p_topic, now()) $$;
create or replace function public.wwtb_move(p_week integer, p_topic integer, p_direction text) returns integer
language sql security definer set search_path = '' as $$ select wwtb.move_selection(auth.uid(), p_week, p_topic, p_direction, now()) $$;
create or replace function public.wwtb_admin_roster() returns jsonb
language sql stable security definer set search_path = '' as $$ select wwtb.admin_roster(auth.uid()) $$;
create or replace function public.wwtb_admin_add_member(p_name text, p_account text) returns integer
language sql security definer set search_path = '' as $$ select wwtb.admin_add_member(auth.uid(), p_name, p_account, now()) $$;
create or replace function public.wwtb_admin_update_member(p_id integer, p_name text, p_note text, p_account text) returns void
language sql security definer set search_path = '' as $$ select wwtb.admin_update_member(auth.uid(), p_id, p_name, p_note, p_account, now()) $$;
create or replace function public.wwtb_admin_set_active(p_id integer, p_active boolean) returns void
language sql security definer set search_path = '' as $$ select wwtb.admin_set_active(auth.uid(), p_id, p_active, now()) $$;
create or replace function public.wwtb_admin_move_show(p_week integer, p_show date, p_time time) returns jsonb
language sql security definer set search_path = '' as $$ select wwtb.admin_move_show(auth.uid(), p_week, p_show, p_time, now()) $$;
create or replace function public.wwtb_admin_reopen(p_week integer, p_until timestamptz) returns jsonb
language sql security definer set search_path = '' as $$ select wwtb.admin_reopen(auth.uid(), p_week, p_until, now()) $$;
create or replace function public.wwtb_admin_close_week(p_week integer) returns void
language sql security definer set search_path = '' as $$ select wwtb.admin_close_week(auth.uid(), p_week, now()) $$;
create or replace function public.wwtb_admin_remove_topic(p_topic integer, p_reason text) returns void
language sql security definer set search_path = '' as $$ select wwtb.admin_remove_topic(auth.uid(), p_topic, p_reason, now()) $$;
create or replace function public.wwtb_admin_events(p_limit integer, p_offset integer) returns jsonb
language sql stable security definer set search_path = '' as $$ select wwtb.admin_events(auth.uid(), p_limit, p_offset) $$;

-- ------------------------------------------------------------------ grants
-- Internal functions: nobody but the owner (the wrappers run as the owner).
revoke execute on all functions in schema wwtb from public, anon, authenticated;

do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'wwtb\_%'
  loop
    execute format('revoke execute on function %s from public, anon, authenticated, service_role', r.sig);
    if r.proname like 'wwtb\_summary\_%' then
      execute format('grant execute on function %s to service_role', r.sig);
    else
      execute format('grant execute on function %s to authenticated', r.sig);
    end if;
  end loop;
end $$;
