/**
 * Trust & safety + account lifecycle contract shared by the database
 * (supabase/migrations/*_safety.sql), the worker, the mobile app and the web
 * moderator console. Change all of them together.
 */
import type { AuthorSummary } from './types';

// ---------------------------------------------------------------- policy defaults
// Open product questions (docs/OPERATIONAL_SCOPE.md §5) answered with conservative defaults.
/** Poddn is for parents; like Snapchat's public features, it's 16 and up. */
export const MIN_AGE = 16;
/** Anonymous posting has a higher bar: adults, accounts at least a few days old, capped per day. */
export const ANON_MIN_AGE = 18;
export const ANON_MIN_ACCOUNT_DAYS = 3;
export const ANON_DAILY_LIMIT = 3;
/** Target time for a human moderator to action a report. */
export const MODERATION_SLA_HOURS = 24;
export const SUPPORT_EMAIL = 'support@poddn.com';
export const SAFETY_EMAIL = 'safety@poddn.com';

// ---------------------------------------------------------------- reporting
export const REPORT_REASONS = [
  { id: 'spam', label: 'Spam or scam' },
  { id: 'harassment', label: 'Harassment or bullying' },
  { id: 'hate', label: 'Hate speech or symbols' },
  { id: 'violence', label: 'Violence or threats' },
  { id: 'sexual', label: 'Sexual content' },
  { id: 'child_safety', label: 'Child safety' },
  { id: 'self_harm', label: 'Suicide or self-harm' },
  { id: 'impersonation', label: 'Impersonation' },
  { id: 'misinformation', label: 'False information' },
  { id: 'copyright', label: 'Copyright or IP' },
  { id: 'illegal', label: 'Illegal activity' },
  { id: 'other', label: 'Something else' },
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number]['id'];
export type ReportTarget = 'blurb' | 'comment' | 'profile';
/** Reasons that jump the moderation queue. */
export const URGENT_REASONS: ReportReason[] = ['child_safety', 'self_harm', 'violence'];

export interface ReportResult {
  ok: boolean;
  /** True when this person already has an open report on the same target. */
  duplicate: boolean;
}

// ---------------------------------------------------------------- blocking
/**
 * Two kinds of block, kept separate so blocking can't be used to unmask anonymous authors:
 *  - 'profile': blocks a known account — hides their *named* content both ways
 *  - 'anonymous': created from an anonymous post — hides only that author's *anonymous* posts,
 *    and the blocker never learns who it was
 */
export interface BlockedEntry {
  id: string; // profile id for 'profile', anon block id for 'anonymous'
  kind: 'profile' | 'anonymous';
  profile: AuthorSummary | null; // null for anonymous blocks
  created_at: string;
}

// ---------------------------------------------------------------- moderation
export type ModAction =
  | 'dismiss' // reports resolved, no action
  | 'remove' // remove a blurb (audio moved to private quarantine) or hide a comment
  | 'restore' // undo a removal / unhide
  | 'approve' // publish a blurb that was held for review
  | 'warn' // notify the user, record a strike
  | 'suspend' // temporary: can't post/comment/like/follow
  | 'ban' // permanent suspension + content hidden
  | 'unsuspend'
  | 'clear_profile'; // wipe bio/display name/avatar that violate policy

export type ModTargetType = 'blurb' | 'comment' | 'profile';

export interface ModQueueItem {
  target_type: ModTargetType;
  target_id: string;
  report_ids: string[];
  report_count: number;
  reasons: ReportReason[];
  urgent: boolean;
  first_reported_at: string;
  details: string[];
  /** Moderators always see the real author, including for anonymous posts. */
  author: { id: string; handle: string; display_name: string; strikes: number; suspended_until: string | null; banned: boolean } | null;
  /** blurb: title/transcript/status/is_anonymous/has_audio; comment: body; profile: bio/display_name/avatar_url */
  target: Record<string, unknown>;
}

export interface ModLogEntry {
  id: string;
  moderator: { id: string; handle: string } | null; // null = automated
  action: ModAction | 'auto_remove' | 'auto_hold';
  target_type: ModTargetType;
  target_id: string;
  reason: string | null;
  created_at: string;
}

// ---------------------------------------------------------------- account lifecycle
export interface OnboardingInput {
  handle: string;
  display_name: string;
  topics: string[];
  /** ISO date (YYYY-MM-DD). Stored privately; only the age gate result is used elsewhere. */
  birthdate: string;
}

export function ageOn(birthdate: string, now: Date = new Date()): number {
  const b = new Date(`${birthdate}T00:00:00Z`);
  if (Number.isNaN(b.getTime())) return -1;
  let age = now.getUTCFullYear() - b.getUTCFullYear();
  const m = now.getUTCMonth() - b.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < b.getUTCDate())) age--;
  return age;
}

// ---------------------------------------------------------------- notifications
export type PushCategory = 'replies' | 'comments' | 'follows' | 'likes' | 'moderation';
export const DEFAULT_PUSH_PREFS: Record<PushCategory, boolean> = {
  replies: true,
  comments: true,
  follows: true,
  likes: false, // likes are high-volume; on in the inbox, off as push by default
  moderation: true,
};
/**
 * Email digests of activity you haven't seen (30 minutes unread, at most one email every 6 hours).
 * The same kinds as push; the server's defaults (public.default_email_prefs) match these.
 */
export const DEFAULT_EMAIL_PREFS: Record<PushCategory, boolean> = {
  replies: true,
  comments: true,
  follows: true,
  likes: false,
  moderation: true,
};

// ---------------------------------------------------------------- product analytics
/** First-party events (stored in Postgres; no third-party tracker). */
export const ANALYTICS_EVENTS = [
  'app_open', 'feed_view', 'listen_start', 'listen_complete', 'skip', 'like', 'save', 'follow', 'share',
  'record_start', 'record_stop', 'post_submit', 'post_success', 'post_failed', 'reply_start', 'comment',
  'hands_free_open', 'voice_command', 'device_paired', 'search', 'report', 'block', 'sign_up', 'onboarded',
] as const;
export type AnalyticsEvent = (typeof ANALYTICS_EVENTS)[number];
