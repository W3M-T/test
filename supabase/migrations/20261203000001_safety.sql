-- Phase 0 safety, integrity and account lifecycle — part 1: enum values + schema.
-- See docs/SAFETY_API.md. Functions/policies live in 20261203000002_safety_functions.sql so the
-- new enum values are committed before anything uses them.

alter type public.blurb_status add value if not exists 'held' after 'processing';
alter type public.notification_type add value if not exists 'moderation';

-- ---------------------------------------------------------------------------
-- People: roles, enforcement state, private age data
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column role text not null default 'user' check (role in ('user', 'moderator', 'admin')),
  add column suspended_until timestamptz,
  add column suspension_reason text,
  add column banned_at timestamptz,
  add column strikes integer not null default 0,
  add column deleted_at timestamptz,
  add column pre_onboarding_handle_changes integer not null default 0;

-- Date of birth is collected for the age gate only and never exposed to clients.
create table public.user_private (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  birthdate date,
  age_confirmed_at timestamptz
);

-- ---------------------------------------------------------------------------
-- Content
-- ---------------------------------------------------------------------------
alter table public.blurbs
  -- Plays from signed-out listeners / unlinked devices: shown, never ranked (B6).
  add column anon_play_count integer not null default 0,
  -- Author banned or deleting their account: hidden everywhere without touching status.
  add column author_hidden boolean not null default false,
  -- Where the processed file lives: public 'audio' or private 'quarantine' (held/removed).
  add column audio_bucket text not null default 'audio' check (audio_bucket in ('audio', 'quarantine')),
  add column held_reason text;

alter table public.comments
  add column hidden_at timestamptz,
  add column hidden_reason text;

alter table public.notifications
  add column message text;

-- ---------------------------------------------------------------------------
-- Reports: any target (blurb, comment, profile), full reason list, one open report per
-- reporter per target, resolution tracking.
-- ---------------------------------------------------------------------------
alter table public.reports drop constraint if exists reports_reason_check;
alter table public.reports drop constraint if exists reports_check;
alter table public.reports
  add column profile_id uuid references public.profiles (id) on delete cascade,
  add column target_type text,
  add column target_id uuid,
  add column resolved_at timestamptz,
  add column resolved_by uuid references public.profiles (id) on delete set null,
  add column action text;
update public.reports set
  target_type = case when blurb_id is not null then 'blurb' else 'comment' end,
  target_id = coalesce(blurb_id, comment_id);
alter table public.reports
  alter column target_type set not null,
  alter column target_id set not null,
  add constraint reports_target_type_check check (target_type in ('blurb', 'comment', 'profile')),
  add constraint reports_reason_check check (reason in (
    'spam', 'harassment', 'hate', 'violence', 'sexual', 'child_safety', 'self_harm', 'impersonation',
    'misinformation', 'copyright', 'illegal', 'other')),
  add constraint reports_target_ref_check check (blurb_id is not null or comment_id is not null or profile_id is not null);
create unique index reports_open_unique on public.reports (reporter_id, target_type, target_id) where status = 'open';
create index reports_open_idx on public.reports (created_at) where status = 'open';
create index reports_target_idx on public.reports (target_type, target_id);

-- ---------------------------------------------------------------------------
-- Blocking an anonymous author without learning who they are (B8).
-- ---------------------------------------------------------------------------
create table public.anon_blocks (
  id uuid primary key default gen_random_uuid(),
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  source_blurb_id uuid references public.blurbs (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (blocker_id, author_id)
);

-- ---------------------------------------------------------------------------
-- Moderation audit log (moderator_id null = automated)
-- ---------------------------------------------------------------------------
create table public.mod_actions (
  id uuid primary key default gen_random_uuid(),
  moderator_id uuid references public.profiles (id) on delete set null,
  action text not null,
  target_type text not null check (target_type in ('blurb', 'comment', 'profile')),
  target_id uuid not null,
  subject_id uuid references public.profiles (id) on delete set null,
  reason text,
  details jsonb,
  created_at timestamptz not null default now()
);
create index mod_actions_created_idx on public.mod_actions (created_at desc);
create index mod_actions_subject_idx on public.mod_actions (subject_id, created_at desc);
create index mod_actions_target_idx on public.mod_actions (target_type, target_id);

-- ---------------------------------------------------------------------------
-- Abuse limits
-- ---------------------------------------------------------------------------
create table public.rate_events (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  action text not null,
  created_at timestamptz not null default now()
);
create index rate_events_idx on public.rate_events (user_id, action, created_at desc);

-- ---------------------------------------------------------------------------
-- Push tokens: one owner per device token (B1)
-- ---------------------------------------------------------------------------
delete from public.push_tokens a using public.push_tokens b
  where a.token = b.token and (a.created_at, a.user_id::text) < (b.created_at, b.user_id::text);
alter table public.push_tokens drop constraint push_tokens_pkey;
alter table public.push_tokens add primary key (token);
alter table public.push_tokens add column updated_at timestamptz not null default now();
create index push_tokens_user_idx on public.push_tokens (user_id);

-- ---------------------------------------------------------------------------
-- First-party product analytics + AI spend accounting
-- ---------------------------------------------------------------------------
create table public.analytics_events (
  id bigint generated always as identity primary key,
  user_id uuid references public.profiles (id) on delete set null,
  name text not null,
  props jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index analytics_events_created_idx on public.analytics_events (created_at);
create index analytics_events_user_idx on public.analytics_events (user_id, created_at desc);

create table public.ai_usage (
  day date not null default current_date,
  provider text not null,
  kind text not null,
  calls integer not null default 0,
  units numeric not null default 0,
  cost_usd numeric not null default 0,
  primary key (day, provider, kind)
);

-- ---------------------------------------------------------------------------
-- Internal tables: RLS on, no client policies.
-- ---------------------------------------------------------------------------
alter table public.user_private enable row level security;
alter table public.anon_blocks enable row level security;
alter table public.mod_actions enable row level security;
alter table public.rate_events enable row level security;
alter table public.analytics_events enable row level security;
alter table public.ai_usage enable row level security;
revoke all on public.user_private, public.anon_blocks, public.mod_actions, public.rate_events,
  public.analytics_events, public.ai_usage from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Private bucket for held / removed audio. Only the service role reads or writes it;
-- moderators listen through short-lived signed URLs.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('quarantine', 'quarantine', false, 52428800, array['audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/aac', 'audio/mpeg'])
on conflict (id) do nothing;
