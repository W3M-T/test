// One sign-in for poddn.com and wwtb.poddn.com: shared cookie domain on production hosts only, and
// a one-time move of an older host-only session onto it.
import { describe, expect, it } from 'vitest';
import { moveSessionToSharedDomain, sessionCookieDomain } from '@/lib/session-domain';

describe('session cookie domain', () => {
  it('shares across poddn.com and its subdomains only', () => {
    expect(sessionCookieDomain('www.poddn.com')).toBe('.poddn.com');
    expect(sessionCookieDomain('wwtb.poddn.com')).toBe('.poddn.com');
    expect(sessionCookieDomain('poddn.com')).toBe('.poddn.com');
    expect(sessionCookieDomain('WWTB.Poddn.com:443')).toBe('.poddn.com');
    expect(sessionCookieDomain('localhost')).toBeUndefined();
    expect(sessionCookieDomain('poddn-git-x-w3-m-dev.vercel.app')).toBeUndefined();
    expect(sessionCookieDomain('evilpoddn.com')).toBeUndefined();
    expect(sessionCookieDomain('poddn.com.evil.io')).toBeUndefined();
    expect(sessionCookieDomain(null)).toBeUndefined();
  });

  it('moves a host-only session to the shared domain once', () => {
    const writes: string[] = [];
    const doc = {
      get cookie() { return 'other=1; sb-abc123-auth-token.0=part0; sb-abc123-auth-token.1=part1; sb-abc123-auth-token.0=stale'; },
      set cookie(v: string) { writes.push(v); },
    };
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    moveSessionToSharedDomain(doc, storage, '.poddn.com', true);
    expect(writes).toEqual([
      'sb-abc123-auth-token.0=; Max-Age=0; Path=/',
      'sb-abc123-auth-token.0=part0; Domain=.poddn.com; Path=/; Max-Age=34560000; SameSite=Lax; Secure',
      'sb-abc123-auth-token.1=; Max-Age=0; Path=/',
      'sb-abc123-auth-token.1=part1; Domain=.poddn.com; Path=/; Max-Age=34560000; SameSite=Lax; Secure',
    ]);
    moveSessionToSharedDomain(doc, storage, '.poddn.com', true);
    expect(writes).toHaveLength(4);
  });
});
