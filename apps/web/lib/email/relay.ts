/**
 * Poddn email relay: the worker builds the email digests (services/worker/src/email/digest.ts)
 * and posts them here; this sends them with the site's RESEND_API_KEY, so the key stays on Vercel.
 *
 * Same scheme as the WWTB relay (lib/wwtb/email-relay.ts), with its own token: the worker proves
 * who it is with an HMAC both sides derive from SUPABASE_SERVICE_ROLE_KEY. The sender and reply-to
 * are fixed here, and each email's unsubscribe link must be this site's signed one-click link.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export const RELAY_MAX_EMAILS = 100;
const MAX_BODY_BYTES = 4_000_000;

export interface PoddnRelayEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  unsubscribe: string;
}

export interface PoddnRelayDeps {
  token: string;
  resendApiKey: string;
  from: string;
  replyTo: string;
  /** Unsubscribe links must start with this: https://www.poddn.com/api/email/unsubscribe? */
  unsubscribePrefix: string;
  fetch?: typeof fetch;
}

export function poddnRelayToken(serviceRoleKey: string): string {
  return serviceRoleKey ? createHmac('sha256', serviceRoleKey).update('poddn-email-relay-v1').digest('hex') : '';
}

export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://www.poddn.com').replace(/\/+$/, '');
}

export function poddnRelayDepsFromEnv(): PoddnRelayDeps {
  return {
    token: poddnRelayToken(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? ''),
    resendApiKey: process.env.RESEND_API_KEY?.trim() ?? '',
    from: process.env.NOTIFY_EMAIL_FROM?.trim() || 'Poddn <hello@poddn.com>',
    replyTo: process.env.EMAIL_REPLY_TO?.trim() || 'support@poddn.com',
    unsubscribePrefix: `${siteUrl()}/api/email/unsubscribe?`,
  };
}

const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/;

function sameToken(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function parsePoddnRelayBody(body: unknown, unsubscribePrefix: string): PoddnRelayEmail[] | string {
  const emails = (body as { emails?: unknown } | null)?.emails;
  if (!Array.isArray(emails) || emails.length === 0) return 'emails must be a non-empty list';
  if (emails.length > RELAY_MAX_EMAILS) return `at most ${RELAY_MAX_EMAILS} emails at once`;
  const out: PoddnRelayEmail[] = [];
  for (const e of emails as Record<string, unknown>[]) {
    const { to, subject, html, text, unsubscribe } = e ?? {};
    if (typeof to !== 'string' || to.length > 254 || !EMAIL_RE.test(to)) return 'bad recipient';
    if (typeof subject !== 'string' || !subject.trim() || subject.length > 200 || /[\r\n]/.test(subject)) return 'bad subject';
    if (typeof html !== 'string' || html.length > 200_000) return 'bad html';
    if (typeof text !== 'string' || text.length > 50_000) return 'bad text';
    if (typeof unsubscribe !== 'string' || !unsubscribe.startsWith(unsubscribePrefix) || unsubscribe.length > 500 || /[\s<>]/.test(unsubscribe)) {
      return 'bad unsubscribe link';
    }
    out.push({ to, subject, html, text, unsubscribe });
  }
  return out;
}

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export async function handlePoddnRelay(req: Request, deps: PoddnRelayDeps): Promise<Response> {
  if (!deps.token || !deps.resendApiKey) return json({ error: 'email relay is not configured' }, 503);
  const auth = req.headers.get('authorization') ?? '';
  const given = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!given || !sameToken(given, deps.token)) return json({ error: 'unauthorized' }, 401);

  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return json({ error: 'too large' }, 413);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  const emails = parsePoddnRelayBody(body, deps.unsubscribePrefix);
  if (typeof emails === 'string') return json({ error: emails }, 400);

  const res = await (deps.fetch ?? fetch)('https://api.resend.com/emails/batch', {
    method: 'POST',
    headers: { Authorization: `Bearer ${deps.resendApiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(emails.map((e) => ({
      from: deps.from,
      to: [e.to],
      reply_to: deps.replyTo,
      subject: e.subject,
      html: e.html,
      text: e.text,
      // One-click unsubscribe (RFC 8058): mail apps POST to the link; people who click it get a page.
      headers: { 'List-Unsubscribe': `<${e.unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    }))),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { message?: string } | null;
    return json({ error: `resend ${res.status}: ${err?.message ?? 'send failed'}` }, 502);
  }
  return json({ sent: emails.length }, 200);
}
