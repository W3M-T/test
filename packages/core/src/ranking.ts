/**
 * The Poddn ranking model. This is the reference implementation: the SQL in
 * supabase/migrations (refresh_blurb_scores / get_feed) mirrors these formulas, and
 * supabase/tests checks the two agree. Change both together.
 *
 * Core rule: follower count is NOT an input. Reach is earned per blurb.
 */
import { KINDS, type BlurbKind } from './formats';

export interface BlurbStats {
  listens: number;
  /** Full listen-through (or past the hook for long-form). */
  completions: number;
  replays: number;
  likes: number;
  saves: number;
  shares: number;
  voiceReplies: number;
  followsFrom: number;
}

export const PRIOR_COMPLETIONS = 5;
export const PRIOR_LISTENS = 10;

export const ENGAGEMENT_WEIGHTS = {
  replays: 1.5,
  likes: 2,
  saves: 3,
  shares: 4,
  voiceReplies: 6,
  followsFrom: 8,
} as const;

/** Smoothed completion rate. A brand-new blurb starts at 0.5. */
export function completionRate(s: Pick<BlurbStats, 'listens' | 'completions'>): number {
  return (s.completions + PRIOR_COMPLETIONS) / (s.listens + PRIOR_LISTENS);
}

export function engagementRate(s: BlurbStats): number {
  const w = ENGAGEMENT_WEIGHTS;
  const weighted =
    w.replays * s.replays +
    w.likes * s.likes +
    w.saves * s.saves +
    w.shares * s.shares +
    w.voiceReplies * s.voiceReplies +
    w.followsFrom * s.followsFrom;
  return weighted / (s.listens + PRIOR_LISTENS);
}

/** 0–1 quality: 65% "did people keep listening", 35% "did it make people act". */
export function qualityScore(s: BlurbStats): number {
  const q = 0.65 * completionRate(s) + 0.35 * Math.min(1, engagementRate(s));
  return Math.max(0, Math.min(1, q));
}

export function freshness(ageHours: number, kind: BlurbKind): number {
  const halfLife = KINDS[kind].halfLifeHours;
  return Math.pow(0.5, Math.max(0, ageHours) / halfLife);
}

export function baseScore(s: BlurbStats, ageHours: number, kind: BlurbKind): number {
  return qualityScore(s) * freshness(ageHours, kind);
}

/** Distribution tiers — each tier is a bigger audience test. */
export const TIERS = [
  { tier: 0, name: 'emerging', minListens: 0, promoteAt: 50, promoteQuality: 0.45 },
  { tier: 1, name: 'rising', minListens: 50, promoteAt: 500, promoteQuality: 0.55 },
  { tier: 2, name: 'popular', minListens: 500, promoteAt: 5000, promoteQuality: 0.62 },
  { tier: 3, name: 'viral', minListens: 5000, promoteAt: Infinity, promoteQuality: 1 },
] as const;

/**
 * The tier a blurb has earned. A blurb only moves up once it has finished its
 * current test batch (promoteAt listens) AND cleared that tier's quality bar.
 */
export function tierFor(listens: number, quality: number): number {
  let tier = 0;
  for (const t of TIERS) {
    if (t.tier !== tier) continue;
    if (listens >= t.promoteAt && quality >= t.promoteQuality) tier = t.tier + 1;
  }
  return Math.min(tier, 3);
}

/** Emerging pool: blurbs still in their first test batch. */
export const EMERGING_MAX_LISTENS = TIERS[0].promoteAt;

export const FOLLOW_BOOST = 0.15;
export const MAX_AFFINITY = 1.5;

/** Topic affinity from a listener's completed listens: share of listening × 1.5. */
export function topicAffinity(completedByTopic: Record<string, number>): Record<string, number> {
  const total = Object.values(completedByTopic).reduce((a, b) => a + b, 0);
  if (total === 0) return {};
  const out: Record<string, number> = {};
  for (const [topic, n] of Object.entries(completedByTopic)) {
    out[topic] = Math.min(MAX_AFFINITY, (n / total) * MAX_AFFINITY);
  }
  return out;
}

export function personalScore(score: number, affinity: number, followsAuthor: boolean): number {
  return score * (1 + affinity) * (followsAuthor ? 1 + FOLLOW_BOOST : 1);
}

/**
 * Feed slot pattern for one page of For You: ~70% ranked, 20% emerging tests,
 * 10% exploration. Position-based so it's deterministic and easy to reason about.
 */
export type FeedSlot = 'ranked' | 'emerging' | 'explore';
export function slotFor(position: number): FeedSlot {
  const p = position % 10;
  if (p === 3 || p === 7) return 'emerging';
  if (p === 9) return 'explore';
  return 'ranked';
}

/**
 * Interleave three candidate pools (each already sorted best-first) using slotFor().
 * Falls back to whatever pool still has items, never repeats an id.
 */
export function mixFeed<T extends { id: string }>(
  pools: { ranked: T[]; emerging: T[]; explore: T[] },
  limit: number,
): T[] {
  const out: T[] = [];
  const seen = new Set<string>();
  const cursors: Record<FeedSlot, number> = { ranked: 0, emerging: 0, explore: 0 };
  const take = (slot: FeedSlot): T | undefined => {
    const pool = pools[slot];
    while (cursors[slot] < pool.length) {
      const item = pool[cursors[slot]++]!;
      if (!seen.has(item.id)) return item;
    }
    return undefined;
  };
  const fallbackOrder: FeedSlot[] = ['ranked', 'emerging', 'explore'];
  for (let i = 0; out.length < limit; i++) {
    let item = take(slotFor(i));
    for (const slot of fallbackOrder) {
      if (item) break;
      item = take(slot);
    }
    if (!item) break;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

/** Trending velocity over the last 24h of activity. */
export function trendingScore(last24h: { listens: number; likes: number; shares: number; replies: number }): number {
  return last24h.listens * 0.2 + last24h.likes + last24h.shares * 3 + last24h.replies * 4;
}

/** Whether a single listen counts as "completed" for ranking purposes. */
export function isCompletedListen(listenedMs: number, durationMs: number, hookMs = 90_000): boolean {
  if (durationMs <= 0) return false;
  if (durationMs > hookMs) return listenedMs >= hookMs;
  return listenedMs >= durationMs * 0.9;
}
