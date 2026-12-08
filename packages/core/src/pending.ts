/**
 * What's happening to one of your pods that isn't live yet (processing, in review, failed,
 * removed), in the words the website and the app both show the author.
 */
import { SAFETY_EMAIL } from './safety';

export type PendingPodStatus = 'processing' | 'held' | 'failed' | 'removed';

/** Processing normally takes well under a minute; after this we say it's running late. */
export const SLOW_AFTER_MS = 10 * 60_000;

export interface StatusText { label: string; detail: string; tone: 'info' | 'warn' | 'err' }

export function pendingStatus(p: { status: PendingPodStatus; created_at: string; processing_error?: string | null }, now = Date.now()): StatusText {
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
