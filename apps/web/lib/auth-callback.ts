/**
 * GET /auth/callback — the one-tap link in our emails (the pages also take the 6-digit code):
 *   ?token_hash=…&type=signup     confirm a new account → /login finishes profile setup
 *   ?token_hash=…&type=recovery   password reset        → /reset-password picks a new one
 *   ?code=…                       PKCE (OAuth-style flows), kept for completeness
 * The session cookies are written onto the redirect.
 */
import { createServerClient } from '@supabase/ssr';
import type { EmailOtpType } from '@supabase/supabase-js';
import { NextResponse, type NextRequest } from 'next/server';
import { LINK_MESSAGES, safeNext } from './auth';
import { sessionCookieDomain } from './session-domain';
import { publicEnv } from './env';
import { isWwtbHost } from './wwtb/host';

const OTP_TYPES = new Set<EmailOtpType>(['magiclink', 'signup', 'email', 'invite', 'recovery', 'email_change']);

type AuthResult = Promise<{ error: { message: string } | null }>;
export interface CallbackAuth {
  exchangeCodeForSession(code: string): AuthResult;
  verifyOtp(params: { token_hash: string; type: EmailOtpType }): AuthResult;
}
export type CallbackClientFactory = (req: NextRequest, res: NextResponse) => { auth: CallbackAuth } | null;

export const supabaseCallbackClient: CallbackClientFactory = (req, res) => {
  const { supabaseUrl, supabaseAnonKey } = publicEnv();
  if (!supabaseUrl || !supabaseAnonKey) return null;
  // The same shared domain the browser uses, so a sign-in link works on both sites.
  const domain = sessionCookieDomain(req.headers.get('x-forwarded-host') ?? req.headers.get('host'));
  return createServerClient(supabaseUrl, supabaseAnonKey, {
    ...(domain ? { cookieOptions: { domain } } : {}),
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list) => {
        for (const { name, value, options } of list) res.cookies.set(name, value, options);
      },
    },
  }) as unknown as { auth: CallbackAuth };
};

export async function handleAuthCallback(req: NextRequest, makeClient: CallbackClientFactory = supabaseCallbackClient): Promise<NextResponse> {
  const url = req.nextUrl;
  // On wwtb.poddn.com (Continue with Google there) people go back to the board, whose gate takes
  // over (roster check, team code); Poddn's /login page doesn't exist on that host.
  const wwtb = isWwtbHost(req.headers.get('x-forwarded-host') ?? req.headers.get('host'));
  const next = safeNext(url.searchParams.get('next'), wwtb ? '/' : undefined);
  const type = url.searchParams.get('type') as EmailOtpType | null;
  // A failed reset link goes back to "Forgot password" so a new code is one tap away.
  const failPage = type === 'recovery' ? '/forgot-password' : '/login';
  const toLogin = (params: Record<string, string>, page = params.error ? failPage : '/login') => {
    // WWTB has no /login: sign-ins go back to the board. Password-reset pages exist there (they
    // pass through), so a reset link still lands on /reset-password or /forgot-password.
    if (wwtb && page === '/login') return new URL(params.error ? '/' : next, url.origin);
    const dest = new URL(page, url.origin);
    dest.searchParams.set('next', next);
    for (const [k, v] of Object.entries(params)) dest.searchParams.set(k, v);
    return dest;
  };

  // Supabase redirects here with ?error=…&error_description=… when a link is expired or reused.
  const providerError = url.searchParams.get('error_description') ?? url.searchParams.get('error');
  if (providerError) return NextResponse.redirect(toLogin({ error: providerError.slice(0, 200) }));

  const code = url.searchParams.get('code');
  const tokenHash = url.searchParams.get('token_hash');
  if (!code && !(tokenHash && type && OTP_TYPES.has(type))) {
    return NextResponse.redirect(toLogin({ error: LINK_MESSAGES.incomplete }));
  }

  // Cookies are written onto this response, so build it first and only swap the location on failure.
  const res = NextResponse.redirect(type === 'recovery' && !code ? toLogin({}, '/reset-password') : toLogin({ done: '1' }));
  const client = makeClient(req, res);
  if (!client) return NextResponse.redirect(toLogin({ error: LINK_MESSAGES.config }));

  const { error } = code
    ? await client.auth.exchangeCodeForSession(code)
    : await client.auth.verifyOtp({ token_hash: tokenHash!, type: type! });
  if (error) {
    const msg = /code verifier|both auth code and code verifier/i.test(error.message)
      ? LINK_MESSAGES.verifier
      : error.message;
    return NextResponse.redirect(toLogin({ error: msg.slice(0, 200) }));
  }
  return res;
}
