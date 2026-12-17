/**
 * Demo mode: a complete in-memory backend seeded from @poddn/core/demo. Every feature works
 * (feeds, likes, follows, recording + posting, replies, comments, notifications, device
 * pairing) so the app can be explored and tested with no Supabase project.
 */
import {
  type AppNotification, type BlurbCard, type Comment, type FeedRequest, type Profile, type SearchResults,
  TOPICS, baseScore, handleFormatProblem, kindForDuration, normalizeHandle, matchTopic, mixFeed, normalizePeaks, resamplePeaks, synthesizeSegments,
  topicAffinity, trendingScore, WAVEFORM_BARS,
} from '@poddn/core';
import { buildDemoBlurbs, DEMO_BLURB_SEEDS, DEMO_PROFILES } from '@poddn/core/demo';
import { ageOn, cleanTags, DEFAULT_EMAIL_PREFS, DEFAULT_PUSH_PREFS, MIN_AGE, type BlockedEntry } from '@poddn/core';
import * as Crypto from 'expo-crypto';
import type { LinkedDevice, PoddnApi, ProfilePatch, ProfileTab, PublishInput, ServerSettings } from './types';

const ME_ID = '00000000-0000-4000-8000-0000000000ff';
const wait = (ms = 120) => new Promise((r) => setTimeout(r, ms));

interface State {
  me: Profile | null;
  onboarded: boolean;
  profiles: Map<string, Profile>;
  blurbs: Map<string, BlurbCard>;
  order: string[];
  likes: Set<string>;
  saves: Set<string>;
  follows: Set<string>;
  completed: Map<string, number>; // blurbId → completions by me
  comments: Map<string, Comment[]>;
  notifications: AppNotification[];
  devices: LinkedDevice[];
  listeners: Set<(p: Profile | null) => void>;
  blocked: Map<string, string>; // profile id → blocked at
  anonBlocks: Map<string, { author: string; created_at: string }>; // block id → real author handle
  reports: Set<string>;
  settings: ServerSettings;
}

function seed(): State {
  const me: Profile = {
    id: ME_ID, handle: 'you', display_name: 'You', bio: 'Trying Poddn in demo mode.', avatar_url: null,
    is_verified: false, follower_count: 3, following_count: 2, blurb_count: 0, topics: ['technology', 'relationships'],
    created_at: new Date().toISOString(),
  };
  const blurbs = buildDemoBlurbs();
  const profiles = new Map(DEMO_PROFILES.map((p) => [p.id, { ...p }]));
  profiles.set(me.id, me);
  const follows = new Set([DEMO_PROFILES[1]!.id, DEMO_PROFILES[3]!.id]); // Maya + Sofía
  const byId = new Map(blurbs.map((b) => [b.id, b]));
  for (const b of byId.values()) {
    if (b.author.id && follows.has(b.author.id)) b.viewer = { ...b.viewer, following: true };
  }
  const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  const actor = (i: number) => {
    const p = DEMO_PROFILES[i]!;
    return { id: p.id, handle: p.handle, display_name: p.display_name, avatar_url: null, is_verified: p.is_verified };
  };
  const firstComments: Comment[] = [
    { id: 'c1', blurb_id: blurbs[1]!.id, body: 'Trying this tomorrow morning. Wish me luck.', source: 'app', created_at: ago(1), author: actor(4) },
    { id: 'c2', blurb_id: blurbs[1]!.id, body: '“Both of them yours” is genius. Saving this.', source: 'alexa', created_at: ago(2), author: actor(6) },
  ];
  return {
    me, onboarded: true, profiles, blurbs: byId, order: blurbs.map((b) => b.id),
    likes: new Set(), saves: new Set(), follows, completed: new Map(),
    comments: new Map([[blurbs[1]!.id, firstComments]]),
    notifications: [
      { id: 'n1', type: 'duet', created_at: ago(1), read_at: null, actor: actor(4), blurb: { id: blurbs[8]!.id, title: blurbs[8]!.title } },
      { id: 'n2', type: 'follow', created_at: ago(14), read_at: null, actor: actor(2), blurb: null },
      { id: 'n3', type: 'like', created_at: ago(55), read_at: null, actor: actor(5), blurb: { id: blurbs[1]!.id, title: blurbs[1]!.title } },
      { id: 'n4', type: 'comment', created_at: ago(180), read_at: ago(170), actor: actor(6), blurb: { id: blurbs[1]!.id, title: blurbs[1]!.title } },
      { id: 'n5', type: 'reply', created_at: ago(400), read_at: ago(390), actor: actor(3), blurb: { id: blurbs[9]!.id, title: blurbs[9]!.title } },
    ],
    devices: [],
    listeners: new Set(),
    blocked: new Map(),
    anonBlocks: new Map(),
    reports: new Set(),
    settings: { push: { ...DEFAULT_PUSH_PREFS }, email: { ...DEFAULT_EMAIL_PREFS } },
  };
}

let state = seed();

/** Real author of every demo blurb (anonymous ones are masked on the card). */
const REAL_AUTHOR = new Map(DEMO_BLURB_SEEDS.map((s) => [s.id, s.author]));

/** Mirrors the server's block rules: profile blocks hide named posts, anonymous blocks hide only anonymous posts. */
function hiddenByBlocks(b: BlurbCard): boolean {
  if (b.is_anonymous) {
    const real = REAL_AUTHOR.get(b.id);
    return !!real && [...state.anonBlocks.values()].some((x) => x.author === real);
  }
  return !!b.author.id && state.blocked.has(b.author.id);
}

function withViewer(b: BlurbCard): BlurbCard {
  return {
    ...b,
    viewer: {
      liked: state.likes.has(b.id),
      saved: state.saves.has(b.id),
      following: !!b.author.id && state.follows.has(b.author.id),
      is_author: b.author.id === ME_ID || (b.is_anonymous && b.viewer.is_author),
    },
  };
}

function statsOf(b: BlurbCard) {
  return {
    listens: b.listen_count, completions: Math.round(b.listen_count * 0.72), replays: Math.round(b.listen_count * 0.05),
    likes: b.like_count, saves: b.save_count, shares: b.share_count, voiceReplies: b.reply_count, followsFrom: 0,
  };
}

function ageHours(b: BlurbCard) {
  return (Date.now() - new Date(b.created_at).getTime()) / 3_600_000;
}

function feedFor(req: FeedRequest): BlurbCard[] {
  const exclude = new Set(req.exclude ?? []);
  const limit = req.limit ?? 10;
  const all = [...state.blurbs.values()].filter(
    (b) => b.status === 'ready' && (!b.parent_id || b.is_duet) && !exclude.has(b.id) && !hiddenByBlocks(b),
  );
  if (req.mode === 'following') {
    return all
      .filter((b) => !b.is_anonymous && b.author.id && state.follows.has(b.author.id))
      .sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at))
      .slice(0, limit)
      .map(withViewer);
  }
  if (req.mode === 'trending') {
    return all
      .filter((b) => !req.topic || b.topic === req.topic)
      .sort((a, b) => trendingScore({ listens: b.listen_count, likes: b.like_count, shares: b.share_count, replies: b.reply_count })
        - trendingScore({ listens: a.listen_count, likes: a.like_count, shares: a.share_count, replies: a.reply_count }))
      .slice(0, limit)
      .map(withViewer);
  }
  const affinity = topicAffinity(Object.fromEntries((state.me?.topics ?? []).map((t) => [t, 1])));
  // Like the live feed, pods you've heard (or posted) aren't dropped: they go to the back.
  const inTopic = all.filter((b) => !req.topic || b.topic === req.topic);
  const isBack = (b: BlurbCard) => b.author.id === ME_ID || b.viewer.is_author || state.completed.has(b.id);
  const cand = inTopic.filter((b) => !isBack(b));
  const personal = (b: BlurbCard) =>
    baseScore(statsOf(b), ageHours(b), b.kind) * (1 + (affinity[b.topic ?? ''] ?? 0)) * (b.viewer.following ? 1.15 : 1);
  const back = inTopic.filter(isBack).sort((a, b) => personal(b) - personal(a));
  const ranked = [...cand].sort((a, b) => personal(b) - personal(a));
  const emerging = cand.filter((b) => b.listen_count < 100);
  const explore = cand.filter((b) => !affinity[b.topic ?? '']).sort((a, b) => personal(b) - personal(a));
  // The welcome blurb always opens the demo feed.
  const first = cand.find((b) => b.author.handle === 'poddn');
  const mixed = mixFeed({ ranked: first ? [first, ...ranked] : ranked, emerging, explore }, limit);
  return [...mixed, ...back].slice(0, limit).map(withViewer);
}

function emit() {
  for (const l of state.listeners) l(state.me);
}

export function createDemoApi(): PoddnApi {
  return {
    mode: 'demo',

    async currentProfile() {
      return state.me;
    },
    onAuthChange(cb) {
      state.listeners.add(cb);
      return () => state.listeners.delete(cb);
    },
    async sendCode() {
      await wait(400);
    },
    async signInProviders() {
      return state.me ? ['email'] : [];
    },
    async signInWithIdToken() {
      throw new Error('Apple and Google sign-in need a live server. Use the email code in demo mode.');
    },
    async signInWithPassword(email, password) {
      if (!password) throw new Error('Enter your password.');
      return this.verifyCode(email, '000000');
    },
    async verifyCode(email, code) {
      await wait(400);
      if (!/^\d{6}$/.test(code)) throw new Error('Enter the 6-digit code (any 6 digits work in demo mode).');
      const handle = email.split('@')[0]!.replace(/[^a-z0-9_.]/gi, '').slice(0, 18) || 'you';
      state.me = { ...(state.profiles.get(ME_ID) as Profile), handle, display_name: handle };
      state.profiles.set(ME_ID, state.me);
      state.onboarded = false;
      emit();
      return state.me;
    },
    async signOut() {
      state.me = null;
      emit();
    },
    async updateProfile(patch: ProfilePatch) {
      await wait();
      if (!state.me) throw new Error('Sign in first.');
      const { onboarded, ...rest } = patch;
      if (rest.handle !== undefined) {
        rest.handle = normalizeHandle(rest.handle);
        const problem = handleFormatProblem(rest.handle)
          ?? ([...state.profiles.values()].some((p) => p.handle === rest.handle && p.id !== ME_ID) ? 'That username is taken.' : null);
        if (problem) throw new Error(problem);
      }
      state.me = { ...state.me, ...rest };
      state.profiles.set(ME_ID, state.me);
      if (onboarded) state.onboarded = true;
      emit();
      return state.me;
    },
    async isOnboarded() {
      return state.onboarded;
    },
    async checkHandle(input) {
      await wait(250);
      const handle = normalizeHandle(input);
      const problem = handleFormatProblem(handle)
        ?? ([...state.profiles.values()].some((p) => p.handle === handle && p.id !== ME_ID) ? 'That username is taken.' : null);
      if (!problem) return { handle, available: true, reason: null, suggestions: [] };
      const base = handle.replace(/^[._]+|[._]+$/g, '').slice(0, 18) || 'voice';
      const taken = new Set([...state.profiles.values()].map((p) => p.handle));
      const suggestions = [`${base}.voice`, `${base}_talks`, `its${base}`, `${base}${10 + Math.floor(Math.random() * 89)}`]
        .filter((s) => !handleFormatProblem(s) && !taken.has(s))
        .slice(0, 3);
      return { handle, available: false, reason: problem, suggestions };
    },
    async uploadAvatar(localUri) {
      await wait(400);
      return localUri;
    },

    async getFeed(req) {
      await wait();
      return feedFor(req);
    },
    async getBlurb(id) {
      const b = state.blurbs.get(id);
      return b && b.status !== 'removed' ? withViewer(b) : null;
    },
    async getReplies(id) {
      await wait();
      return [...state.blurbs.values()]
        .filter((b) => b.parent_id === id && b.status === 'ready' && !hiddenByBlocks(b))
        .sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at))
        .map(withViewer);
    },
    async getProfile(handleOrId) {
      const p = [...state.profiles.values()].find((x) => x.id === handleOrId || x.handle === handleOrId);
      if (!p) return null;
      return { ...p, viewer_follows: state.follows.has(p.id), viewer_is_self: p.id === ME_ID };
    },
    async getProfileBlurbs(profileId, tab: ProfileTab) {
      await wait();
      const all = [...state.blurbs.values()].map(withViewer);
      if (tab === 'saved') return profileId === ME_ID ? all.filter((b) => state.saves.has(b.id)) : [];
      const mine = state.order
        .map((id) => state.blurbs.get(id)!)
        .filter((b) => {
          const authorIsProfile = b.author.id === profileId || (b.is_anonymous && b.viewer.is_author && profileId === ME_ID);
          if (!authorIsProfile) return false;
          if (b.is_anonymous && profileId !== ME_ID) return false;
          return tab === 'replies' ? !!b.parent_id : !b.parent_id || b.is_duet;
        })
        .map(withViewer);
      return mine.sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
    },
    async search(query): Promise<SearchResults> {
      await wait();
      const q = query.trim().toLowerCase();
      if (!q) return { blurbs: [], profiles: [], topics: [] };
      const words = q.split(/\s+/);
      return {
        blurbs: [...state.blurbs.values()]
          .filter((b) => b.status === 'ready' && !hiddenByBlocks(b) && words.every((w) => `${b.title} ${b.transcript} ${b.caption ?? ''}`.toLowerCase().includes(w)))
          .map(withViewer),
        profiles: [...state.profiles.values()].filter((p) => p.handle.includes(q) || p.display_name.toLowerCase().includes(q)),
        topics: TOPICS.filter((t) => t.name.toLowerCase().includes(q) || t.aliases.some((a) => a.includes(q))).map((t) => ({ slug: t.slug, name: t.name })),
      };
    },
    async getComments(blurbId) {
      await wait();
      return (state.comments.get(blurbId) ?? [])
        .filter((c) => !c.author.id || !state.blocked.has(c.author.id))
        .sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
    },
    async getNotifications() {
      await wait();
      return state.notifications;
    },
    async markNotificationsRead() {
      const now = new Date().toISOString();
      state.notifications = state.notifications.map((n) => ({ ...n, read_at: n.read_at ?? now }));
    },

    async setLike(blurbId, on) {
      const b = state.blurbs.get(blurbId);
      if (!b || on === state.likes.has(blurbId)) return;
      if (on) state.likes.add(blurbId);
      else state.likes.delete(blurbId);
      b.like_count += on ? 1 : -1;
    },
    async setSave(blurbId, on) {
      const b = state.blurbs.get(blurbId);
      if (!b || on === state.saves.has(blurbId)) return;
      if (on) state.saves.add(blurbId);
      else state.saves.delete(blurbId);
      b.save_count += on ? 1 : -1;
    },
    async setFollow(profileId, on) {
      if (on === state.follows.has(profileId)) return;
      if (on) state.follows.add(profileId);
      else state.follows.delete(profileId);
      const p = state.profiles.get(profileId);
      if (p) p.follower_count += on ? 1 : -1;
      if (state.me) state.me.following_count += on ? 1 : -1;
    },
    async addComment(blurbId, body) {
      const me = state.me;
      if (!me) throw new Error('Sign in to comment.');
      const c: Comment = {
        id: Crypto.randomUUID(), blurb_id: blurbId, body, source: 'app', created_at: new Date().toISOString(),
        author: { id: me.id, handle: me.handle, display_name: me.display_name, avatar_url: null, is_verified: false },
      };
      state.comments.set(blurbId, [c, ...(state.comments.get(blurbId) ?? [])]);
      const b = state.blurbs.get(blurbId);
      if (b) b.comment_count += 1;
      return c;
    },
    async recordListen(ev) {
      const b = state.blurbs.get(ev.blurb_id);
      if (!b) return;
      b.listen_count += 1;
      if (ev.completed) state.completed.set(b.id, (state.completed.get(b.id) ?? 0) + 1);
    },
    async recordRead() {
      // A silent read isn't a listen: the demo's listen counts stay as they are.
    },
    async recordShare(blurbId) {
      const b = state.blurbs.get(blurbId);
      if (b) b.share_count += 1;
    },
    async podVideo() {
      return { status: 'unavailable' as const };
    },
    async publish(input: PublishInput) {
      await wait(700);
      const me = state.me;
      if (!me) throw new Error('Sign in to post.');
      const id = input.id;
      const existing = state.blurbs.get(id);
      if (existing) return withViewer(existing); // idempotent retry
      const parent = input.parentId ? state.blurbs.get(input.parentId) : undefined;
      const caption = input.caption?.trim() || null;
      const topic = input.topic ?? (caption ? matchTopic(caption.split(/\s+/)[0] ?? '')?.slug : undefined) ?? null;
      const waveform = normalizePeaks(resamplePeaks(input.levels.length ? input.levels : [0.3], WAVEFORM_BARS));
      const transcript = caption ?? 'Transcripts are generated by the Poddn worker once a backend is connected.';
      const blurb: BlurbCard = {
        id, kind: kindForDuration(input.durationMs), status: 'ready', duration_ms: Math.round(input.durationMs),
        audio_url: input.localUri, waveform, title: caption ?? (parent ? `Reply to @${parent.author.handle}` : 'My first pod'),
        caption, transcript, transcript_segments: synthesizeSegments(transcript, input.durationMs), topic, tags: cleanTags(input.tags),
        is_anonymous: !!input.isAnonymous, is_duet: !!input.isDuet && !!parent, parent_id: parent?.id ?? null,
        root_id: parent ? parent.root_id ?? parent.id : null, created_at: new Date().toISOString(),
        listen_count: 0, like_count: 0, reply_count: 0, comment_count: 0, share_count: 0, save_count: 0,
        author: input.isAnonymous
          ? { id: null, handle: 'anonymous', display_name: 'Anonymous', avatar_url: null, is_verified: false }
          : { id: me.id, handle: me.handle, display_name: me.display_name, avatar_url: null, is_verified: false },
        parent: parent ? { id: parent.id, title: parent.title, author_handle: parent.author.handle } : null,
        viewer: { liked: false, saved: false, following: false, is_author: true },
      };
      state.blurbs.set(id, blurb);
      state.order.unshift(id);
      if (parent) parent.reply_count += 1;
      if (!input.isAnonymous) me.blurb_count += 1;
      return blurb;
    },
    async getAnonymousStatus() {
      return { allowed: true, remaining_today: 3 };
    },
    async deleteBlurb(id) {
      const b = state.blurbs.get(id);
      if (b && (b.author.id === ME_ID || b.viewer.is_author)) b.status = 'removed';
    },
    async report(target, targetId) {
      await wait();
      const key = `${target}:${targetId}`;
      const duplicate = state.reports.has(key);
      state.reports.add(key);
      return { ok: true, duplicate };
    },
    async blockUser(profileId) {
      state.follows.delete(profileId);
      state.blocked.set(profileId, new Date().toISOString());
    },
    async blockAnonymousAuthor(blurbId) {
      const author = REAL_AUTHOR.get(blurbId) ?? `posted:${blurbId}`;
      state.anonBlocks.set(Crypto.randomUUID(), { author, created_at: new Date().toISOString() });
    },
    async getBlocked(): Promise<BlockedEntry[]> {
      const named: BlockedEntry[] = [...state.blocked.entries()].map(([id, at]) => {
        const p = state.profiles.get(id);
        return {
          id, kind: 'profile', created_at: at,
          profile: p ? { id: p.id, handle: p.handle, display_name: p.display_name, avatar_url: p.avatar_url, is_verified: p.is_verified } : null,
        };
      });
      const anon: BlockedEntry[] = [...state.anonBlocks.entries()].map(([id, x]) => ({ id, kind: 'anonymous', profile: null, created_at: x.created_at }));
      return [...named, ...anon].sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
    },
    async unblock(kind, id) {
      if (kind === 'profile') state.blocked.delete(id);
      else state.anonBlocks.delete(id);
    },
    async deleteComment(commentId) {
      // Mirrors delete_comment: the comment's author or the pod's author may delete it.
      for (const [blurbId, list] of state.comments) {
        const c = list.find((x) => x.id === commentId);
        if (!c) continue;
        const b = state.blurbs.get(blurbId);
        const podAuthor = !!b && (b.author.id === ME_ID || b.viewer.is_author);
        if (!state.me || (c.author.id !== ME_ID && !podAuthor)) break;
        state.comments.set(blurbId, list.filter((x) => x.id !== commentId));
        if (b) b.comment_count = Math.max(0, b.comment_count - 1);
        return;
      }
      throw new Error('You can’t delete that comment.');
    },
    async track() {},
    async completeOnboarding(input) {
      await wait(300);
      if (!state.me) throw new Error('Sign in first.');
      if (ageOn(input.birthdate) < MIN_AGE) throw new Error(`You need to be ${MIN_AGE} or older to use Poddn.`);
      const handle = normalizeHandle(input.handle);
      const problem = handleFormatProblem(handle)
        ?? ([...state.profiles.values()].some((p) => p.handle === handle && p.id !== ME_ID) ? 'That username is taken.' : null);
      if (problem) throw new Error(problem);
      state.me = { ...state.me, handle, display_name: input.display_name.trim() || handle, topics: input.topics };
      state.profiles.set(ME_ID, state.me);
      state.onboarded = true;
      emit();
      return state.me;
    },
    async deleteAccount() {
      await wait(500);
      resetDemoState();
      state.me = null;
      emit();
    },
    async exportData() {
      const me = state.me;
      return {
        exported_at: new Date().toISOString(),
        profile: me,
        settings: state.settings,
        blurbs: [...state.blurbs.values()].filter((b) => b.viewer.is_author || b.author.id === ME_ID),
        comments: [...state.comments.values()].flat().filter((c) => c.author.id === ME_ID),
        likes: [...state.likes],
        saves: [...state.saves],
        follows: [...state.follows],
        devices: state.devices,
      };
    },
    async getSettings() {
      return state.settings;
    },
    async updateSettings(patch) {
      state.settings = {
        ...state.settings, ...patch,
        push: { ...state.settings.push, ...(patch.push ?? {}) },
        email: { ...state.settings.email, ...(patch.email ?? {}) },
      };
      return state.settings;
    },
    async sendTestPush() {
      return { app_devices: 0, browsers: 0 };
    },
    async isWwtbMember() {
      return false;
    },

    async claimDeviceCode(code) {
      await wait(500);
      const digits = code.replace(/\D/g, '');
      if (digits.length !== 6) return { ok: false, error: 'Codes are 6 digits.' };
      const kinds = ['alexa', 'glasses', 'vr'] as const;
      const kind = kinds[Number(digits[0]) % 3]!;
      const label = kind === 'alexa' ? 'Echo (demo)' : kind === 'glasses' ? 'Smart glasses (demo)' : 'Quest browser (demo)';
      state.devices.unshift({ id: Crypto.randomUUID(), device_kind: kind, device_label: label, created_at: new Date().toISOString(), last_used_at: null });
      return { ok: true, device_kind: kind, device_label: label };
    },
    async listDevices() {
      return state.devices;
    },
    async revokeDevice(id) {
      state.devices = state.devices.filter((d) => d.id !== id);
    },

    watchBlurb() {
      return () => {};
    },
    async registerPushToken() {},
    async unregisterPushToken() {},
  };
}

/** Test helper: reset demo state. */
export function resetDemoState() {
  // Keep auth subscribers (the session provider): they'd otherwise never hear about sign-in again.
  const listeners = state.listeners;
  state = seed();
  state.listeners = listeners;
}
