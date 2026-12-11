import { describe, expect, it } from 'vitest';
import {
  FIRST_TOUCH_KEY, FIRST_TOUCH_TTL_MS, hasOutsideSignal, isTrackedPath, readFirstTouch, readSource, referrerHost, rememberFirstTouch,
} from '@/lib/attribution';

function memStore() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
}

describe('referrerHost', () => {
  it('keeps only the host, without www', () => {
    expect(referrerHost('https://www.google.com/search?q=parent+voice+app')).toBe('google.com');
    expect(referrerHost('https://chatgpt.com/c/abc')).toBe('chatgpt.com');
  });
  it('drops our own site, non-web schemes and junk', () => {
    expect(referrerHost('https://www.poddn.com/listen')).toBeNull();
    expect(referrerHost('https://wwtb.poddn.com/')).toBeNull();
    expect(referrerHost('android-app://com.google.android.gm/')).toBeNull();
    expect(referrerHost('not a url')).toBeNull();
    expect(referrerHost('')).toBeNull();
  });
});

describe('readSource', () => {
  it('reads path and utm tags, lower-cased', () => {
    const s = readSource('https://www.poddn.com/for/dads?utm_source=Reddit&utm_medium=Social&utm_campaign=Launch', 'https://old.reddit.com/r/daddit');
    expect(s).toEqual({ path: '/for/dads', referrerHost: 'old.reddit.com', utmSource: 'reddit', utmMedium: 'social', utmCampaign: 'launch' });
  });
  it('treats ?ref= as a source tag', () => {
    expect(readSource('https://www.poddn.com/?ref=producthunt', '').utmSource).toBe('producthunt');
  });
  it('has no outside signal for a typed address', () => {
    expect(hasOutsideSignal(readSource('https://www.poddn.com/', ''))).toBe(false);
  });
});

describe('first touch', () => {
  const direct = readSource('https://www.poddn.com/', '');
  const google = readSource('https://www.poddn.com/what-is-poddn', 'https://www.google.com/');
  const bing = readSource('https://www.poddn.com/vs/reddit', 'https://www.bing.com/');

  it('keeps the first source that came from somewhere', () => {
    const s = memStore();
    rememberFirstTouch(s, google, 1000);
    expect(rememberFirstTouch(s, bing, 2000).referrerHost).toBe('google.com');
  });
  it('lets a real source replace a stored direct visit', () => {
    const s = memStore();
    rememberFirstTouch(s, direct, 1000);
    expect(rememberFirstTouch(s, google, 2000)).toMatchObject({ referrerHost: 'google.com', at: 2000 });
  });
  it('expires after 30 days and survives bad storage', () => {
    const s = memStore();
    rememberFirstTouch(s, google, 1000);
    expect(readFirstTouch(s, 1000 + FIRST_TOUCH_TTL_MS + 1)).toBeNull();
    s.m.set(FIRST_TOUCH_KEY, '{oops');
    expect(readFirstTouch(s, 1000)).toBeNull();
  });
});

describe('isTrackedPath', () => {
  it('skips the team board and staff consoles', () => {
    expect(isTrackedPath('wwtb.poddn.com', '/')).toBe(false);
    expect(isTrackedPath('www.poddn.com', '/wwtb/x')).toBe(false);
    expect(isTrackedPath('www.poddn.com', '/admin')).toBe(false);
    expect(isTrackedPath('www.poddn.com', '/mod/queue')).toBe(false);
    expect(isTrackedPath('www.poddn.com', '/for/dads')).toBe(true);
  });
});
