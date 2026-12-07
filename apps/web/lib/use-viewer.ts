'use client';
/**
 * Who is looking, and whom they've blocked. Pages like profiles and pod pages are rendered for
 * everyone on the server, so these are decided in the browser.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { BlockedEntry, BlurbCard } from '@poddn/core';
import { browserSupabase, clientIsDemo, fetchPod } from './client-data';

/** The signed-in user's id; undefined while checking, null when logged out. */
export function useViewerId(): string | null | undefined {
  const sb = clientIsDemo ? null : browserSupabase();
  const [id, setId] = useState<string | null | undefined>(sb ? undefined : null);
  useEffect(() => {
    if (!sb) return;
    let live = true;
    void sb.auth.getSession().then(({ data }) => { if (live) setId(data.session?.user.id ?? null); });
    // Signing in or out on this page (e.g. from the conversation panel) updates every user of this.
    const { data: sub } = sb.auth.onAuthStateChange((_event, session) => { if (live) setId(session?.user.id ?? null); });
    return () => { live = false; sub.subscription.unsubscribe(); };
  }, [sb]);
  return id;
}

// ------------------------------------------------------------------ blocked accounts
// One copy per page, shared by every menu and list, refreshed after each block or unblock.
let entries: BlockedEntry[] | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function refreshBlocked(): Promise<void> {
  const sb = clientIsDemo ? null : browserSupabase();
  if (!sb) {
    entries = [];
    emit();
    return Promise.resolve();
  }
  loading = (async () => {
    const { data: s } = await sb.auth.getSession();
    if (!s.session) entries = [];
    else {
      const { data, error } = await sb.rpc('get_blocked');
      entries = error ? (entries ?? []) : ((data ?? []) as BlockedEntry[]);
    }
    loading = null;
    emit();
  })();
  return loading;
}

// Signing in, out or as someone else changes whose blocks these are: reload them.
let watchingAuth = false;
let lastUser: string | null | undefined;
function watchAuth() {
  const sb = clientIsDemo ? null : browserSupabase();
  if (watchingAuth || !sb) return;
  watchingAuth = true;
  sb.auth.onAuthStateChange((_event, session) => {
    const uid = session?.user.id ?? null;
    if (lastUser !== undefined && uid !== lastUser) {
      entries = null;
      emit();
      forgetViewerPod();
      void refreshBlocked();
    }
    lastUser = uid;
  });
}

function subscribe(l: () => void) {
  listeners.add(l);
  watchAuth();
  if (entries === null && !loading) void refreshBlocked();
  return () => { listeners.delete(l); };
}

/** Everyone the viewer has blocked; null while loading. */
export function useBlocked(): BlockedEntry[] | null {
  return useSyncExternalStore(subscribe, () => entries, () => null);
}

export function isProfileBlocked(list: BlockedEntry[] | null, profileId: string | null | undefined): boolean {
  return !!profileId && !!list?.some((e) => e.kind === 'profile' && e.id === profileId);
}

// ------------------------------------------------------------------ a pod as the viewer sees it
const podCache = new Map<string, Promise<BlurbCard | null | 'error'>>();

/**
 * The pod read as the signed-in viewer (their likes, follow, authorship, and whether blocks hide
 * it): `undefined` while checking or signed out/demo, `null` when it's hidden from them.
 * Shared by every component on the page, so it's one request per pod and viewer.
 */
export function useViewerPod(id: string): BlurbCard | null | undefined {
  const viewer = useViewerId();
  const [pod, setPod] = useState<BlurbCard | null | undefined>(undefined);
  useEffect(() => {
    if (clientIsDemo || !viewer) { setPod(undefined); return; }
    const key = `${viewer}:${id}`;
    let p = podCache.get(key);
    if (!p) {
      p = fetchPod(id).catch(() => 'error' as const);
      podCache.set(key, p);
    }
    let live = true;
    void p.then((b) => { if (live) setPod(b === 'error' ? undefined : b); });
    return () => { live = false; };
  }, [id, viewer]);
  return pod;
}

/** Forget cached reads of this pod (after a block or unblock changes what the viewer can see). */
export function forgetViewerPod(id?: string) {
  for (const k of [...podCache.keys()]) if (!id || k.endsWith(`:${id}`)) podCache.delete(k);
}
