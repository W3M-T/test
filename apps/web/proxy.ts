/**
 * Signed-in people start on /record, not the landing page. Only "/" is matched, so every other
 * page, asset and API route is untouched, and logged-out visitors (and search engines) still get
 * the static landing page.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { DEFAULT_AFTER_LOGIN, hasSessionCookie } from '@/lib/auth';

export function proxy(request: NextRequest) {
  if (!hasSessionCookie(request.cookies.getAll())) return NextResponse.next();
  const url = request.nextUrl.clone();
  url.pathname = DEFAULT_AFTER_LOGIN;
  const res = NextResponse.redirect(url, 307);
  res.headers.set('Cache-Control', 'private, no-store');
  return res;
}

export const config = { matcher: '/' };
