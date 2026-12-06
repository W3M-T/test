-- WWTB schema. Every table has row-level security enabled and NO policies, so Supabase's public
-- API keys (anon / authenticated) can read and write nothing. The app connects from server code
-- only, as the table owner, which RLS does not restrict.

create table members (
  id int generated always as identity primary key,
  display_name text not null check (char_length(display_name) between 1 and 60),
  email text unique check (email is null or (email = lower(email) and char_length(email) between 3 and 254)),
  role text not null default 'member' check (role in ('admin', 'member')),
  note text check (note is null or char_length(note) <= 120),
  hue int check (hue is null or hue between 0 and 359),
  active boolean not null default true,
  code_hash text,
  code_issued_at timestamptz,
  created_at timestamptz not null default now()
);

create table sessions (
  id int generated always as identity primary key,
  token_hash text not null unique,
  member_id int not null references members (id),
  created_at timestamptz not null,
  last_seen_at timestamptz not null,
  expires_at timestamptz not null,
  revoked_at timestamptz
);
create index sessions_member_idx on sessions (member_id);

create table weeks (
  id int generated always as identity primary key,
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

create table topics (
  id int generated always as identity primary key,
  week_id int not null references weeks (id),
  member_id int not null references members (id),
  title text not null check (char_length(title) between 1 and 120),
  description text not null check (char_length(description) between 1 and 500),
  link text check (link is null or (char_length(link) <= 2000 and link ~* '^https?://')),
  summary text,
  summary_status text not null default 'pending' check (summary_status in ('pending', 'ready', 'failed')),
  summary_note text check (summary_note is null or summary_note in ('description_only', 'limit')),
  summary_runs int not null default 0,
  summary_version int not null default 0,
  summary_requested_at timestamptz,
  created_at timestamptz not null,
  edited_at timestamptz,
  withdrawn_at timestamptz,
  removed_at timestamptz,
  removed_by int references members (id),
  removed_reason text check (removed_reason is null or char_length(removed_reason) <= 200)
);
create index topics_week_idx on topics (week_id);
create index topics_member_week_idx on topics (member_id, week_id);

-- At most five picks per week: positions 1..5, one topic per position. The position constraint is
-- deferred so a reorder can swap two positions inside one transaction.
create table selections (
  week_id int not null references weeks (id),
  topic_id int not null references topics (id),
  position int not null check (position between 1 and 5),
  selected_by int references members (id),
  selected_at timestamptz not null,
  primary key (week_id, topic_id),
  constraint selections_week_position_key unique (week_id, position) deferrable initially deferred
);

create table events (
  id int generated always as identity primary key,
  at timestamptz not null,
  actor_id int references members (id),
  kind text not null,
  week_id int references weeks (id),
  topic_id int references topics (id),
  subject_member_id int references members (id),
  detail text not null default ''
);
create index events_at_idx on events (at desc);

-- Throttling counters. Email and IP are stored as keyed hashes, never in the clear.
create table sign_in_attempts (
  id int generated always as identity primary key,
  at timestamptz not null,
  email_key text not null,
  ip_key text not null,
  ok boolean not null
);
create index sign_in_attempts_email_idx on sign_in_attempts (email_key, at);
create index sign_in_attempts_ip_idx on sign_in_attempts (ip_key, at);

alter table members enable row level security;
alter table sessions enable row level security;
alter table weeks enable row level security;
alter table topics enable row level security;
alter table selections enable row level security;
alter table events enable row level security;
alter table sign_in_attempts enable row level security;

-- Belt and braces on Supabase: take table privileges away from the API roles as well.
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on members, sessions, weeks, topics, selections, events, sign_in_attempts from %I', r);
    end if;
  end loop;
end $$;
