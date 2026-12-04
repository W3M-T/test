/**
 * GET /auth/callback — finishes a sign-in started from an email *link* (Supabase's default
 * email templates send a link; /login also accepts the 6-digit code). Handles both shapes:
 *   ?code=…                      PKCE (the browser client stored the verifier in a cookie)
 *   ?token_hash=…&type=magiclink  templates that link straight here with {{ .TokenHash }}
 * The session cookies are written onto the redirect, then /login finishes profile setup.
 */
import { createServerClient } from '@supabase/ssr';
import type { EmailOtpType } from '@supabase/supabase-js';
import { NextResponse, type NextRequest } from 'next/server';
import { safeNext } from './auth';
import { publicEnv } from './env';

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
  return createServerClient(supabaseUrl, supabaseAnonKey, {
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
  const next = safeNext(url.searchParams.get('next'));
  const toLogin = (params: Record<string, string>) => {
    const dest = new URL('/login', url.origin);
    dest.searchParams.set('next', next);
    for (const [k, v] of Object.entries(params)) dest.searchParams.set(k, v);
    return dest;
  };

  // Supabase redirects here with ?error=…&error_description=… when a link is expired or reused.
  const providerError = url.searchParams.get('error_description') ?? url.searchParams.get('error');
  if (providerError) return NextResponse.redirect(toLogin({ error: providerError.slice(0, 200) }));

  const code = url.searchParams.get('code');
  const tokenHash = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type') as EmailOtpType | null;
  if (!code && !(tokenHash && type && OTP_TYPES.has(type))) {
    return NextResponse.redirect(toLogin({ error: 'That sign-in link is incomplete. Request a new code.' }));
  }

  // Cookies are written onto this response, so build it first and only swap the location on failure.
  const res = NextResponse.redirect(toLogin({ done: '1' }));
  const client = makeClient(req, res);
  if (!client) return NextResponse.redirect(toLogin({ error: 'Sign-in isn’t configured on this deployment.' }));

  const { error } = code
    ? await client.auth.exchangeCodeForSession(code)
    : await client.auth.verifyOtp({ token_hash: tokenHash!, type: type! });
  if (error) {
    const msg = /code verifier|both auth code and code verifier/i.test(error.message)
      ? 'Open the sign-in link in the same browser you requested it from, or type the 6-digit code instead.'
      : error.message;
    return NextResponse.redirect(toLogin({ error: msg.slice(0, 200) }));
  }
  return res;
}
