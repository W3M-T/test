/**
 * WWTB is served from the Poddn web app on its own host, wwtb.poddn.com (a CNAME to the same
 * Vercel project), the way /admin serves the dashboard. On that host every page path is rewritten
 * to the /wwtb pages; a few Poddn paths pass through because sign-in needs them (password reset
 * links, the auth APIs, auth callbacks) and Next.js needs its assets. Poddn's open sign-up page
 * does not: on this host new people join with a team code.
 */
import { EMBED_ORIGINS } from './embeds';

export const DEFAULT_WWTB_HOST = 'wwtb.poddn.com';

/** Hosts that serve WWTB: wwtb.poddn.com, plus wwtb.localhost for local work. */
export const WWTB_HOSTS = [DEFAULT_WWTB_HOST, 'wwtb.localhost'];

export function isWwtbHost(host: string | null | undefined): boolean {
  if (!host) return false;
  const name = host.split(',')[0]!.trim().toLowerCase().replace(/:\d+$/, '');
  return WWTB_HOSTS.includes(name);
}

/**
 * The /wwtb paths themselves are only for local development and preview deployments; on the
 * production poddn.com host they don't exist (WWTB lives at wwtb.poddn.com).
 */
export function wwtbPathsAllowedOn(host: string | null | undefined, env: Record<string, string | undefined> = process.env): boolean {
  if (isWwtbHost(host)) return true;
  return env.NODE_ENV !== 'production' || (!!env.VERCEL_ENV && env.VERCEL_ENV !== 'production');
}

const PASS_THROUGH = [/^\/_next\//, /^\/api\/auth\//, /^\/auth\//, /^\/forgot-password\/?$/, /^\/reset-password\/?$/, /^\/favicon\.ico$/, /^\/icon[\w.-]*$/, /^\/apple-icon[\w.-]*$/];

/**
 * Where a request on the WWTB host goes: an internal /wwtb path, or null to serve the Poddn path
 * as is. "/" → "/wwtb", "/rundown" → "/wwtb/rundown", "/robots.txt" → "/wwtb/robots.txt".
 */
export function wwtbRewritePath(pathname: string): string | null {
  if (PASS_THROUGH.some((re) => re.test(pathname))) return null;
  if (pathname === '/wwtb' || pathname.startsWith('/wwtb/')) return pathname;
  return pathname === '/' ? '/wwtb' : `/wwtb${pathname}`;
}

/** Link prefix inside WWTB pages: "" on the WWTB host, "/wwtb" anywhere else (local dev). */
export function wwtbBase(host: string | null | undefined): string {
  return isWwtbHost(host) ? '' : '/wwtb';
}

/** Security headers on every WWTB response. */
export const WWTB_HEADERS: Record<string, string> = {
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  // Not no-referrer: Google's sign-in frame must see the page's origin. Cross-site requests still
  // get only the origin (no path or ?code=).
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Cache-Control': 'no-store, max-age=0',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

/**
 * A strict CSP for WWTB pages: scripts only with this request's nonce (Google's sign-in script is
 * loaded by our own nonced code, which 'strict-dynamic' allows); data only from Supabase, plus
 * accounts.google.com for the "Continue with Google" button's frame, styles and token request.
 * Images from the page itself or Supabase Storage (team chat photos, via signed links).
 */
export function wwtbCsp(nonce: string, supabaseUrl: string, opts: { dev?: boolean; https?: boolean } = {}): string {
  let supa = '';
  let origin = '';
  try {
    const u = new URL(supabaseUrl);
    origin = ` ${u.origin}`;
    supa = ` ${u.origin} wss://${u.host}`;
  } catch {
    // no Supabase configured
  }
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${opts.dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
    // Chat photos are shown from short-lived signed Supabase Storage links; picture links posted
    // in the chat show the picture from wherever it is (https only).
    `img-src 'self' data: blob: https:${origin}`,
    "font-src 'self'",
    `connect-src 'self'${supa} https://accounts.google.com/gsi/`,
    // The service worker (push notifications); 'strict-dynamic' above would otherwise refuse it.
    "worker-src 'self'",
    "manifest-src 'self'",
    // Videos, songs and podcasts posted in the chat play here once tapped (lib/wwtb/embeds.ts).
    `frame-src https://accounts.google.com/gsi/ ${EMBED_ORIGINS.join(' ')}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(opts.https ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
}
