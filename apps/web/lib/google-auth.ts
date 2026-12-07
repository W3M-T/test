/**
 * "Continue with Google" on the web: Supabase's OAuth redirect (Google → Supabase's
 * /auth/v1/callback → our /auth/callback, which swaps the code for the session cookies).
 * Off until NEXT_PUBLIC_GOOGLE_AUTH=on, which is set once the Google provider is configured in
 * Supabase (docs/social-sign-in-setup.md). Google emails are verified, so Supabase links a Google
 * sign-in to an existing Poddn account with the same email; new accounts finish profile setup
 * (username, age) on /login like any new account.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { safeNext } from './auth';

export function googleAuthEnabled(): boolean {
  return process.env.NEXT_PUBLIC_GOOGLE_AUTH === 'on';
}

/** Where Google sends people back to: our callback on this same host, carrying `next`. */
export function googleRedirectTo(origin: string, next: string | null | undefined): string {
  const u = new URL('/auth/callback', origin);
  u.searchParams.set('next', safeNext(next));
  return u.toString();
}

export async function startGoogleSignIn(sb: SupabaseClient, next: string | null | undefined): Promise<string | null> {
  const { error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: googleRedirectTo(window.location.origin, next), queryParams: { prompt: 'select_account' } },
  });
  return error ? error.message : null;
}
