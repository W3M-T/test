import { buildDemoBlurbs } from '@poddn/core/demo';
import { describe, expect, it } from 'vitest';
import {
  canDeleteComment, commentCounter, conversationHref, draftKey, friendlyCommentError, mergeById, nextInConversation,
  parseTab, pollDelay, shownCount, sortReplies, totalDuration,
} from '@/lib/conversation';
import { silenceReached } from '@/lib/use-recorder';

describe('conversation helpers', () => {
  it('reads the tab from ?c= or a hash', () => {
    expect(parseTab('voice')).toBe('voice');
    expect(parseTab('#replies')).toBe('voice');
    expect(parseTab('comments')).toBe('comments');
    expect(parseTab('nope')).toBeNull();
    expect(parseTab(null)).toBeNull();
  });
  it('brings people back to the same pod and tab after logging in', () => {
    expect(conversationHref('abc', 'comments')).toBe('/listen?b=abc&c=comments');
  });
  it('merges pages without showing a row twice', () => {
    expect(mergeById([{ id: 'a' }, { id: 'b' }], [{ id: 'b' }, { id: 'c' }, { id: 'c' }]).map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });
  it('orders replies oldest first and finds the next one to play', () => {
    const [a, b, c] = buildDemoBlurbs();
    const list = sortReplies([
      { ...b!, created_at: '2026-01-02T00:00:00Z' },
      { ...a!, created_at: '2026-01-01T00:00:00Z' },
      { ...c!, created_at: '2026-01-03T00:00:00Z' },
    ]);
    expect(list.map((x) => x.id)).toEqual([a!.id, b!.id, c!.id]);
    expect(nextInConversation(list, a!.id)?.id).toBe(b!.id);
    expect(nextInConversation(list, c!.id)).toBeNull();
    expect(totalDuration(list)).toBe(a!.duration_ms + b!.duration_ms + c!.duration_ms);
  });
  it('trusts the loaded list over a drifting card count once it is complete', () => {
    expect(shownCount(12, 9, true)).toBe(9);
    expect(shownCount(12, 9, false)).toBe(12);
    expect(shownCount(0, 1, false)).toBe(1); // your own fresh comment
  });
  it('shows the character counter only near the limit', () => {
    expect(commentCounter(10)).toBeNull();
    expect(commentCounter(417)).toEqual({ text: '83 left', warn: false });
    expect(commentCounter(490)).toEqual({ text: '10 left', warn: true });
  });
  it('checks a fresh reply often at first, then less, then stops', () => {
    expect(pollDelay(5_000)).toBe(3_000);
    expect(pollDelay(5 * 60_000)).toBe(15_000);
    expect(pollDelay(31 * 60_000)).toBeNull();
  });
  it('keeps one comment draft per pod', () => {
    expect(draftKey('p1')).not.toBe(draftKey('p2'));
  });
  it('lets you delete your own comments, and any on your own pod', () => {
    const c = { author: { id: 'me', handle: 'me', display_name: '', avatar_url: null, is_verified: false } };
    const other = { author: { ...c.author, id: 'them' } };
    expect(canDeleteComment(c, 'me', false)).toBe(true);
    expect(canDeleteComment(other, 'me', false)).toBe(false);
    expect(canDeleteComment(other, 'me', true)).toBe(true);
    expect(canDeleteComment(c, null, true)).toBe(false);
  });
  it('maps database errors to plain words', () => {
    expect(friendlyCommentError('You’re doing that too fast. Try again in a little while.')).toMatch(/too fast/);
    expect(friendlyCommentError('new row violates row-level security policy for table "comments"')).toMatch(/can’t comment/);
    expect(friendlyCommentError('TypeError: Failed to fetch')).toMatch(/offline/);
    expect(friendlyCommentError('Something specific')).toBe('Something specific');
  });
});

describe('hands-free silence stop', () => {
  it('waits for the minimum length, then for the quiet stretch', () => {
    expect(silenceReached(2_000, 5_000, 2_000)).toBe(false);
    expect(silenceReached(4_000, 1_000, 2_000)).toBe(false);
    expect(silenceReached(4_000, 2_000, 2_000)).toBe(true);
  });
});
