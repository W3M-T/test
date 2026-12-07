import { describe, expect, it } from 'vitest';
import { ago, pendingStatus, SLOW_AFTER_MS, visiblePending, wentLive } from '@/lib/pending';

const now = Date.parse('2026-12-05T12:00:00Z');
const at = (msAgo: number) => new Date(now - msAgo).toISOString();

describe('pendingStatus (what the author sees for a pod that isn’t live)', () => {
  it('processing: normal, then honest when it runs late', () => {
    const fresh = pendingStatus({ status: 'processing', created_at: at(30_000), processing_error: null }, now);
    expect(fresh).toMatchObject({ label: 'Processing', tone: 'info' });
    const slow = pendingStatus({ status: 'processing', created_at: at(SLOW_AFTER_MS), processing_error: null }, now);
    expect(slow).toMatchObject({ label: 'Still processing', tone: 'warn' });
    expect(slow.detail).toMatch(/no need to post it again/);
  });
  it('held for review', () => {
    expect(pendingStatus({ status: 'held', created_at: at(0), processing_error: null }, now)).toMatchObject({ label: 'In review', tone: 'info' });
  });
  it('failed: shows the reason once, with a full stop, and what to do', () => {
    const s = pendingStatus({ status: 'failed', created_at: at(0), processing_error: 'The recording was silent' }, now);
    expect(s).toMatchObject({ label: 'Couldn’t publish', tone: 'err' });
    expect(s.detail).toBe('The recording was silent. Try recording it again.');
    expect(pendingStatus({ status: 'failed', created_at: at(0), processing_error: 'Already ends.' }, now).detail).toBe('Already ends. Try recording it again.');
    expect(pendingStatus({ status: 'failed', created_at: at(0), processing_error: null }, now).detail).toMatch(/Something went wrong/);
  });
  it('removed: points to the safety inbox', () => {
    expect(pendingStatus({ status: 'removed', created_at: at(0), processing_error: null }, now).detail).toMatch(/safety@poddn\.com/);
  });
});

describe('ago', () => {
  it('reads naturally', () => {
    expect(ago(at(10_000), now)).toBe('just now');
    expect(ago(at(5 * 60_000), now)).toBe('5 min ago');
    expect(ago(at(3 * 3600_000), now)).toBe('3 h ago');
    expect(ago(at(26 * 3600_000), now)).toBe('1 day ago');
    expect(ago(at(72 * 3600_000), now)).toBe('3 days ago');
    expect(ago(new Date(now + 5000).toISOString(), now)).toBe('just now');
  });
});

describe('wentLive (when the profile reloads its lists)', () => {
  it('a processing pod that left the list went live', () => {
    expect(wentLive(new Set(['a', 'b']), [{ id: 'b' }])).toEqual(['a']);
  });
  it('nothing went live while everything is still listed, or nothing was processing', () => {
    expect(wentLive(new Set(['a']), [{ id: 'a' }, { id: 'c' }])).toEqual([]);
    expect(wentLive(new Set(), [])).toEqual([]);
  });
});

describe('visiblePending', () => {
  it('drops pods the author deleted but keeps moderator removals', () => {
    const rows = [
      { id: 'a', status: 'removed' as const, removed_reason: 'author' },
      { id: 'b', status: 'removed' as const, removed_reason: 'moderator' },
      { id: 'c', status: 'processing' as const, removed_reason: null },
    ];
    expect(visiblePending(rows).map((r) => r.id)).toEqual(['b', 'c']);
  });
});
