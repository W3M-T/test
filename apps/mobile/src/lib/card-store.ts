/**
 * Optimistic interaction state shared by every surface that shows a blurb (feed pages,
 * detail, lists, voice commands, lock screen). Tiny external store so a like re-renders
 * only the components showing that blurb.
 */
import type { BlurbCard } from '@poddn/core';
import { useMemo, useSyncExternalStore } from 'react';

export interface CardPatch {
  liked?: boolean;
  saved?: boolean;
  like_count?: number;
  save_count?: number;
  comment_count?: number;
  reply_count?: number;
  share_count?: number;
}

const patches = new Map<string, CardPatch>();
const follows = new Map<string, boolean>();
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function patchCard(id: string, patch: CardPatch) {
  patches.set(id, { ...patches.get(id), ...patch });
  emit();
}

/** Forget every optimistic patch and follow override (sign-out / account switch). */
export function resetCardStore() {
  patches.clear();
  follows.clear();
  emit();
}

export function setFollowOverride(profileId: string, on: boolean) {
  follows.set(profileId, on);
  emit();
}

export function getFollowOverride(profileId: string | null | undefined): boolean | undefined {
  return profileId ? follows.get(profileId) : undefined;
}

export interface CardView extends BlurbCard {
  liked: boolean;
  saved: boolean;
  following: boolean;
}

export function mergeCard(card: BlurbCard): CardView {
  const p = patches.get(card.id);
  const f = card.author.id ? follows.get(card.author.id) : undefined;
  return {
    ...card,
    ...(p?.like_count !== undefined ? { like_count: p.like_count } : null),
    ...(p?.save_count !== undefined ? { save_count: p.save_count } : null),
    ...(p?.comment_count !== undefined ? { comment_count: p.comment_count } : null),
    ...(p?.reply_count !== undefined ? { reply_count: p.reply_count } : null),
    ...(p?.share_count !== undefined ? { share_count: p.share_count } : null),
    liked: p?.liked ?? card.viewer.liked,
    saved: p?.saved ?? card.viewer.saved,
    following: f ?? card.viewer.following,
  };
}

/** Subscribe to one card's merged state. */
export function useCardView(card: BlurbCard): CardView {
  const patch = useSyncExternalStore(subscribe, () => patches.get(card.id), () => patches.get(card.id));
  const follow = useSyncExternalStore(
    subscribe,
    () => (card.author.id ? follows.get(card.author.id) : undefined),
    () => undefined,
  );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => mergeCard(card), [card, patch, follow]);
}

export function useFollowState(profileId: string | null | undefined, initial: boolean): boolean {
  const v = useSyncExternalStore(subscribe, () => (profileId ? follows.get(profileId) : undefined), () => undefined);
  return v ?? initial;
}

/** Like useCardView, for a card that may still be loading. */
export function useCardViewOrNull(card: BlurbCard | null | undefined): CardView | null {
  const patch = useSyncExternalStore(subscribe, () => (card ? patches.get(card.id) : undefined), () => undefined);
  const follow = useSyncExternalStore(
    subscribe,
    () => (card?.author.id ? follows.get(card.author.id) : undefined),
    () => undefined,
  );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (card ? mergeCard(card) : null), [card, patch, follow]);
}
