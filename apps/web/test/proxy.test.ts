import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { hasSessionCookie } from '@/lib/auth';
import { config, proxy } from '@/proxy';

const req = (cookie?: string, path = '/') =>
  new NextRequest(`https://www.poddn.com${path}`, { headers: cookie ? { cookie } : {} });

describe('hasSessionCookie', () => {
  it('sees a Supabase session cookie, whole or split into chunks', () => {
    expect(hasSessionCookie([{ name: 'sb-hrfclqvdkhvrnhpmsnfm-auth-token', value: 'base64-abc' }])).toBe(true);
    expect(hasSessionCookie([{ name: 'sb-hrfclqvdkhvrnhpmsnfm-auth-token.0', value: 'base64-abc' }])).toBe(true);
  });
  it('ignores empty values, the PKCE verifier and unrelated cookies', () => {
    expect(hasSessionCookie([{ name: 'sb-hrfclqvdkhvrnhpmsnfm-auth-token', value: '' }])).toBe(false);
    expect(hasSessionCookie([{ name: 'sb-hrfclqvdkhvrnhpmsnfm-auth-token-code-verifier', value: 'x' }])).toBe(false);
    expect(hasSessionCookie([{ name: 'theme', value: 'dark' }])).toBe(false);
    expect(hasSessionCookie([])).toBe(false);
  });
});

describe('proxy: signed-in visitors start on /record', () => {
  it('runs on the landing page (and on WWTB paths; see wwtb.test.tsx), not on other pages', () => {
    expect(config.matcher[0]).toBe('/');
    expect(config.matcher.filter((m) => typeof m === 'string')).toEqual(['/', '/wwtb', '/wwtb/:path*']);
  });
  it('leaves other pages alone', () => {
    const res = proxy(req('sb-hrfclqvdkhvrnhpmsnfm-auth-token=base64-abc', '/record'));
    expect(res.headers.get('location')).toBeNull();
  });
  it('redirects a signed-in visit to "/" to /record, keeping the query, uncached', () => {
    const res = proxy(req('sb-hrfclqvdkhvrnhpmsnfm-auth-token=base64-abc', '/?utm_source=x'));
    expect(res.status).toBe(307);
    const to = new URL(res.headers.get('location')!);
    expect(to.pathname).toBe('/record');
    expect(to.searchParams.get('utm_source')).toBe('x');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });
  it('lets logged-out visitors (and search engines) see the landing page', () => {
    const res = proxy(req());
    expect(res.headers.get('location')).toBeNull();
    expect(res.headers.get('x-middleware-next')).toBe('1');
  });
});
