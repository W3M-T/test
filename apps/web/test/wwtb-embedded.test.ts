// WWTB inside the Poddn app: the page uses the app's token, asks the app for a fresh one near
// expiry (never refreshing by itself), and is only "embedded" with both the token and the bridge.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appToken, appUser, isEmbedded, tokenClaims } from '@/lib/wwtb/embedded';

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (claims: Record<string, unknown>) => `${b64({ alg: 'HS256' })}.${b64(claims)}.sig`;

type W = Record<string, unknown> & { __PODDN_APP__?: { token: string; v: number }; __poddnSetToken?: (t: string) => void };
let posted: string[];

beforeEach(() => {
  posted = [];
  (globalThis as unknown as { window: W }).window = globalThis as unknown as W;
  (globalThis as unknown as W).ReactNativeWebView = { postMessage: (m: string) => posted.push(m) };
});
afterEach(() => {
  const g = globalThis as unknown as W;
  delete g.__PODDN_APP__;
  delete g.__poddnSetToken;
  delete g.ReactNativeWebView;
  delete (g as Record<string, unknown>).window;
});

describe('WWTB in the Poddn app', () => {
  it('reads who is signed in from the token', () => {
    const t = jwt({ sub: 'u1', email: 'a@b.co', exp: 2_000_000_000 });
    expect(tokenClaims(t)).toMatchObject({ sub: 'u1', email: 'a@b.co' });
    expect(tokenClaims('nope')).toBeNull();
    (globalThis as unknown as W).__PODDN_APP__ = { token: t, v: 1 };
    expect(isEmbedded()).toBe(true);
    expect(appUser()).toEqual({ id: 'u1', email: 'a@b.co' });
  });

  it('is not embedded without the app bridge', () => {
    (globalThis as unknown as W).__PODDN_APP__ = { token: jwt({ sub: 'u1' }), v: 1 };
    delete (globalThis as unknown as W).ReactNativeWebView;
    expect(isEmbedded()).toBe(false);
  });

  it('uses a good token as is', async () => {
    const t = jwt({ sub: 'u1', exp: Math.floor(Date.now() / 1000) + 3600 });
    (globalThis as unknown as W).__PODDN_APP__ = { token: t, v: 1 };
    expect(await appToken()).toBe(t);
    expect(posted).toEqual([]);
  });

  it('asks the app for a fresh token near expiry', async () => {
    const old = jwt({ sub: 'u1', exp: Math.floor(Date.now() / 1000) + 10 });
    const fresh = jwt({ sub: 'u1', exp: Math.floor(Date.now() / 1000) + 3600 });
    (globalThis as unknown as W).__PODDN_APP__ = { token: old, v: 1 };
    const pending = appToken();
    expect(posted).toEqual([JSON.stringify({ type: 'token' })]);
    (globalThis as unknown as W).__poddnSetToken!(fresh);
    expect(await pending).toBe(fresh);
    expect(await appToken()).toBe(fresh);
    expect(posted).toHaveLength(1);
  });
});
