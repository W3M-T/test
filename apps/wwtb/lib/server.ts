// Request-scoped helpers for pages and server actions. Imports next/* so it is app-only.
import 'server-only';
import { cookies, headers } from 'next/headers';
import { cache } from 'react';
import { getDb } from './db/index.ts';
import { memberForToken, secretsFromEnv, type Member } from './auth.ts';
import { now } from './clock.ts';
import { SESSION_COOKIE, SESSION_DAYS } from './config.ts';

export type SessionMember = Member & { session_id: number };

/** The signed-in member for this request, or null. Cached per request. */
export const currentMember = cache(async (): Promise<SessionMember | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return memberForToken(await getDb(), token, now(), secretsFromEnv());
});

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure: true,
    sameSite: 'lax' as const,
    path: '/',
    maxAge: SESSION_DAYS * 86_400,
  };
}

/**
 * Every change is a POST from our own pages. Next.js already rejects server actions whose Origin
 * host differs from the request host; this repeats the check explicitly and also refuses requests
 * with no Origin at all.
 */
export async function isSameOrigin(): Promise<boolean> {
  const h = await headers();
  const origin = h.get('origin');
  const host = h.get('x-forwarded-host') ?? h.get('host');
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host.split(',')[0]!.trim();
  } catch {
    return false;
  }
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get('x-real-ip') ?? h.get('x-forwarded-for')?.split(',')[0] ?? '').trim() || 'unknown';
}

export class ActionError extends Error {}

/** For server actions: same origin and a valid session (and admin role when asked). */
export async function requireActionMember(opts: { admin?: boolean } = {}): Promise<SessionMember> {
  if (!(await isSameOrigin())) throw new ActionError('Request refused.');
  const m = await currentMember();
  if (!m) throw new ActionError('Your session has ended. Sign in again.');
  if (opts.admin && m.role !== 'admin') throw new ActionError('Only the admin can do that.');
  return m;
}
