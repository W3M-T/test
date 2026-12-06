/** Fixture data shaped exactly like the admin RPCs return it (used by unit tests and the UI check). */
import type { AdminEvent, AppEvents, ContentData, Overview, PersonDetail, PersonRow } from '../lib/admin/types';

const DAYS = Array.from({ length: 30 }, (_, i) => {
  const d = new Date(Date.UTC(2026, 10, 6 + i));
  return d.toISOString().slice(0, 10);
});

export const ANON_AUTHOR_HANDLE = 'secret_anon_author';

export function overviewFixture(): Overview {
  return {
    tz: 'America/Chicago', days: 30, from: DAYS[0]!, today: DAYS[29]!, generated_at: '2026-12-05T22:00:00Z',
    totals: { members: 1284, confirmed: 1201, onboarded: 1100, staff: 2, suspended: 1, banned: 0, deleted: 3 },
    content: { pods: 420, live: 400, anonymous: 37, replies: 55, held: 2, processing: 1, failed: 3, removed: 4, minutes: 610.5 },
    engagement: { listens: 9800, listen_minutes: 4200.2, anonymous_listens: 2100, likes: 1500, comments: 300, follows: 800, shares: 120, saves: 260 },
    kpis: { signups: 310, signups_prev: 250, active: 640, active_prev: 700, pods: 150, pods_prev: 150, listens: 5400, listens_prev: 0, signups_today: 12, dau: 120, wau: 400, mau: 640 },
    series: DAYS.map((day, i) => ({
      day, signups: (i * 7) % 19, confirmed: (i * 5) % 17, onboarded: (i * 3) % 13, active: 40 + ((i * 11) % 60),
      pods: 3 + (i % 6), pods_anonymous: i % 2, listens: 120 + ((i * 37) % 200), listen_minutes: 50 + i, listens_anonymous: 20 + (i % 9),
      likes: i % 8, comments: i % 3, follows: i % 4, shares: i % 2, saves: i % 5,
    })),
    activation: { signed_up: 1284, confirmed: 1201, profile: 1100, listened: 900, engaged: 500, posted: 210, returned: 700 },
    cohorts: [
      { week: '2026-10-12', size: 0, retained: [0, 0, 0, 0, 0, 0, 0] },
      { week: '2026-10-19', size: 40, retained: [30, 22, 18, 15, 12, 10, null] },
      { week: '2026-11-30', size: 80, retained: [null, null, null, null, null, null, null] },
    ],
    breakdowns: {
      categories: [{ key: 'venting', n: 60 }, { key: 'tips', n: 50 }, { key: 'none', n: 3 }],
      tags: [{ key: 'newborns', n: 40 }, { key: 'toddlers', n: 31 }],
      member_tags: [{ key: 'moms', n: 600 }, { key: 'dads', n: 300 }],
      listen_sources: [{ key: 'feed', n: 4000 }, { key: 'share', n: 900 }],
      share_channels: [{ key: 'copy_link', n: 70 }],
      devices: [{ key: 'alexa', n: 4 }],
    },
    health: {
      jobs: [
        { type: 'process_blurb', queued: 3, running: 2, failed_24h: 1, done_24h: 140, oldest_queued_minutes: 12 },
        { type: 'render_video', queued: 9, running: 2, failed_24h: 0, done_24h: 130, oldest_queued_minutes: 4 },
      ],
      job_errors: [{ type: 'process_blurb', at: '2026-12-05T20:00:00Z', error: 'ffmpeg exited with code 1' }],
      pods_stuck: 0, pods_held: 2, pods_failed_7d: 3, reports_open: 4, reports_oldest_hours: 30.5,
      video_ready: 380, video_of: 400, ai_today_usd: 0.41, ai_period_usd: 11.23,
      ai_by_kind: [{ provider: 'openai', kind: 'transcribe', calls: 400, usd: 9.1 }],
      auth_attempts_24h: [{ key: 'signup', n: 44 }, { key: 'login', n: 210 }],
    },
  };
}

export function appEventsFixture(): AppEvents {
  return {
    totals: [{ name: 'app_open', n: 900, people: 300 }, { name: 'record_start', n: 220, people: 140 }],
    daily: DAYS.flatMap((day, i) => [{ day, name: 'app_open', n: 30, people: 10 + (i % 7) }, { day, name: 'record_start', n: 7 + (i % 3), people: 5 }]),
  };
}

export function contentFixture(): ContentData {
  return {
    days: 30,
    top: [
      { id: 'b1', title: 'Night feeds at 3am', topic: 'venting', tags: ['newborns'], status: 'ready', is_anonymous: false, created_at: '2026-12-01T10:00:00Z', duration_ms: 95_000, author: 'maya', period_listens: 120, period_completed: 80, period_minutes: 140.5, likes: 30, comments: 4, shares: 2, saves: 6 },
      { id: 'b2', title: 'Something hard to say', topic: 'venting', tags: [], status: 'ready', is_anonymous: true, created_at: '2026-12-02T10:00:00Z', duration_ms: 60_000, author: null, period_listens: 90, period_completed: 40, period_minutes: 70, likes: 22, comments: 2, shares: 0, saves: 1 },
    ],
    recent: [
      { id: 'b3', title: null, topic: 'tips', tags: [], status: 'held', is_anonymous: false, created_at: '2026-12-05T09:00:00Z', published_at: null, duration_ms: 30_000, author: 'sam', listens: 0, likes: 0, comments: 0, held_reason: 'Possible child identifying details', processing_error: null, has_video: false },
      { id: 'b2', title: 'Something hard to say', topic: 'venting', tags: [], status: 'ready', is_anonymous: true, created_at: '2026-12-02T10:00:00Z', published_at: '2026-12-02T10:01:00Z', duration_ms: 60_000, author: null, listens: 90, likes: 22, comments: 2, held_reason: null, processing_error: null, has_video: true },
    ],
    creators: [{ id: 'p1', handle: 'maya', display_name: 'Maya', avatar_url: null, pods: 12, listens: 900, likes: 120, comments: 30 }],
    status: { ready: 400, held: 2, processing: 1, failed: 3, removed: 4 },
  };
}

export function eventsFixture(): AdminEvent[] {
  const base = { user_id: 'p1', handle: 'maya', display_name: 'Maya', avatar_url: null };
  return [
    { ...base, at: '2026-12-05T21:00:00Z', kind: 'posted', detail: { blurb_id: 'b1', title: 'Night feeds at 3am', status: 'ready', reply: false } },
    { ...base, at: '2026-12-05T20:00:00Z', kind: 'commented', detail: { blurb_id: 'b9', title: 'Potty training', text: 'This worked for us too!', hidden: false } },
    { ...base, at: '2026-12-05T19:00:00Z', kind: 'blocked_anonymous', detail: {} },
    { ...base, at: '2026-12-05T18:00:00Z', kind: 'followed', detail: { profile_id: 'p2', handle: 'sam' } },
    { ...base, at: '2026-12-01T18:00:00Z', kind: 'joined', detail: {} },
  ];
}

export function peopleFixture(): { total: number; rows: PersonRow[] } {
  return {
    total: 2,
    rows: [
      { id: 'p1', email: 'maya@example.com', joined: '2026-12-01T18:00:00Z', email_confirmed_at: '2026-12-01T18:05:00Z', last_sign_in_at: '2026-12-05T18:00:00Z', handle: 'maya', display_name: 'Maya', avatar_url: null, role: 'user', topics: ['moms', 'newborns'], onboarded_at: '2026-12-01T18:10:00Z', follower_count: 40, following_count: 12, strikes: 0, status: 'active', last_active: '2026-12-05T21:00:00Z', pods: 12, listens: 300, likes: 50, comments: 9 },
      { id: 'p2', email: 'sam@example.com', joined: '2026-12-03T18:00:00Z', email_confirmed_at: null, last_sign_in_at: null, handle: null, display_name: null, avatar_url: null, role: 'admin', topics: [], onboarded_at: null, follower_count: 0, following_count: 0, strikes: 0, status: 'unconfirmed', last_active: '2026-12-03T18:00:00Z', pods: 0, listens: 0, likes: 0, comments: 0 },
    ],
  };
}

export function personFixture(): PersonDetail {
  return {
    account: {
      id: 'p1', email: 'maya@example.com', joined: '2026-12-01T18:00:00Z', confirmed_at: '2026-12-01T18:05:00Z', last_sign_in_at: '2026-12-05T18:00:00Z',
      last_active: '2026-12-05T21:00:00Z', handle: 'maya', display_name: 'Maya', avatar_url: null, bio: 'Mom of two.', role: 'user', tags: ['moms'],
      onboarded_at: '2026-12-01T18:10:00Z', strikes: 0, suspended_until: null, banned_at: null, deleted_at: null, status: 'active', followers: 40, following: 12,
      previous_handles: ['maya_k'],
    },
    stats: { pods: 12, pods_live: 11, pods_removed: 1, listens_received: 900, likes_received: 120, listens: 300, listen_minutes: 210.5, completed: 180, likes: 50, comments: 9, saves: 7, shares: 3, reports_made: 1, blocks: 2 },
    daily: DAYS.map((day, i) => ({ day, n: i % 4 })),
    app_events: [{ name: 'app_open', n: 40, last: '2026-12-05T21:00:00Z' }],
    devices: [{ device: 'alexa', label: 'Kitchen Echo', linked_at: '2026-12-02T10:00:00Z' }],
    sessions: [{ user_agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', started: '2026-12-01T18:00:00Z', seen: '2026-12-05T21:00:00Z' }],
    pods: [{ id: 'b1', title: 'Night feeds at 3am', status: 'ready', topic: 'venting', created_at: '2026-12-01T10:00:00Z', listens: 120, likes: 30, comments: 4 }],
    timeline: eventsFixture(),
  };
}
