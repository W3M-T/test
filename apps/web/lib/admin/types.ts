/** Shapes returned by the admin RPCs (supabase/migrations/20261206000008_admin_dashboard.sql). */

export interface KeyCount { key: string; n: number }

export interface SeriesDay {
  day: string;
  signups: number; confirmed: number; onboarded: number; active: number;
  pods: number; pods_anonymous: number;
  listens: number; listen_minutes: number; listens_anonymous: number;
  likes: number; comments: number; follows: number; shares: number; saves: number;
}

export interface JobHealth {
  type: string; queued: number; running: number; failed_24h: number; done_24h: number; oldest_queued_minutes: number | null;
}

export interface Overview {
  tz: string; days: number; from: string; today: string; generated_at: string;
  totals: { members: number; confirmed: number; onboarded: number; staff: number; suspended: number; banned: number; deleted: number };
  content: { pods: number; live: number; anonymous: number; replies: number; held: number; processing: number; failed: number; removed: number; minutes: number };
  engagement: { listens: number; listen_minutes: number; anonymous_listens: number; likes: number; comments: number; follows: number; shares: number; saves: number };
  kpis: {
    signups: number; signups_prev: number; active: number; active_prev: number; pods: number; pods_prev: number;
    listens: number; listens_prev: number; signups_today: number; dau: number; wau: number; mau: number;
  };
  series: SeriesDay[];
  activation: { signed_up: number; confirmed: number; profile: number; listened: number; engaged: number; posted: number; returned: number };
  cohorts: { week: string; size: number; retained: (number | null)[] }[];
  breakdowns: {
    categories: KeyCount[]; tags: KeyCount[]; member_tags: KeyCount[]; listen_sources: KeyCount[]; share_channels: KeyCount[]; devices: KeyCount[];
  };
  health: {
    jobs: JobHealth[];
    job_errors: { type: string; at: string; error: string | null }[];
    pods_stuck: number; pods_held: number; pods_failed_7d: number;
    reports_open: number; reports_oldest_hours: number | null;
    video_ready: number; video_of: number;
    ai_today_usd: number; ai_period_usd: number;
    ai_by_kind: { provider: string; kind: string; calls: number; usd: number }[];
    auth_attempts_24h: KeyCount[];
  };
}

export interface AppEvents {
  totals: { name: string; n: number; people: number }[];
  daily: { day: string; name: string; n: number; people: number }[];
}

export type PersonStatus = 'active' | 'unconfirmed' | 'suspended' | 'banned' | 'deleted';

export interface PersonRow {
  id: string; email: string | null; joined: string; email_confirmed_at: string | null; last_sign_in_at: string | null;
  handle: string | null; display_name: string | null; avatar_url: string | null; role: string | null; topics: string[] | null;
  onboarded_at: string | null; follower_count: number | null; following_count: number | null; strikes: number | null;
  status: PersonStatus; last_active: string | null; pods: number; listens: number; likes: number; comments: number;
}

export type PeopleSort = 'joined' | 'active' | 'pods' | 'listens' | 'name';

export type EventKind =
  | 'joined' | 'confirmed_email' | 'finished_profile' | 'posted' | 'listened' | 'commented' | 'liked' | 'saved' | 'shared'
  | 'followed' | 'blocked' | 'blocked_anonymous' | 'reported' | 'moderated' | 'changed_username' | 'paired_device';

export interface AdminEvent {
  at: string; kind: EventKind; user_id: string | null; handle: string | null; display_name: string | null; avatar_url: string | null;
  detail: Record<string, unknown>;
}

export interface PersonDetail {
  account: {
    id: string; email: string | null; joined: string; confirmed_at: string | null; last_sign_in_at: string | null; last_active: string | null;
    handle: string | null; display_name: string | null; avatar_url: string | null; bio: string | null; role: string | null;
    tags: string[] | null; onboarded_at: string | null; strikes: number | null; suspended_until: string | null;
    banned_at: string | null; deleted_at: string | null; status: PersonStatus; followers: number | null; following: number | null;
    previous_handles: string[];
  };
  stats: {
    pods: number; pods_live: number; pods_removed: number; listens_received: number; likes_received: number;
    listens: number; listen_minutes: number; completed: number; likes: number; comments: number; saves: number; shares: number;
    reports_made: number; blocks: number;
  };
  daily: { day: string; n: number }[];
  app_events: { name: string; n: number; last: string }[];
  devices: { device: string; label: string | null; linked_at: string }[];
  sessions: { user_agent: string | null; started: string; seen: string | null }[];
  pods: { id: string; title: string | null; status: string; topic: string | null; created_at: string; listens: number; likes: number; comments: number }[];
  timeline: AdminEvent[];
}

export interface ContentPod {
  id: string; title: string | null; topic: string | null; tags: string[] | null; status: string; is_anonymous: boolean;
  created_at: string; duration_ms: number; author: string | null;
}

export interface ContentData {
  days: number;
  top: (ContentPod & { period_listens: number; period_completed: number; period_minutes: number; likes: number; comments: number; shares: number; saves: number })[];
  recent: (ContentPod & { published_at: string | null; listens: number; likes: number; comments: number; held_reason: string | null; processing_error: string | null; has_video: boolean })[];
  creators: { id: string; handle: string; display_name: string | null; avatar_url: string | null; pods: number; listens: number; likes: number; comments: number }[];
  status: Record<string, number>;
}
