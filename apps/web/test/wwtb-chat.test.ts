// WWTB team chat: the pure helpers behind the chat screen. Access, limits and storage rules are
// tested in supabase/tests/zz_wwtb_x_chat_test.sql; previews and summaries in the worker tests.
import { describe, expect, it } from 'vitest';
import { buildRows, isEmojiOnly, linkify, listNames, mergeMessages, photoBox, seenBy } from '@/lib/wwtb/chat';
import { wwtbCsp } from '@/lib/wwtb/host';
import type { ChatMessage } from '@/lib/wwtb/types';

function msg(id: number, over: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id, kind: 'text', member_id: 1, member_name: 'Ann', member_hue: 10, body: `m${id}`, images: [], reply: null, topic: null,
    link: null, ai: null, reactions: [], created_at: '2026-12-08T15:00:00Z', edited_at: null, deleted: false, ...over,
  };
}

describe('mergeMessages', () => {
  it('adds new, replaces changed, keeps id order', () => {
    const cur = [msg(1), msg(3)];
    const out = mergeMessages(cur, [msg(2), msg(3, { body: 'edited' })]);
    expect(out.map((m) => m.id)).toEqual([1, 2, 3]);
    expect(out[2]!.body).toBe('edited');
  });
  it('returns the same list when nothing came in', () => {
    const cur = [msg(1)];
    expect(mergeMessages(cur, [])).toBe(cur);
  });
});

describe('linkify', () => {
  it('finds http(s) links and leaves trailing punctuation as text', () => {
    expect(linkify('See https://example.com/a?b=1). Then http://x.org')).toEqual([
      { kind: 'text', text: 'See ' },
      { kind: 'link', text: 'https://example.com/a?b=1', href: 'https://example.com/a?b=1' },
      { kind: 'text', text: '). Then ' },
      { kind: 'link', text: 'http://x.org', href: 'http://x.org/' },
    ]);
  });
  it('never makes javascript: or data: links', () => {
    const t = linkify('javascript:alert(1) data:text/html,<b>x</b>');
    expect(t.every((x) => x.kind === 'text')).toBe(true);
  });
  it('plain text stays one token', () => {
    expect(linkify('hello\nthere')).toEqual([{ kind: 'text', text: 'hello\nthere' }]);
  });
});

describe('isEmojiOnly', () => {
  it.each([['🔥', true], ['😂😂😂', true], ['👍🏽', true], ['❤️', true], ['🇺🇸', true], ['lol 😂', false], ['123', false], ['', false]])('%s → %s', (s, want) => {
    expect(isEmojiOnly(s)).toBe(want);
  });
});

describe('buildRows', () => {
  const now = new Date('2026-12-08T20:00:00Z');
  it('groups a run from one person and shows a day line', () => {
    const rows = buildRows([msg(1), msg(2, { created_at: '2026-12-08T15:01:00Z' }), msg(3, { member_id: 2, member_name: 'Bob', created_at: '2026-12-08T15:02:00Z' })], { now });
    expect(rows[0]).toMatchObject({ kind: 'day' });
    const ms = rows.filter((r) => r.kind === 'message') as Extract<(typeof rows)[number], { kind: 'message' }>[];
    expect(ms.map((r) => [r.message.id, r.first, r.last])).toEqual([[1, true, false], [2, false, true], [3, true, true]]);
  });
  it('breaks a run after 5 minutes and on system lines', () => {
    const rows = buildRows([
      msg(1),
      msg(2, { created_at: '2026-12-08T15:06:00Z' }),
      msg(3, { kind: 'system', created_at: '2026-12-08T15:06:30Z' }),
      msg(4, { created_at: '2026-12-08T15:07:00Z' }),
    ], { now });
    const firsts = rows.filter((r) => r.kind === 'message').map((r) => (r as { first: boolean }).first);
    expect(firsts).toEqual([true, true, true, true]);
  });
  it('puts "New messages" before the first unread from someone else', () => {
    const rows = buildRows([msg(1), msg(2, { member_id: 9 }), msg(3)], { unreadAfter: 1, meId: 9, now });
    expect(rows.map((r) => r.kind)).toEqual(['day', 'message', 'message', 'unread', 'message']);
  });
});

describe('seen and names', () => {
  const members = [{ id: 1, name: 'Ann' }, { id: 2, name: 'Bob' }, { id: 3, name: 'Cy' }];
  it('lists the others who read this far', () => {
    expect(seenBy(10, [{ member_id: 1, last_read_id: 10 }, { member_id: 2, last_read_id: 9 }, { member_id: 3, last_read_id: 12 }], members, 1)).toEqual(['Cy']);
  });
  it('joins names', () => {
    expect(listNames(['Ann'])).toBe('Ann');
    expect(listNames(['Ann', 'Bob', 'Cy'])).toBe('Ann, Bob and Cy');
  });
});

describe('photos', () => {
  it('keeps shape inside the box and never enlarges', () => {
    expect(photoBox(1600, 900, 300, 340)).toEqual({ width: 300, height: 169 });
    expect(photoBox(900, 1600, 300, 340)).toEqual({ width: 191, height: 340 });
    expect(photoBox(100, 50, 300, 340)).toEqual({ width: 100, height: 50 });
  });
  it('the WWTB CSP: chat photos from Supabase Storage, picture links over https, players only from known hosts', () => {
    const csp = wwtbCsp('n', 'https://abc.supabase.co');
    expect(csp).toContain("img-src 'self' data: blob: https: https://abc.supabase.co;");
    expect(csp).toContain('frame-src https://accounts.google.com/gsi/ https://www.youtube-nocookie.com https://player.vimeo.com');
    expect(csp).not.toMatch(/frame-src[^;]*\shttps:(\s|;)/);
  });
});
