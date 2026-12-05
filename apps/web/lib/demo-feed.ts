/**
 * Demo-mode data: the same sample blurbs the mobile app ships with (packages/core/demo),
 * ordered with the real ranking helpers so the demo behaves like production.
 * Safe to import from both server and client code.
 */
import {
  freshness, mixFeed, qualityScore, trendingScore,
  type BlurbCard, type Comment, type FeedRequest, type Profile,
} from '@poddn/core';
import { buildDemoBlurbs, DEMO_PROFILES } from '@poddn/core/demo';

/** In demo mode the visitor "follows" these voices so Following isn't empty. */
export const DEMO_FOLLOWING = ['maya.talks', 'sofi.r', 'junpark'] as const;

export function demoBlurbs(now: Date = new Date()): BlurbCard[] {
  return buildDemoBlurbs(now).map((b) => ({
    ...b,
    viewer: { ...b.viewer, following: !b.is_anonymous && (DEMO_FOLLOWING as readonly string[]).includes(b.author.handle) },
  }));
}

function ageHours(b: BlurbCard, now: Date) {
  return (now.getTime() - new Date(b.created_at).getTime()) / 3_600_000;
}

/** Estimated production score from the public counters (demo has no listen table). */
export function demoScore(b: BlurbCard, now: Date = new Date()): number {
  const q = qualityScore({
    listens: b.listen_count,
    completions: Math.round(b.listen_count * 0.7),
    replays: Math.round(b.listen_count * 0.04),
    likes: b.like_count,
    saves: b.save_count,
    shares: b.share_count,
    voiceReplies: b.reply_count,
    followsFrom: Math.round(b.like_count * 0.03),
  });
  return q * freshness(ageHours(b, now), b.kind);
}

const isFeedable = (b: BlurbCard) => b.parent_id === null || b.is_duet;

export function demoFeed(req: FeedRequest, now: Date = new Date()): BlurbCard[] {
  const limit = Math.max(1, Math.min(req.limit ?? 10, 50));
  const exclude = new Set(req.exclude ?? []);
  const all = demoBlurbs(now).filter((b) => isFeedable(b) && !exclude.has(b.id));
  const byScore = (a: BlurbCard, b: BlurbCard) => demoScore(b, now) - demoScore(a, now);

  if (req.mode === 'following') {
    return all
      .filter((b) => b.viewer.following)
      .filter((b) => !req.before || b.created_at < req.before)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, limit);
  }
  if (req.mode === 'trending') {
    const t = (b: BlurbCard) => trendingScore({ listens: b.listen_count, likes: b.like_count, shares: b.share_count, replies: b.reply_count });
    return all.filter((b) => (!req.topic || b.topic === req.topic) && (!req.tag || (b.tags ?? []).includes(req.tag))).sort((a, b) => t(b) - t(a)).slice(0, limit);
  }
  const pool = all.filter((b) => (!req.topic || b.topic === req.topic) && (!req.tag || (b.tags ?? []).includes(req.tag)));
  if (req.mode === 'topic') return pool.sort(byScore).slice(0, limit);

  const ranked = [...pool].sort(byScore);
  // Demo stand-in for the emerging pool: small, recent voices still being tested.
  const emerging = pool.filter((b) => b.listen_count < 1000).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const explore = [...pool].sort((a, b) => a.created_at.localeCompare(b.created_at));
  return mixFeed({ ranked, emerging, explore }, limit);
}

export function demoBlurb(id: string, now?: Date): BlurbCard | null {
  return demoBlurbs(now).find((b) => b.id === id) ?? null;
}

export function demoReplies(id: string, now?: Date): BlurbCard[] {
  return demoBlurbs(now)
    .filter((b) => b.parent_id === id)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export function demoProfile(handleOrId: string): Profile | null {
  const h = handleOrId.replace(/^@/, '').toLowerCase();
  const p = DEMO_PROFILES.find((x) => x.handle.toLowerCase() === h || x.id === handleOrId);
  if (!p) return null;
  return { ...p, viewer_follows: (DEMO_FOLLOWING as readonly string[]).includes(p.handle), viewer_is_self: false };
}

export function demoProfileBlurbs(profileId: string, tab: 'blurbs' | 'replies' | 'saved' = 'blurbs', now?: Date): BlurbCard[] {
  if (tab === 'saved') return [];
  return demoBlurbs(now)
    .filter((b) => b.author.id === profileId && !b.is_anonymous)
    .filter((b) => (tab === 'replies' ? b.parent_id !== null : isFeedable(b)))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export function demoSearch(q: string, now?: Date): BlurbCard[] {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [];
  return demoBlurbs(now).filter((b) => {
    const hay = `${b.title ?? ''} ${b.transcript ?? ''} ${b.topic ?? ''} ${(b.tags ?? []).join(' ')}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  });
}

const COMMENT_POOL = [
  'This is exactly what I needed to hear today.',
  'Replying with a voice note later, this got me thinking.',
  'Hard agree.',
  'Played this twice. The second half hits.',
  'Respectfully, I think it is the other way around.',
  'Sending this to my group chat.',
];

export function demoComments(blurbId: string, now: Date = new Date()): Comment[] {
  const seed = parseInt(blurbId.slice(-2), 10) || 1;
  const authors = DEMO_PROFILES.filter((p) => p.handle !== 'poddn');
  return [0, 1, 2].map((i) => {
    const a = authors[(seed + i * 3) % authors.length]!;
    return {
      id: `${blurbId.slice(0, -4)}c${i}${blurbId.slice(-2)}`,
      blurb_id: blurbId,
      body: COMMENT_POOL[(seed + i) % COMMENT_POOL.length]!,
      source: 'app' as const,
      created_at: new Date(now.getTime() - (i + 1) * 7 * 60_000).toISOString(),
      author: { id: a.id, handle: a.handle, display_name: a.display_name, avatar_url: a.avatar_url, is_verified: a.is_verified },
    };
  });
}
