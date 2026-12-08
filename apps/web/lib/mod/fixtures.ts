/**
 * Demo-only moderation fixtures (clearly labelled in the UI). Built from the synthetic demo
 * voices in @poddn/core so audio plays without a backend.
 */
import type { ModLogEntry, ModQueueItem } from '@poddn/core';
import { buildDemoBlurbs, DEMO_PROFILES, demoAudioKey } from '@poddn/core/demo';
import { resolveAudioUrl } from '../audio';
import type { HeldItem, ModUserDetail } from './types';

const ago = (min: number, now: Date) => new Date(now.getTime() - min * 60_000).toISOString();
const id = (n: number) => `0000dead-0000-4000-a000-${String(n).padStart(12, '0')}`;

export function demoModState(now: Date = new Date()) {
  const blurbs = buildDemoBlurbs(now);
  const byHandle = new Map(DEMO_PROFILES.map((p) => [p.handle, p]));
  const author = (handle: string, extra: Partial<NonNullable<ModQueueItem['author']>> = {}) => {
    const p = byHandle.get(handle)!;
    return { id: p.id, handle: p.handle, display_name: p.display_name, strikes: 0, suspended_until: null, banned: false, ...extra };
  };
  const blurb = (suffix: string) => blurbs.find((b) => b.id.endsWith(suffix))!;
  const anon = blurb('08'); // Priya's anonymous post
  const dre = blurb('03');
  const leo = blurb('07');

  const queue: ModQueueItem[] = [
    {
      target_type: 'comment', target_id: id(1), report_ids: [id(101), id(102)], report_count: 2,
      reasons: ['violence', 'harassment'], urgent: true, first_reported_at: ago(52, now),
      details: ['This reads like a threat.', 'He posted my workplace earlier.'],
      author: { id: id(3), handle: 'quiet.storm88', display_name: 'quiet.storm88', strikes: 1, suspended_until: null, banned: false },
      target: { body: 'I know where you work. Keep talking and see what happens.', blurb_id: leo.id, blurb_title: leo.title, created_at: ago(70, now) },
    },
    {
      target_type: 'blurb', target_id: anon.id, report_ids: [id(103)], report_count: 1,
      reasons: ['harassment'], urgent: false, first_reported_at: ago(60 * 5, now),
      details: ['I think this is about my team and it names our manager in the replies.'],
      author: author('priya.k'),
      target: { title: anon.title, transcript: anon.transcript, caption: anon.caption, status: anon.status, is_anonymous: true, has_audio: true, topic: anon.topic, duration_ms: anon.duration_ms },
    },
    {
      target_type: 'blurb', target_id: dre.id, report_ids: [id(104), id(105), id(106)], report_count: 3,
      reasons: ['spam'], urgent: false, first_reported_at: ago(60 * 26, now),
      details: ['Same question posted 5 times in an hour', 'Floods the Questions category'],
      author: author('dre.dadmode'),
      target: { title: dre.title, transcript: dre.transcript, caption: dre.caption, status: dre.status, is_anonymous: false, has_audio: true, topic: dre.topic, duration_ms: dre.duration_ms },
    },
    {
      target_type: 'profile', target_id: id(2), report_ids: [id(107)], report_count: 1,
      reasons: ['impersonation'], urgent: false, first_reported_at: ago(60 * 9, now),
      details: ['Using Tasha Greene’s name and photo.'],
      author: { id: id(2), handle: 'tasha.greene.real', display_name: 'Tasha Greene', strikes: 0, suspended_until: null, banned: false },
      target: { display_name: 'Tasha Greene', bio: 'The REAL Tasha. DM for shoutouts 💸', avatar_url: null },
    },
  ];

  const sofia = blurb('10');
  const held: HeldItem[] = [
    {
      id: sofia.id, title: sofia.title, transcript: sofia.transcript, caption: null, topic: sofia.topic, is_anonymous: false,
      duration_ms: sofia.duration_ms, created_at: ago(18, now), held_reason: 'Borderline score: harassment 0.41',
      moderation: { provider: 'openai', model: 'omni-moderation-latest', flagged: false, top: { harassment: 0.41, hate: 0.02 } },
      author: author('sofi.r'), demo_audio_url: resolveAudioUrl(demoAudioKey(sofia.id)),
    },
    {
      id: leo.id, title: leo.title, transcript: leo.transcript, caption: null, topic: leo.topic, is_anonymous: false,
      duration_ms: leo.duration_ms, created_at: ago(7, now), held_reason: 'Moderation provider unavailable (fail closed)',
      moderation: { error: 'timeout after 3 attempts' },
      author: author('grandpa.leo', { strikes: 1 }), demo_audio_url: resolveAudioUrl(demoAudioKey(leo.id)),
    },
  ];

  const log: ModLogEntry[] = [
    { id: 'demo-3', moderator: null, action: 'auto_hold', target_type: 'blurb', target_id: leo.id, reason: 'Moderation provider unavailable', created_at: ago(7, now) },
    { id: 'demo-2', moderator: { id: 'demo-mod', handle: 'mod.ana' }, action: 'suspend', target_type: 'profile', target_id: id(9), reason: 'Repeated harassment after warning (3 days)', created_at: ago(60 * 30, now) },
    { id: 'demo-1', moderator: null, action: 'auto_remove', target_type: 'comment', target_id: id(8), reason: 'harassment/threatening', created_at: ago(60 * 49, now) },
  ];

  const users = new Map<string, ModUserDetail>();
  for (const p of DEMO_PROFILES) {
    users.set(p.id, {
      profile: { id: p.id, handle: p.handle, display_name: p.display_name, bio: p.bio, avatar_url: null, created_at: p.created_at, follower_count: p.follower_count, blurb_count: p.blurb_count },
      role: 'user',
      strikes: p.handle === 'leo.courtside' ? 1 : 0,
      suspended_until: null,
      banned_at: null,
      blurbs: blurbs.filter((b) => b.author.id === p.id || (b.is_anonymous && p.handle === 'priya.k' && b.id === anon.id))
        .map((b) => ({ id: b.id, title: b.title, status: b.status, is_anonymous: b.is_anonymous, created_at: b.created_at })),
      comments: p.handle === 'leo.courtside' ? [{ id: id(1), body: 'I know where you work. Keep talking and see what happens.', hidden_at: null, created_at: ago(70, now) }] : [],
      reports: queue.filter((q) => q.author?.id === p.id).map((q) => ({ id: q.report_ids[0]!, reason: q.reasons[0]!, target_type: q.target_type, status: 'open', created_at: q.first_reported_at })),
      actions: p.handle === 'leo.courtside'
        ? [{ id: 'demo-0', moderator: { id: 'demo-mod', handle: 'mod.ana' }, action: 'warn', target_type: 'profile', target_id: p.id, reason: 'Insulting replies', created_at: ago(60 * 24 * 6, now) }]
        : [],
    });
  }
  users.set(id(2), {
    profile: { id: id(2), handle: 'tasha.greene.real', display_name: 'Tasha Greene', bio: 'The REAL Tasha. DM for shoutouts 💸', avatar_url: null, created_at: ago(60 * 30, now), follower_count: 4, blurb_count: 0 },
    role: 'user', strikes: 0, suspended_until: null, banned_at: null, blurbs: [], comments: [], reports: [], actions: [],
  });

  const audio = new Map<string, string>();
  for (const b of blurbs) audio.set(b.id, resolveAudioUrl(demoAudioKey(b.id))!);

  return { queue, held, log, users, audio };
}
