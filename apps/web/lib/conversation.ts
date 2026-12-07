/**
 * The conversation under a pod (voice replies + text comments): the pure parts, unit-tested.
 * UI: components/conversation. Design: docs/design/web-conversation.md.
 */
import { COMMENT_MAX, type BlurbCard, type Comment } from '@poddn/core';

export type ConversationTab = 'voice' | 'comments';

/** `?c=` on /listen (and the hash on /b/[id]) → which tab opens. */
export function parseTab(raw: string | null | undefined): ConversationTab | null {
  if (!raw) return null;
  const v = raw.replace(/^#/, '').toLowerCase();
  if (v === 'voice' || v === 'replies' || v === 'reply') return 'voice';
  if (v === 'comments' || v === 'comment') return 'comments';
  return null;
}

/** Where logging in brings someone back to: the same pod, the panel open on the same tab. */
export const conversationHref = (podId: string, tab: ConversationTab) =>
  `/listen?b=${encodeURIComponent(podId)}&c=${tab}`;

/** Add a page to a list, skipping anything already in it (a row can't show twice). */
export function mergeById<T extends { id: string }>(cur: readonly T[], more: readonly T[]): T[] {
  const seen = new Set(cur.map((x) => x.id));
  return [...cur, ...more.filter((x) => !seen.has(x.id) && (seen.add(x.id), true))];
}

/** Replies play as a conversation, oldest first (same order as get_replies). */
export function sortReplies(list: readonly BlurbCard[]): BlurbCard[] {
  return [...list].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

/**
 * The count to show on a tab. The card's count can run ahead of what's visible (comment_count
 * isn't lowered when moderation hides one or you block someone), so once the whole list is
 * loaded, the list wins.
 */
export function shownCount(cardCount: number, loaded: number, complete: boolean): number {
  return complete ? loaded : Math.max(cardCount, loaded);
}

/** "83 left", only once someone gets near the limit. */
export function commentCounter(length: number, max = COMMENT_MAX): { text: string; warn: boolean } | null {
  if (length < max - 100) return null;
  const left = max - length;
  return { text: `${left} left`, warn: left <= 20 };
}

/** How long to wait before checking a reply's status again; null: stop (show it as late). */
export function pollDelay(sincePostedMs: number): number | null {
  if (sincePostedMs < 2 * 60_000) return 3_000;
  if (sincePostedMs < 30 * 60_000) return 15_000;
  return null;
}

/** A typed comment survives closing the panel and logging in, per pod. */
export const draftKey = (podId: string) => `poddn.draft.comment.${podId}`;

/** Comments you can delete: your own, and any on your own pod (the database allows both). */
export function canDeleteComment(c: Pick<Comment, 'author'>, viewerId: string | null | undefined, viewerOwnsPod: boolean): boolean {
  if (!viewerId) return false;
  return viewerOwnsPod || c.author.id === viewerId;
}

export function friendlyCommentError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('too fast') || m.includes('rate')) return 'You’re doing that too fast. Try again in a little while.';
  if (m.includes('finish setting up') || m.includes('onboard')) return 'Finish setting up your account to join in.';
  if (m.includes('failed to fetch') || m.includes('network')) return 'You look offline. Your comment is still here.';
  if (m.includes('row-level security') || m.includes('violates')) return 'You can’t comment on that pod.';
  if (m.includes('jwt') || m.includes('not authenticated')) return 'Your session expired. Log in again.';
  if (m.includes('char_length') || m.includes('check constraint')) return `Comments can be up to ${COMMENT_MAX} characters.`;
  return message;
}

/** "1:42" for the Play conversation button. */
export function totalDuration(list: readonly Pick<BlurbCard, 'duration_ms'>[]): number {
  return list.reduce((sum, b) => sum + (b.duration_ms || 0), 0);
}

/** The next reply to play after `id` in a conversation; null at the end. */
export function nextInConversation<T extends { id: string }>(list: readonly T[], id: string): T | null {
  const i = list.findIndex((x) => x.id === id);
  return i >= 0 ? list[i + 1] ?? null : null;
}
