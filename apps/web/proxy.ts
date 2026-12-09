/**
 * 1. Signed-in people skip the landing page ("/" on poddn.com) and go back to what they last did:
 *    /listen, or /record if they were last recording (lib/resume.ts). Listening when there's no history.
 * 2. WWTB, the team board, is served from this app on wwtb.poddn.com: every page path on that host
 *    is rewritten to the /wwtb pages, with noindex, origin-only referrers, no-store and a nonce CSP. The
 *    /wwtb paths don't exist on the production poddn.com host.
 * Everything else is untouched; the matcher keeps the proxy off other Poddn pages and assets.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { hasSessionCookie } from '@/lib/auth';
import { MODE_COOKIE, startPath } from '@/lib/resume';
import { publicEnv } from '@/lib/env';
import { isWwtbHost, WWTB_HEADERS, wwtbCsp, wwtbPathsAllowedOn, wwtbRewritePath } from '@/lib/wwtb/host';

function hostOf(request: NextRequest): string | null {
  return request.headers.get('x-forwarded-host') ?? request.headers.get('host');
}

function wwtbPage(request: NextRequest, target: string): NextResponse {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const csp = wwtbCsp(nonce, publicEnv().supabaseUrl, {
    dev: process.env.NODE_ENV === 'development',
    https: request.nextUrl.protocol === 'https:',
  });
  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  headers.set('Content-Security-Policy', csp);
  const url = request.nextUrl.clone();
  url.pathname = target;
  const res = target === request.nextUrl.pathname
    ? NextResponse.next({ request: { headers } })
    : NextResponse.rewrite(url, { request: { headers } });
  res.headers.set('Content-Security-Policy', csp);
  for (const [k, v] of Object.entries(WWTB_HEADERS)) res.headers.set(k, v);
  return res;
}

export function proxy(request: NextRequest) {
  const host = hostOf(request);
  const path = request.nextUrl.pathname;

  if (isWwtbHost(host)) {
    const target = wwtbRewritePath(path);
    if (target) return wwtbPage(request, target);
    const res = NextResponse.next();
    for (const [k, v] of Object.entries(WWTB_HEADERS)) res.headers.set(k, v);
    return res;
  }

  if (path === '/wwtb' || path.startsWith('/wwtb/')) {
    if (!wwtbPathsAllowedOn(host)) return new NextResponse('Not found', { status: 404, headers: { 'X-Robots-Tag': 'noindex' } });
    return wwtbPage(request, path);
  }

  if (path === '/' && hasSessionCookie(request.cookies.getAll())) {
    const url = request.nextUrl.clone();
    url.pathname = startPath(request.cookies.get(MODE_COOKIE)?.value);
    const res = NextResponse.redirect(url, 307);
    res.headers.set('Cache-Control', 'private, no-store');
    return res;
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    '/',
    '/wwtb',
    '/wwtb/:path*',
    // Every path on the WWTB host except static build assets.
    { source: '/((?!_next/static|_next/image).*)', has: [{ type: 'host', value: '(wwtb\\.poddn\\.com|wwtb\\.localhost)' }] },
  ],
};
