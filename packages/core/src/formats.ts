export const BLURB_KINDS = ['thought', 'blurb', 'extended', 'deep_dive'] as const;
export type BlurbKind = (typeof BLURB_KINDS)[number];

export interface KindInfo {
  kind: BlurbKind;
  label: string;
  /** Inclusive upper bound in ms for automatic classification. */
  maxMs: number;
  /** Recorder cap when the user explicitly picks this format. */
  recordCapMs: number;
  /** Ranking freshness half-life. */
  halfLifeHours: number;
}

export const KINDS: Record<BlurbKind, KindInfo> = {
  thought: { kind: 'thought', label: 'Quick thought', maxMs: 30_000, recordCapMs: 30_000, halfLifeHours: 18 },
  blurb: { kind: 'blurb', label: 'Take', maxMs: 90_000, recordCapMs: 90_000, halfLifeHours: 18 },
  extended: { kind: 'extended', label: 'Extended thought', maxMs: 300_000, recordCapMs: 300_000, halfLifeHours: 48 },
  deep_dive: { kind: 'deep_dive', label: 'Deep dive', maxMs: 900_000, recordCapMs: 900_000, halfLifeHours: 96 },
};

/** Minimum length for a post — anything shorter is almost always an accidental tap. */
export const MIN_BLURB_MS = 3_000;
/**
 * Longest pod anyone can record today: 3 minutes, so every pod fits as one video on TikTok, Reels
 * and Shorts. Memberships will raise this per plan later; the Deep dive format (up to 15 minutes)
 * stays defined for that, but can't be recorded yet. The server enforces the same limit
 * (create_blurb, migration 20261205000002).
 */
export const MAX_BLURB_MS = 180_000;
/** 3 */
export const MAX_BLURB_MINUTES = MAX_BLURB_MS / 60_000;
/**
 * Longest voice reply the web records: replies answer a pod, so they're kept short. The server
 * still accepts any pod length (MAX_BLURB_MS) for a reply; this is a recorder limit.
 */
export const REPLY_MAX_MS = 60_000;
/** Longest text comment (comments.body check constraint). */
export const COMMENT_MAX = 500;
/** Formats a pod within MAX_BLURB_MS can be: what recorders offer and what pages advertise. */
export const RECORDABLE_KINDS: readonly BlurbKind[] = BLURB_KINDS.filter((k) => kindForDuration(Math.min(KINDS[k].maxMs, MAX_BLURB_MS)) === k);
/** A format's recorder cap, never past MAX_BLURB_MS (Extended thought records up to 3:00 today). */
export function recordCapFor(kind: BlurbKind): number {
  return Math.min(KINDS[kind].recordCapMs, MAX_BLURB_MS);
}
/** Long-form "hook" window: past this point a listen counts as qualified. */
export const HOOK_MS = 90_000;
/** Default recorder mode. */
export const DEFAULT_RECORD_KIND: BlurbKind = 'blurb';

export function kindForDuration(ms: number): BlurbKind {
  if (ms <= KINDS.thought.maxMs) return 'thought';
  if (ms <= KINDS.blurb.maxMs) return 'blurb';
  if (ms <= KINDS.extended.maxMs) return 'extended';
  return 'deep_dive';
}

/** 48_200 → "0:48", 754_000 → "12:34", 3_725_000 → "1:02:05" */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** Recorder clock with centiseconds, like the reference design: "00:16,23" */
export function formatRecordClock(ms: number): string {
  const clamped = Math.max(0, ms);
  const m = Math.floor(clamped / 60_000);
  const s = Math.floor((clamped % 60_000) / 1000);
  const cs = Math.floor((clamped % 1000) / 10);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(cs).padStart(2, '0')}`;
}

/** Spoken duration for narrators/Alexa: "48 seconds", "2 minutes", "12 minutes". */
export function spokenDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} second${s === 1 ? '' : 's'}`;
  const m = Math.round(s / 60);
  return `${m} minute${m === 1 ? '' : 's'}`;
}

/** Compact counts: 2400 → "2.4K", 1_250_000 → "1.3M" */
export function formatCount(n: number): string {
  if (n < 1000) return String(n);
  if (n < 10_000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  if (n < 1_000_000) return `${Math.round(n / 1000)}K`;
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
}

// Letters and digits in any script; engines without Unicode property escapes fall back to Latin.
const NOT_WORD = (() => {
  try {
    return new RegExp('[^\\p{L}\\p{N}\\s]', 'gu');
  } catch {
    return /[^A-Za-z0-9À-ɏ\s]/g;
  }
})();

/** Avatar initials: "maya.talks" → "MT", "Leo" → "LE". The website and the app use the same rule. */
export function initials(name: string): string {
  const parts = name.replace(NOT_WORD, ' ').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase();
}
