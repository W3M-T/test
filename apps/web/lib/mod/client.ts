/**
 * Moderator console data access. `createModApi` talks to the documented RPCs as the signed-in
 * moderator; `demoModApi` serves an in-memory, clearly-labelled fixture queue so the console
 * can be explored (and screenshotted) without a backend.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ModLogEntry, ModQueueItem } from '@poddn/core';
import { modActArgs, type ModActInput } from './actions';
import { demoModState } from './fixtures';
import type { HeldItem, ModUserDetail } from './types';

export interface ModApi {
  readonly demo: boolean;
  amIModerator(): Promise<boolean>;
  queue(limit?: number): Promise<ModQueueItem[]>;
  held(limit?: number): Promise<HeldItem[]>;
  log(limit?: number): Promise<ModLogEntry[]>;
  user(profileId: string): Promise<ModUserDetail | null>;
  act(input: ModActInput): Promise<void>;
  /** A short-lived playable URL for a blurb's audio (quarantine first, then public). */
  audioUrl(blurbId: string): Promise<string | null>;
}

function rows<T>(data: unknown): T[] {
  if (Array.isArray(data)) return data as T[];
  return [];
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {});
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/**
 * mod_held() returns `{ target_type, target_id, held_reason, created_at, author, target: {…blurb} }`
 * (supabase/migrations/20261203000002_safety_functions.sql). Flatten it to the console's HeldItem.
 * Already-flat rows (demo fixtures) pass through untouched.
 */
export function normalizeHeld(raw: unknown): HeldItem {
  const r = obj(raw);
  if (!('target' in r)) return r as unknown as HeldItem;
  const t = obj(r.target);
  return {
    id: str(r.target_id) ?? str(t.id) ?? '',
    title: str(t.title),
    transcript: str(t.transcript),
    caption: str(t.caption),
    topic: str(t.topic),
    is_anonymous: t.is_anonymous === true,
    duration_ms: typeof t.duration_ms === 'number' ? t.duration_ms : 0,
    created_at: str(r.created_at) ?? str(t.created_at) ?? new Date(0).toISOString(),
    moderation: t.moderation && typeof t.moderation === 'object' ? (t.moderation as Json) : null,
    held_reason: str(r.held_reason) ?? str(t.held_reason),
    author: (r.author ?? null) as HeldItem['author'],
  };
}

/**
 * mod_user() returns `{ profile: {…, strikes, suspended_until, banned, role, bio, website, socials, avatar_url},
 * blurbs, comments, reports_against, actions[{moderator_id}] }`. Map it to ModUserDetail.
 */
export function normalizeUser(raw: unknown): ModUserDetail | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = obj(raw);
  const p = obj(r.profile);
  if (!p.id) return null;
  return {
    profile: {
      id: String(p.id),
      handle: str(p.handle) ?? '',
      display_name: str(p.display_name) ?? '',
      bio: str(p.bio),
      website: str(p.website),
      socials: p.socials && typeof p.socials === 'object' ? obj(p.socials) : null,
      avatar_url: str(p.avatar_url),
      created_at: str(p.created_at) ?? new Date(0).toISOString(),
      follower_count: typeof p.follower_count === 'number' ? p.follower_count : undefined,
      blurb_count: typeof p.blurb_count === 'number' ? p.blurb_count : undefined,
    },
    role: str(r.role) ?? str(p.role) ?? undefined,
    strikes: typeof r.strikes === 'number' ? r.strikes : typeof p.strikes === 'number' ? p.strikes : undefined,
    suspended_until: str(r.suspended_until) ?? str(p.suspended_until),
    banned_at: str(r.banned_at) ?? (p.banned === true ? str(p.banned_at) ?? new Date().toISOString() : null),
    blurbs: rows<NonNullable<ModUserDetail['blurbs']>[number]>(r.blurbs),
    comments: rows<NonNullable<ModUserDetail['comments']>[number]>(r.comments),
    reports: rows<NonNullable<ModUserDetail['reports']>[number]>(r.reports ?? r.reports_against),
    actions: rows<Json>(r.actions).map((a) => ({
      id: String(a.id),
      moderator: a.moderator !== undefined
        ? (a.moderator as ModLogEntry['moderator'])
        : a.moderator_id ? { id: String(a.moderator_id), handle: 'moderator' } : null,
      action: a.action as ModLogEntry['action'],
      target_type: a.target_type as ModLogEntry['target_type'],
      target_id: String(a.target_id),
      reason: str(a.reason),
      created_at: str(a.created_at) ?? new Date(0).toISOString(),
    })),
  };
}

export function createModApi(sb: SupabaseClient, fetchImpl: typeof fetch = fetch): ModApi {
  const call = async (fn: string, args: Record<string, unknown> = {}) => {
    const { data, error } = await sb.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data as unknown;
  };
  return {
    demo: false,
    async amIModerator() {
      return (await call('am_i_moderator')) === true;
    },
    async queue(limit = 50) {
      return rows<ModQueueItem>(await call('mod_queue', { p_limit: limit }));
    },
    async held(limit = 50) {
      return rows<unknown>(await call('mod_held', { p_limit: limit })).map(normalizeHeld);
    },
    async log(limit = 100) {
      return rows<ModLogEntry>(await call('mod_log', { p_limit: limit }));
    },
    async user(profileId) {
      return normalizeUser(await call('mod_user', { p_profile_id: profileId }));
    },
    async act(input) {
      const res = (await call('mod_act', modActArgs(input))) as { ok?: boolean } | null;
      if (res && res.ok === false) throw new Error('The action was rejected.');
    },
    async audioUrl(blurbId) {
      const { data } = await sb.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('Session expired — sign in again.');
      const res = await fetchImpl(`/api/mod/audio?blurb_id=${encodeURIComponent(blurbId)}`, { headers: { Authorization: `Bearer ${token}` } });
      if (res.status === 404) return null;
      const body = (await res.json()) as { url?: string; error?: string };
      if (!res.ok) throw new Error(body.error ?? `Audio unavailable (${res.status})`);
      return body.url ?? null;
    },
  };
}

export function demoModApi(): ModApi {
  const state = demoModState();
  const wait = (ms = 150) => new Promise((r) => setTimeout(r, ms));
  return {
    demo: true,
    amIModerator: async () => true,
    async queue() {
      await wait();
      return [...state.queue];
    },
    async held() {
      await wait();
      return [...state.held];
    },
    async log() {
      await wait();
      return [...state.log];
    },
    async user(profileId) {
      await wait();
      return state.users.get(profileId) ?? null;
    },
    async act(input) {
      modActArgs(input); // same validation as live
      await wait(250);
      state.queue = state.queue.filter((q) => !(q.target_id === input.targetId && q.target_type === input.targetType));
      if (input.action === 'approve' || input.action === 'remove') state.held = state.held.filter((h) => h.id !== input.targetId);
      state.log.unshift({
        id: `demo-${state.log.length + 1}`,
        moderator: { id: 'demo-mod', handle: 'you' },
        action: input.action,
        target_type: input.targetType,
        target_id: input.targetId,
        reason: input.reason?.trim() || null,
        created_at: new Date().toISOString(),
      });
    },
    async audioUrl(blurbId) {
      return state.audio.get(blurbId) ?? null;
    },
  };
}
