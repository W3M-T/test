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
      return rows<HeldItem>(await call('mod_held', { p_limit: limit }));
    },
    async log(limit = 100) {
      return rows<ModLogEntry>(await call('mod_log', { p_limit: limit }));
    },
    async user(profileId) {
      return ((await call('mod_user', { p_profile_id: profileId })) as ModUserDetail | null) ?? null;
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
