import { describe, expect, it } from 'vitest';
import { type PodVideo, videoFileName, waitForVideo } from '../lib/share-video';

const noSleep = async () => {};

describe('waitForVideo', () => {
  it('returns a ready video straight away', async () => {
    const v = await waitForVideo('p', { get: async () => ({ status: 'ready', url: 'https://cdn/v.mp4' }), sleep: noSleep });
    expect(v).toEqual({ status: 'ready', url: 'https://cdn/v.mp4' });
  });

  it('polls while it renders and reports each status', async () => {
    const answers: PodVideo[] = [{ status: 'rendering' }, { status: 'rendering' }, { status: 'ready', url: 'u' }];
    const seen: string[] = [];
    let slept = 0;
    const v = await waitForVideo('p', {
      get: async () => answers.shift()!,
      sleep: async () => { slept++; },
      onStatus: (s) => seen.push(s.status),
    });
    expect(v).toEqual({ status: 'ready', url: 'u' });
    expect(seen).toEqual(['rendering', 'rendering', 'ready']);
    expect(slept).toBe(2);
  });

  it('gives up after the timeout, on errors, and when aborted', async () => {
    expect(await waitForVideo('p', { get: async () => ({ status: 'rendering' }), sleep: noSleep, intervalMs: 1000, timeoutMs: 500 }))
      .toEqual({ status: 'unavailable' });
    expect(await waitForVideo('p', { get: async () => { throw new Error('offline'); }, sleep: noSleep })).toEqual({ status: 'unavailable' });
    const ctrl = new AbortController();
    ctrl.abort();
    let calls = 0;
    expect(await waitForVideo('p', { get: async () => { calls++; return { status: 'rendering' }; }, signal: ctrl.signal })).toEqual({ status: 'unavailable' });
    expect(calls).toBe(0);
  });

  it('passes through unavailable', async () => {
    expect(await waitForVideo('p', { get: async () => ({ status: 'unavailable' }), sleep: noSleep })).toEqual({ status: 'unavailable' });
  });
});

describe('videoFileName', () => {
  it('slugs the title', () => {
    expect(videoFileName('Bedtime is breaking me — what finally worked!', 'abc')).toBe('poddn-bedtime-is-breaking-me-what-finally-worked.mp4');
    expect(videoFileName('Café días 👶', 'abc')).toBe('poddn-cafe-dias.mp4');
  });
  it('falls back to the pod id', () => {
    expect(videoFileName(null, '1234567890ab')).toBe('poddn-12345678.mp4');
    expect(videoFileName('👶🍼', '1234567890ab')).toBe('poddn-12345678.mp4');
  });
  it('keeps names short', () => {
    expect(videoFileName('a'.repeat(30) + ' ' + 'b'.repeat(30), 'x').length).toBeLessThanOrEqual('poddn-.mp4'.length + 48);
  });
});

describe('share videos are for the owner', () => {
  it('a visitor gets owner_only straight away: no polling, no video URL', async () => {
    let calls = 0;
    const v = await waitForVideo('pod', { get: async () => { calls += 1; return { status: 'owner_only' }; }, sleep: async () => {} });
    expect(v).toEqual({ status: 'owner_only' });
    expect(calls).toBe(1);
  });
});
