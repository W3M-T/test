-- Poddn core schema.
-- Conventions: snake_case wire format (matches packages/core/src/types.ts),
-- counters are trigger-maintained, all client writes go through RLS or RPCs.

create extension if not exists citext with schema extensions;
create extension if not exists pg_trgm with schema extensions;
create extension if not exists pgcrypto with schema extensions;

create type public.blurb_kind as enum ('thought', 'blurb', 'extended', 'deep_dive');
create type public.blurb_status as enum ('processing', 'ready', 'failed', 'removed');
create type public.visibility as enum ('public', 'followers');
create type public.notification_type as enum ('follow', 'like', 'reply', 'duet', 'comment', 'mention');
create type public.device_kind as enum ('alexa', 'glasses', 'vr', 'web', 'other');
create type public.job_status as enum ('queued', 'running', 'done', 'failed');

-- ---------------------------------------------------------------------------
-- Reference data
-- ---------------------------------------------------------------------------
create table public.topics (
  slug text primary key,
  name text not null,
  hue smallint not null default 330,
  sort smallint not null default 0
);

insert into public.topics (slug, name, hue, sort) values
  ('technology', 'Technology', 255, 1), ('business', 'Business', 210, 2), ('money', 'Money', 150, 3),
  ('relationships', 'Relationships', 340, 4), ('politics', 'Politics', 0, 5), ('culture', 'Culture', 300, 6),
  ('storytime', 'Storytime', 30, 7), ('comedy', 'Comedy', 50, 8), ('sports', 'Sports', 120, 9),
  ('music', 'Music', 280, 10), ('health', 'Health', 170, 11), ('science', 'Science', 190, 12),
  ('career', 'Career', 225, 13), ('parenting', 'Parenting', 20, 14), ('faith', 'Faith', 45, 15),
  ('gaming', 'Gaming', 265, 16), ('food', 'Food', 15, 17), ('travel', 'Travel', 180, 18),
  ('learning', 'Learning', 200, 19), ('news', 'News', 230, 20);

-- ---------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  handle extensions.citext not null unique check (handle ~ '^[A-Za-z0-9_.]{3,24}$'),
  display_name text not null default '' check (char_length(display_name) <= 50),
  bio text check (char_length(bio) <= 160),
  avatar_url text,
  is_verified boolean not null default false,
  topics text[] not null default '{}',
  follower_count integer not null default 0,
  following_count integer not null default 0,
  blurb_count integer not null default 0,
  onboarded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index profiles_handle_trgm on public.profiles using gin ((handle::text) extensions.gin_trgm_ops);
create index profiles_name_trgm on public.profiles using gin (display_name extensions.gin_trgm_ops);

create table public.user_settings (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table public.push_tokens (
  user_id uuid not null references public.profiles (id) on delete cascade,
  token text not null,
  platform text not null default 'unknown',
  created_at timestamptz not null default now(),
  primary key (user_id, token)
);

-- ---------------------------------------------------------------------------
-- Blurbs
-- ---------------------------------------------------------------------------
create table public.blurbs (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles (id) on delete cascade,
  parent_id uuid references public.blurbs (id) on delete set null,
  root_id uuid references public.blurbs (id) on delete set null,
  is_duet boolean not null default false,
  kind public.blurb_kind not null default 'blurb',
  status public.blurb_status not null default 'processing',
  visibility public.visibility not null default 'public',
  is_anonymous boolean not null default false,
  raw_path text,
  audio_path text,
  audio_url text,
  duration_ms integer not null default 0 check (duration_ms >= 0),
  waveform real[] not null default '{}',
  title text check (char_length(title) <= 140),
  caption text check (char_length(caption) <= 300),
  transcript text,
  transcript_segments jsonb not null default '[]'::jsonb,
  topic text references public.topics (slug),
  language text,
  -- counters
  listen_count integer not null default 0,
  completion_count integer not null default 0,
  replay_count integer not null default 0,
  like_count integer not null default 0,
  save_count integer not null default 0,
  share_count integer not null default 0,
  reply_count integer not null default 0,
  comment_count integer not null default 0,
  follow_from_count integer not null default 0,
  -- ranking (see packages/core/src/ranking.ts)
  quality real not null default 0.325,
  score real not null default 0,
  trending_score real not null default 0,
  tier smallint not null default 0,
  scored_at timestamptz,
  -- moderation / processing
  moderation jsonb,
  removed_reason text,
  processing_error text,
  search tsvector generated always as (
    setweight(to_tsvector('english'::regconfig, coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english'::regconfig, coalesce(caption, '')), 'B') ||
    setweight(to_tsvector('english'::regconfig, coalesce(transcript, '')), 'C')
  ) stored,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint duet_requires_parent check (not is_duet or parent_id is not null)
);
create index blurbs_author_idx on public.blurbs (author_id, created_at desc);
create index blurbs_parent_idx on public.blurbs (parent_id, created_at) where parent_id is not null;
create index blurbs_ready_score_idx on public.blurbs (score desc) where status = 'ready';
create index blurbs_ready_topic_idx on public.blurbs (topic, score desc) where status = 'ready';
create index blurbs_ready_published_idx on public.blurbs (published_at desc) where status = 'ready';
create index blurbs_trending_idx on public.blurbs (trending_score desc) where status = 'ready';
create index blurbs_search_idx on public.blurbs using gin (search);

-- Listening signal: the most important table for the algorithm.
create table public.listens (
  id bigint generated always as identity primary key,
  blurb_id uuid not null references public.blurbs (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  listener_key text not null,
  listened_ms integer not null check (listened_ms >= 0),
  completed boolean not null default false,
  is_replay boolean not null default false,
  source text not null default 'feed',
  created_at timestamptz not null default now()
);
create index listens_key_idx on public.listens (listener_key, blurb_id);
create index listens_user_idx on public.listens (user_id, created_at desc) where user_id is not null;
create index listens_blurb_recent_idx on public.listens (blurb_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Social graph + reactions
-- ---------------------------------------------------------------------------
create table public.follows (
  follower_id uuid not null references public.profiles (id) on delete cascade,
  followee_id uuid not null references public.profiles (id) on delete cascade,
  source_blurb_id uuid references public.blurbs (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);
create index follows_followee_idx on public.follows (followee_id, created_at desc);

create table public.likes (
  user_id uuid not null references public.profiles (id) on delete cascade,
  blurb_id uuid not null references public.blurbs (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, blurb_id)
);
create index likes_blurb_idx on public.likes (blurb_id, created_at desc);

create table public.collections (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now()
);

create table public.saves (
  user_id uuid not null references public.profiles (id) on delete cascade,
  blurb_id uuid not null references public.blurbs (id) on delete cascade,
  collection_id uuid references public.collections (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (user_id, blurb_id)
);

create table public.shares (
  id bigint generated always as identity primary key,
  blurb_id uuid not null references public.blurbs (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  channel text not null default 'link',
  created_at timestamptz not null default now()
);
create index shares_blurb_recent_idx on public.shares (blurb_id, created_at desc);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  blurb_id uuid not null references public.blurbs (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  source text not null default 'app' check (source in ('app', 'alexa', 'web')),
  created_at timestamptz not null default now()
);
create index comments_blurb_idx on public.comments (blurb_id, created_at desc);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete cascade,
  type public.notification_type not null,
  blurb_id uuid references public.blurbs (id) on delete cascade,
  read_at timestamptz,
  pushed_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_unpushed_idx on public.notifications (created_at) where pushed_at is null;

create table public.blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  blurb_id uuid references public.blurbs (id) on delete cascade,
  comment_id uuid references public.comments (id) on delete cascade,
  reason text not null check (reason in ('spam', 'harassment', 'hate', 'violence', 'sexual', 'self_harm', 'misinformation', 'other')),
  details text check (char_length(details) <= 500),
  status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  created_at timestamptz not null default now(),
  check (blurb_id is not null or comment_id is not null)
);

-- ---------------------------------------------------------------------------
-- Worker queue (Railway)
-- ---------------------------------------------------------------------------
create table public.jobs (
  id bigint generated always as identity primary key,
  type text not null,
  blurb_id uuid references public.blurbs (id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  status public.job_status not null default 'queued',
  attempts integer not null default 0,
  max_attempts integer not null default 3,
  run_after timestamptz not null default now(),
  locked_by text,
  locked_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index jobs_pending_idx on public.jobs (run_after, id) where status in ('queued', 'running');

-- ---------------------------------------------------------------------------
-- Devices (glasses, Alexa, VR): 6-digit pairing codes → device tokens
-- ---------------------------------------------------------------------------
create table public.device_links (
  id uuid primary key default gen_random_uuid(),
  code text not null check (code ~ '^[0-9]{6}$'),
  poll_secret_hash text not null,
  device_kind public.device_kind not null,
  device_label text not null default 'Device' check (char_length(device_label) <= 60),
  device_ref text,
  user_id uuid references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'linked', 'consumed', 'expired')),
  expires_at timestamptz not null default now() + interval '10 minutes',
  linked_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index device_links_pending_code on public.device_links (code) where status = 'pending';

create table public.device_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  link_id uuid references public.device_links (id) on delete set null,
  device_kind public.device_kind not null,
  device_label text not null default 'Device',
  device_ref text,
  token_hash text unique,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create unique index device_tokens_ref_active on public.device_tokens (device_kind, device_ref)
  where device_ref is not null and revoked_at is null;
create index device_tokens_user_idx on public.device_tokens (user_id) where revoked_at is null;

create table public.device_link_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  succeeded boolean not null,
  created_at timestamptz not null default now()
);
create index device_link_attempts_idx on public.device_link_attempts (user_id, created_at desc);
