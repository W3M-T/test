/**
 * WWTB email relay: the worker builds WWTB emails (chat digests, board updates) and posts them here,
 * and this sends them with the site's RESEND_API_KEY. That keeps one Resend key, on Vercel, instead
 * of a second copy on the worker.
 *
 * The worker proves who it is with a token both sides derive from SUPABASE_SERVICE_ROLE_KEY (which
 * they already share), so the service key itself never goes over the wire. The sender, reply-to and
 * unsubscribe link are fixed here; the worker only chooses recipients and content.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export const RELAY_MAX_EMAILS = 100;
const MAX_BODY_BYTES = 4_000_000;

export interface RelayEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface RelayDeps {
  /** Expected bearer token: relayToken(service key). Empty: relay off. */
  token: string;
  resendApiKey: string;
  from: string;
  settingsUrl: string;
  fetch?: typeof fetch;
}

/** The bearer token the worker sends. Same function on both sides. */
export function relayToken(serviceRoleKey: string): string {
  return serviceRoleKey ? createHmac('sha256', serviceRoleKey).update('wwtb-email-relay-v1').digest('hex') : '';
}

export function relayDepsFromEnv(): RelayDeps {
  return {
    token: relayToken(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? ''),
    resendApiKey: process.env.RESEND_API_KEY?.trim() ?? '',
    from: process.env.WWTB_EMAIL_FROM?.trim() || 'WWTB <wwtb@poddn.com>',
    settingsUrl: 'https://wwtb.poddn.com/settings',
  };
}

const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/;

function sameToken(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Checks the batch; returns the emails or what's wrong with them. */
export function parseRelayBody(body: unknown): RelayEmail[] | string {
  const emails = (body as { emails?: unknown } | null)?.emails;
  if (!Array.isArray(emails) || emails.length === 0) return 'emails must be a non-empty list';
  if (emails.length > RELAY_MAX_EMAILS) return `at most ${RELAY_MAX_EMAILS} emails at once`;
  const out: RelayEmail[] = [];
  for (const e of emails as Record<string, unknown>[]) {
    const { to, subject, html, text } = e ?? {};
    if (typeof to !== 'string' || to.length > 254 || !EMAIL_RE.test(to)) return 'bad recipient';
    if (typeof subject !== 'string' || !subject.trim() || subject.length > 200 || /[\r\n]/.test(subject)) return 'bad subject';
    if (typeof html !== 'string' || html.length > 200_000) return 'bad html';
    if (typeof text !== 'string' || text.length > 50_000) return 'bad text';
    out.push({ to, subject, html, text });
  }
  return out;
}

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export async function handleRelay(req: Request, deps: RelayDeps): Promise<Response> {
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
  const emails = parseRelayBody(body);
  if (typeof emails === 'string') return json({ error: emails }, 400);

  const res = await (deps.fetch ?? fetch)('https://api.resend.com/emails/batch', {
    method: 'POST',
    headers: { Authorization: `Bearer ${deps.resendApiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(emails.map((e) => ({
      from: deps.from,
      to: [e.to],
      subject: e.subject,
      html: e.html,
      text: e.text,
      headers: { 'List-Unsubscribe': `<${deps.settingsUrl}>` },
    }))),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { message?: string } | null;
    return json({ error: `resend ${res.status}: ${err?.message ?? 'send failed'}` }, 502);
  }
  return json({ sent: emails.length }, 200);
}
