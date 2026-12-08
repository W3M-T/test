/**
 * One-click unsubscribe for Poddn email digests. The worker signs each link with a key derived
 * from SUPABASE_SERVICE_ROLE_KEY (services/worker/src/email/digest.ts, unsubscribeToken); this
 * checks it and turns that account's emails off. Server-only.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function unsubscribeToken(serviceRoleKey: string, userId: string): string {
  return createHmac('sha256', serviceRoleKey).update(`poddn-email-unsubscribe-v1:${userId}`).digest('hex').slice(0, 32);
}

/** Whether (u, t) is a link we made. */
export function validUnsubscribe(serviceRoleKey: string, u: string | null, t: string | null): u is string {
  if (!serviceRoleKey || !u || !t || !UUID.test(u) || !/^[0-9a-f]{32}$/.test(t)) return false;
  const a = Buffer.from(t);
  const b = Buffer.from(unsubscribeToken(serviceRoleKey, u.toLowerCase()));
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Turns every email off for the account. True when done. */
export async function unsubscribe(userId: string, env: { url: string; serviceRoleKey: string }, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const res = await fetchImpl(`${env.url}/rest/v1/rpc/email_unsubscribe`, {
    method: 'POST',
    headers: {
      apikey: env.serviceRoleKey,
      Authorization: `Bearer ${env.serviceRoleKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ p_user: userId.toLowerCase() }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) return false;
  return (await res.json().catch(() => false)) === true;
}
