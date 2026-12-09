/**
 * Picking up where you left off, on the web.
 *
 * - The last thing you did (listening or recording) decides where a signed-in visit to "/" lands
 *   (proxy.ts). It's set when you actually press play or record, not when a page merely opens.
 * - The pod you were part-way through comes back first on /listen, paused at the same spot, until
 *   you finish it or move on.
 *
 * Both live in small first-party cookies, so the server can route and pin before anything renders.
 * Nothing here is sent anywhere else. Links (?b=, ?next=, notifications) always win over both.
 * The pure parts are unit-tested.
 */
import { MAX_BLURB_MS } from '@poddn/core';

export type Mode = 'listen' | 'record';

export const MODE_COOKIE = 'poddn_mode';
export const RESUME_COOKIE = 'poddn_resume';
/** How long a part-heard pod is offered back. */
export const RESUME_MAX_AGE_S = 7 * 24 * 60 * 60;
const MODE_MAX_AGE_S = 365 * 24 * 60 * 60;
/** Under this much in, or this close to the end, there's nothing worth picking up. */
export const RESUME_EDGE_MS = 5000;

/** Where a signed-in visit to "/" goes: the last thing you did, else listening. */
export function startPath(mode: string | null | undefined): '/listen' | '/record' {
  return mode === 'record' ? '/record' : '/listen';
}

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function formatResume(id: string, ms: number): string {
  return `${id}.${Math.max(0, Math.round(ms / 1000))}`;
}

/** `<pod id>.<seconds in>` → the pod and position, or null if it isn't one. */
export function parseResume(raw: string | null | undefined): { id: string; ms: number } | null {
  if (!raw) return null;
  const dot = raw.lastIndexOf('.');
  if (dot <= 0) return null;
  const id = raw.slice(0, dot);
  const secs = raw.slice(dot + 1);
  if (!ID_RE.test(id) || !/^\d{1,4}$/.test(secs)) return null;
  const ms = Number(secs) * 1000;
  if (ms < RESUME_EDGE_MS || ms > MAX_BLURB_MS) return null;
  return { id, ms };
}

/** Worth offering back: past the first few seconds and not at the very end. */
export function worthResuming(ms: number, durationMs: number): boolean {
  return ms >= RESUME_EDGE_MS && durationMs > 0 && ms <= durationMs - RESUME_EDGE_MS;
}

/** The resume point to use for a pod that's been loaded, or null when it's not worth it. */
export function resumeFor(saved: { id: string; ms: number } | null, pod: { id: string; duration_ms: number } | null | undefined): number | null {
  if (!saved || !pod || saved.id !== pod.id) return null;
  return worthResuming(saved.ms, pod.duration_ms) ? saved.ms : null;
}

// ------------------------------------------------------------------ browser side

function writeCookie(name: string, value: string, maxAge: number) {
  if (typeof document === 'undefined') return;
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  try {
    document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
  } catch {
    /* cookies blocked: nothing is remembered */
  }
}

const lastWritten: Record<string, string> = {};

export function rememberMode(mode: Mode) {
  if (lastWritten[MODE_COOKIE] === mode) return;
  lastWritten[MODE_COOKIE] = mode;
  writeCookie(MODE_COOKIE, mode, MODE_MAX_AGE_S);
}

export function rememberPosition(id: string, ms: number) {
  const v = formatResume(id, ms);
  if (lastWritten[RESUME_COOKIE] === v) return;
  lastWritten[RESUME_COOKIE] = v;
  writeCookie(RESUME_COOKIE, v, RESUME_MAX_AGE_S);
}

export function forgetPosition() {
  if (lastWritten[RESUME_COOKIE] === '') return;
  lastWritten[RESUME_COOKIE] = '';
  writeCookie(RESUME_COOKIE, '', 0);
}
