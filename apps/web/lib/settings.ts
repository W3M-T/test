'use client';
/**
 * Your settings on the web: the same server-side settings the phone app uses
 * (get_my_settings / update_my_settings), so a change in one shows up in the other.
 *
 * One copy per page, shared by the settings page and the player. Signed out, everyone gets the
 * defaults and nothing is saved.
 */
import { DEFAULT_EMAIL_PREFS, DEFAULT_PUSH_PREFS, DEFAULT_SETTINGS, type PushCategory, type UserSettings } from '@poddn/core';
import { useEffect, useState } from 'react';
import { browserSupabase, clientIsDemo } from '@/lib/client-data';
import { setEarconsEnabled } from '@/lib/sound';

export type MySettings = UserSettings & { push: Record<PushCategory, boolean>; email: Record<PushCategory, boolean> };
export type SettingsPatch = Partial<UserSettings> & {
  push?: Partial<Record<PushCategory, boolean>>;
  email?: Partial<Record<PushCategory, boolean>>;
};

/** The speeds the player offers (the same as the phone app). */
export const PLAYBACK_RATES = [0.8, 1, 1.25, 1.5, 2] as const;

export const DEFAULT_MY_SETTINGS: MySettings = { ...DEFAULT_SETTINGS, push: { ...DEFAULT_PUSH_PREFS }, email: { ...DEFAULT_EMAIL_PREFS } };

export type SettingsState =
  | { status: 'loading' }
  | { status: 'signed-out'; settings: MySettings }
  | { status: 'ready'; settings: MySettings }
  | { status: 'error'; settings: MySettings };

/** Turns whatever the server sent into a complete, well-typed settings object. */
export function normalizeSettings(raw: unknown): MySettings {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
  const prefs = (raw: unknown, defaults: Record<PushCategory, boolean>) => {
    const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    return Object.fromEntries((Object.keys(defaults) as PushCategory[]).map((k) => [k, bool(o[k], defaults[k])])) as Record<PushCategory, boolean>;
  };
  const rate = typeof r.playback_rate === 'number' && r.playback_rate >= 0.5 && r.playback_rate <= 3 ? r.playback_rate : DEFAULT_SETTINGS.playback_rate;
  return {
    narrator: bool(r.narrator, DEFAULT_SETTINGS.narrator),
    earcons: bool(r.earcons, DEFAULT_SETTINGS.earcons),
    autoplay: bool(r.autoplay, DEFAULT_SETTINGS.autoplay),
    playback_rate: rate,
    hands_free_voice: bool(r.hands_free_voice, DEFAULT_SETTINGS.hands_free_voice),
    prefer_bluetooth_mic: bool(r.prefer_bluetooth_mic, DEFAULT_SETTINGS.prefer_bluetooth_mic),
    push: prefs(r.push, DEFAULT_PUSH_PREFS),
    email: prefs(r.email, DEFAULT_EMAIL_PREFS),
  };
}

/** The speed in PLAYBACK_RATES closest to a saved one (older or phone-set values may sit between). */
export function nearestRateIndex(rate: number): number {
  let best = 0;
  PLAYBACK_RATES.forEach((r, i) => { if (Math.abs(r - rate) < Math.abs(PLAYBACK_RATES[best]! - rate)) best = i; });
  return best;
}

export function applyPatch(s: MySettings, patch: SettingsPatch): MySettings {
  const { push, email, ...rest } = patch;
  return { ...s, ...rest, push: { ...s.push, ...(push ?? {}) }, email: { ...s.email, ...(email ?? {}) } };
}

// ------------------------------------------------------------------ the shared copy
let state: SettingsState = { status: 'loading' };
let loading: Promise<void> | null = null;
let watching = false;
/** Bumped by every change: only the newest save's answer replaces what's shown. */
let saves = 0;
const listeners = new Set<() => void>();

function set(next: SettingsState) {
  state = next;
  if ('settings' in next) setEarconsEnabled(next.settings.earcons);
  listeners.forEach((l) => l());
}

function load(): Promise<void> {
  const sb = clientIsDemo ? null : browserSupabase();
  if (!sb) { set({ status: 'signed-out', settings: DEFAULT_MY_SETTINGS }); return Promise.resolve(); }
  if (!watching) {
    watching = true;
    // Signing in or out (here or in another tab) loads the right person's settings.
    sb.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') { loading = null; void ensureLoaded(true); }
    });
  }
  return (async () => {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) { set({ status: 'signed-out', settings: DEFAULT_MY_SETTINGS }); return; }
    const { data, error } = await sb.rpc('get_my_settings');
    if (error || !data) { set({ status: 'error', settings: DEFAULT_MY_SETTINGS }); return; }
    set({ status: 'ready', settings: normalizeSettings(data) });
  })();
}

function ensureLoaded(force = false): Promise<void> {
  if (force || !loading) loading = load().catch(() => set({ status: 'error', settings: DEFAULT_MY_SETTINGS }));
  return loading;
}

/** Your settings, loading them the first time any component on the page asks. */
export function useMySettings(): SettingsState {
  const [, rerender] = useState(0);
  useEffect(() => {
    const l = () => rerender((n) => n + 1);
    listeners.add(l);
    void ensureLoaded();
    return () => { listeners.delete(l); };
  }, []);
  return state;
}

/**
 * Change settings: shown at once, then saved. Signed out it only changes this page.
 * Resolves false (and puts the old values back) if the save failed.
 */
export async function updateMySettings(patch: SettingsPatch): Promise<boolean> {
  if (!('settings' in state)) return false;
  const before = state;
  const optimistic = applyPatch(state.settings, patch);
  set({ ...before, settings: optimistic } as SettingsState);
  if (before.status !== 'ready') return before.status === 'signed-out';
  const sb = clientIsDemo ? null : browserSupabase();
  if (!sb) return false;
  const mine = ++saves;
  const { data, error } = await sb.rpc('update_my_settings', { p_patch: patch });
  if (error || !data) {
    // Another change may have landed meanwhile: only undo the keys this one touched.
    const current = 'settings' in state ? state.settings : optimistic;
    const { push, ...rest } = patch;
    const undone: SettingsPatch = Object.fromEntries(Object.keys(rest).map((k) => [k, before.settings[k as keyof UserSettings]]));
    if (push) undone.push = Object.fromEntries(Object.keys(push).map((k) => [k, before.settings.push[k as PushCategory]]));
    set({ status: 'ready', settings: applyPatch(current, undone) });
    return false;
  }
  if (mine === saves) set({ status: 'ready', settings: normalizeSettings(data) });
  return true;
}
