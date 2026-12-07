'use client';
/**
 * Voice replies you just posted, until they're live. get_replies only returns ready replies, so
 * without this your reply would vanish for the minute it takes to process. One copy per page:
 * the conversation panel shows the rows, the listener shows a toast when one goes live (even
 * with the panel closed).
 */
import type { BlurbCard } from '@poddn/core';
import { useSyncExternalStore } from 'react';
import { fetchPod, fetchPodStatus } from './client-data';
import { pollDelay } from './conversation';
import type { PendingPod } from './pending';

export interface PendingReply {
  id: string;
  podId: string;
  /** Local recording, so you can play your reply before it's processed (null after a reload). */
  url: string | null;
  durationMs: number;
  createdAt: string;
  status: PendingPod['status'] | 'ready';
  error: string | null;
  isAnonymous: boolean;
  /** The live card, once ready. */
  card?: BlurbCard;
}

let items: PendingReply[] = [];
const listeners = new Set<() => void>();
const liveListeners = new Set<(r: PendingReply) => void>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

const emit = () => { items = [...items]; listeners.forEach((l) => l()); };
const update = (id: string, patch: Partial<PendingReply>) => {
  items = items.map((r) => (r.id === id ? { ...r, ...patch } : r));
  emit();
};

function watch(id: string) {
  const r = items.find((x) => x.id === id);
  if (!r) return;
  const delay = pollDelay(Date.now() - Date.parse(r.createdAt));
  if (delay === null) return; // Late: the row says "Still processing"; the profile keeps watching.
  timers.set(id, setTimeout(async () => {
    timers.delete(id);
    const s = await fetchPodStatus(id).catch(() => null);
    if (!s || s.status === 'processing') { watch(id); return; }
    if (s.status !== 'ready') { update(id, { status: s.status, error: s.processing_error }); return; }
    const card = await fetchPod(id).catch(() => null);
    update(id, { status: 'ready', card: card ?? undefined });
    const done = items.find((x) => x.id === id);
    if (done) liveListeners.forEach((l) => l(done));
  }, delay));
}

/** Track a reply you just posted (or found still processing when the panel opened). */
export function trackReply(r: Omit<PendingReply, 'status' | 'error'> & Partial<Pick<PendingReply, 'status' | 'error'>>) {
  if (items.some((x) => x.id === r.id)) return;
  items = [{ status: 'processing', error: null, ...r }, ...items];
  emit();
  if ((r.status ?? 'processing') === 'processing') watch(r.id);
}

/** Forget one (Record again after a failure, or once the live card is in the list). */
export function dropReply(id: string) {
  const t = timers.get(id);
  if (t) clearTimeout(t);
  timers.delete(id);
  const r = items.find((x) => x.id === id);
  if (r?.url) URL.revokeObjectURL(r.url);
  items = items.filter((x) => x.id !== id);
  emit();
}

export function onReplyLive(fn: (r: PendingReply) => void): () => void {
  liveListeners.add(fn);
  return () => { liveListeners.delete(fn); };
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const EMPTY: PendingReply[] = [];

/** Every tracked reply (the selector below narrows it to one pod). */
export function usePendingReplies(): PendingReply[] {
  return useSyncExternalStore(subscribe, () => items, () => EMPTY);
}
