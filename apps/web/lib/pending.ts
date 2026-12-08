/**
 * Your own pods that aren't public yet (processing, in review, failed, removed). Only the author
 * can read these rows (RLS: blurbs_read_own); the profile page shows them to the owner so a new
 * poster always knows what happened to what they just posted.
 */
export { ago, pendingStatus, SLOW_AFTER_MS, type StatusText } from '@poddn/core';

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
