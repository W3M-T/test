'use client';
/**
 * WWTB app shell state: the API (as the signed-in person), who they are on the team, and the link
 * prefix ("" on wwtb.poddn.com, "/wwtb" in local development). Provided once by the gate in the
 * WWTB layout, so client-side navigation between WWTB pages doesn't re-check the session.
 */
import { createContext, useContext } from 'react';
import type { WwtbApi } from '@/lib/wwtb/api';

export interface WwtbMe {
  memberId: number | null;
  name: string;
  hue: number | null;
  isAdmin: boolean;
  email: string | null;
}

export interface WwtbCtx {
  api: WwtbApi;
  me: WwtbMe;
  base: string;
  signOut: () => void;
}

export const WwtbContext = createContext<WwtbCtx | null>(null);

/** Cache key for a screen's data, per account (see lib/wwtb/cache). */
export function cacheKey(me: WwtbMe, what: string): string {
  return `${me.email ?? ''}#${me.memberId ?? 'admin'}:${what}`;
}

export function useWwtb(): WwtbCtx {
  const ctx = useContext(WwtbContext);
  if (!ctx) throw new Error('useWwtb outside the WWTB gate');
  return ctx;
}

/** A link path inside WWTB for the current host. */
export function href(base: string, path: string): string {
  if (path === '/' || path === '') return base || '/';
  return `${base}${path}`;
}

export function errorText(e: unknown): string {
  return e instanceof Error && e.message ? e.message : 'Something went wrong. Try again.';
}
