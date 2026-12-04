/**
 * Browser side of password auth. Email logins go straight to Supabase; username logins go
 * through /api/auth/login (the email behind a username never reaches the browser) and the
 * returned session is adopted here.
 */
import type { HandleCheck } from '@poddn/core';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { EMAIL_RE, friendlyAuthError } from '@/lib/auth';

export type AuthOutcome = { ok: true; user: User } | { ok: false; error: string; code?: string };
export interface ApiResult { ok: boolean; error?: string; code?: string; field?: string; suggestions?: string[]; [k: string]: unknown }

export async function postJson(path: string, body: Record<string, unknown>): Promise<ApiResult> {
  try {
    const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = (await res.json().catch(() => null)) as ApiResult | null;
    return data ?? { ok: false, error: res.ok ? 'Unexpected response.' : `Something went wrong (${res.status}). Try again.` };
  } catch {
    return { ok: false, error: 'You look offline. Check your connection and try again.' };
  }
}

export const looksLikeEmail = (identifier: string) => identifier.trim().indexOf('@') > 0;

export async function passwordSignIn(sb: SupabaseClient, identifier: string, password: string): Promise<AuthOutcome> {
  const id = identifier.trim();
  // "@maya" is a username; "maya@example.com" is an email.
  if (looksLikeEmail(id)) {
    if (!EMAIL_RE.test(id)) return { ok: false, error: 'Enter a valid email address, or your username.' };
    const { data, error } = await sb.auth.signInWithPassword({ email: id.toLowerCase(), password });
    if (error || !data.user) {
      const unconfirmed = /not confirmed/i.test(error?.message ?? '');
      return { ok: false, error: friendlyAuthError(error?.message ?? 'Invalid login credentials'), code: unconfirmed ? 'unconfirmed' : 'invalid' };
    }
    return { ok: true, user: data.user };
  }
  const res = await postJson('/api/auth/login', { handle: id, password });
  const session = res.session as { access_token: string; refresh_token: string } | undefined;
  if (!res.ok || !session) return { ok: false, error: res.error ?? 'Logging in didn’t work. Try again.', code: res.code };
  const { data, error } = await sb.auth.setSession(session);
  if (error || !data.user) return { ok: false, error: friendlyAuthError(error?.message) };
  return { ok: true, user: data.user };
}

export async function checkHandleAvailable(handle: string): Promise<HandleCheck | null> {
  try {
    const res = await fetch(`/api/auth/handle?h=${encodeURIComponent(handle)}`, { cache: 'no-store' });
    const data = (await res.json()) as { ok: boolean; check?: HandleCheck };
    return data.ok && data.check ? data.check : null;
  } catch {
    return null;
  }
}
