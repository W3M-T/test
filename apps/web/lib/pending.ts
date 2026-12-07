/**
 * Your own pods that aren't public yet (processing, in review, failed, removed). Only the author
 * can read these rows (RLS: blurbs_read_own); the profile page shows them to the owner so a new
 * poster always knows what happened to what they just posted.
 */
import { SAFETY_EMAIL } from '@poddn/core';

export const PENDING_STATUSES = ['processing', 'held', 'failed', 'removed'] as const;
export type PendingStatus = (typeof PENDING_STATUSES)[number];

export interface PendingPod {
  id: string;
  status: PendingStatus;
  caption: string | null;
  topic: string | null;
  duration_ms: number;
  created_at: string;
  processing_error: string | null;
  is_anonymous: boolean;
  removed_reason?: string | null;
}

export const PENDING_COLUMNS = 'id, status, caption, topic, duration_ms, created_at, processing_error, is_anonymous, removed_reason';

/** Pods you deleted yourself are gone, not "removed": they don't belong in the not-live list. */
export function visiblePending<T extends Pick<PendingPod, 'status' | 'removed_reason'>>(rows: readonly T[]): T[] {
  return rows.filter((r) => !(r.status === 'removed' && r.removed_reason === 'author'));
}

/** Your live anonymous pods: nobody else can tell they're yours, so the profile lists them for you. */
export interface AnonymousPod { id: string; title: string | null; caption: string | null; topic: string | null; duration_ms: number; published_at: string | null; created_at: string }
export const ANONYMOUS_COLUMNS = 'id, title, caption, topic, duration_ms, published_at, created_at';

/** Fired on window when one of your processing pods goes live, so the profile's lists reload. */
export const PODS_LIVE_EVENT = 'poddn:pods-live';

/** Pods that were processing on the last check and have now left the "not live yet" list. */
export function wentLive(processing: ReadonlySet<string>, next: readonly Pick<PendingPod, 'id'>[]): string[] {
  const still = new Set(next.map((r) => r.id));
  return [...processing].filter((id) => !still.has(id));
}

/** Processing normally takes well under a minute; after this we say it's running late. */
export const SLOW_AFTER_MS = 10 * 60_000;

export interface StatusText { label: string; detail: string; tone: 'info' | 'warn' | 'err' }

export function pendingStatus(p: Pick<PendingPod, 'status' | 'created_at' | 'processing_error'>, now = Date.now()): StatusText {
  switch (p.status) {
    case 'processing': {
      const age = now - Date.parse(p.created_at);
      return age >= SLOW_AFTER_MS
        ? { label: 'Still processing', tone: 'warn', detail: 'This is taking longer than usual. It goes live as soon as processing finishes, so there’s no need to post it again.' }
        : { label: 'Processing', tone: 'info', detail: 'We’re cleaning up the audio and checking it. It goes live when that’s done, usually within a minute.' };
    }
    case 'held':
      return { label: 'In review', tone: 'info', detail: 'A person checks it before it goes live, usually within a day.' };
    case 'failed':
      return {
        label: 'Couldn’t publish',
        tone: 'err',
        detail: `${p.processing_error?.trim() ? p.processing_error.trim().replace(/\.?$/, '.') : 'Something went wrong with the recording.'} Try recording it again.`,
      };
    case 'removed':
      return { label: 'Removed', tone: 'err', detail: `It appears to break the community guidelines. If you think that’s a mistake, email ${SAFETY_EMAIL}.` };
  }
}

/** "just now", "5 min ago", "3 h ago", "2 days ago". */
export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? '1 day ago' : `${d} days ago`;
}
