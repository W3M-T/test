import { MIN_BLURB_MS } from '@poddn/core';
import { describe, expect, it } from 'vitest';
import { draftUsable, DRAFT_MAX_AGE_MS, type DraftMeta } from '@/lib/drafts';
import { formatResume, parseResume, resumeFor, startPath, worthResuming } from '@/lib/resume';

describe('startPath', () => {
  it('goes back to recording only for people who were last recording', () => {
    expect(startPath('record')).toBe('/record');
    expect(startPath('listen')).toBe('/listen');
    expect(startPath(undefined)).toBe('/listen');
    expect(startPath('')).toBe('/listen');
    expect(startPath('/evil')).toBe('/listen');
  });
});

describe('resume cookie', () => {
  it('round-trips a pod and position in whole seconds', () => {
    const id = '0b6f9a8e-6a1f-4a59-9a43-1d2b3c4d5e6f';
    expect(formatResume(id, 72_400)).toBe(`${id}.72`);
    expect(parseResume(formatResume(id, 72_400))).toEqual({ id, ms: 72_000 });
  });
  it('rejects anything that is not one', () => {
    for (const bad of [null, '', 'abc', '.12', 'abc.', 'abc.x', 'a b.12', '../x.12', 'abc.99999', 'abc.2', `${'a'.repeat(65)}.30`]) {
      expect(parseResume(bad)).toBeNull();
    }
  });
});

describe('worthResuming / resumeFor', () => {
  it('only offers back a pod that was part-way through', () => {
    expect(worthResuming(4_000, 60_000)).toBe(false);
    expect(worthResuming(30_000, 60_000)).toBe(true);
    expect(worthResuming(56_000, 60_000)).toBe(false);
    expect(worthResuming(30_000, 0)).toBe(false);
  });
  it('needs the same pod, still long enough to resume', () => {
    expect(resumeFor({ id: 'a', ms: 30_000 }, { id: 'a', duration_ms: 60_000 })).toBe(30_000);
    expect(resumeFor({ id: 'a', ms: 30_000 }, { id: 'b', duration_ms: 60_000 })).toBeNull();
    expect(resumeFor({ id: 'a', ms: 58_000 }, { id: 'a', duration_ms: 60_000 })).toBeNull();
    expect(resumeFor(null, { id: 'a', duration_ms: 60_000 })).toBeNull();
    expect(resumeFor({ id: 'a', ms: 30_000 }, null)).toBeNull();
  });
});

describe('draftUsable', () => {
  const now = 1_800_000_000_000;
  const meta: DraftMeta = { id: 't1', uid: 'u1', mime: 'audio/webm', durationMs: 20_000, status: 'take', savedAt: now - 60_000 };
  it('offers a recent take back to the account that recorded it', () => {
    expect(draftUsable(meta, 'u1', now)).toBe(true);
    expect(draftUsable({ ...meta, status: 'recording' }, 'u1', now)).toBe(true);
  });
  it('never to anyone else, or signed out', () => {
    expect(draftUsable(meta, 'u2', now)).toBe(false);
    expect(draftUsable(meta, null, now)).toBe(false);
  });
  it('not when too short or too old', () => {
    expect(draftUsable({ ...meta, durationMs: MIN_BLURB_MS - 1 }, 'u1', now)).toBe(false);
    expect(draftUsable({ ...meta, savedAt: now - DRAFT_MAX_AGE_MS - 1 }, 'u1', now)).toBe(false);
    expect(draftUsable(null, 'u1', now)).toBe(false);
  });
});
