/**
 * Poddn email: a short digest of activity someone hasn't seen yet (replies, comments, follows,
 * account notices; likes only if they ask). The database decides who is due and when
 * (claim_email_digests: 30 minutes unread, at most one every 6 hours, their email choices); this
 * builds the emails and sends them through the web app's relay, which holds the Resend key.
 *
 * Every email carries a one-click unsubscribe link signed with a secret both sides derive from the
 * service key (see unsubscribeToken here and apps/web/lib/email/unsubscribe.ts).
 */
import { createHmac } from 'node:crypto';
import { errorMessage, type Logger, silentLogger } from '../log';
import { pushCopy, webPath, type PushType } from '../push';
import type { Db } from '../supabase';

export interface DigestItem {
  type: PushType;
  message: string | null;
  created_at: string;
  actor_name: string | null;
  actor_handle: string | null;
  blurb_id: string | null;
  blurb_title: string | null;
}

export interface Digest {
  user_id: string;
  email: string;
  handle: string;
  name: string;
  count: number;
  items: DigestItem[];
}

export interface PoddnEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** One-click unsubscribe link for this person. */
  unsubscribe: string;
}

export interface PoddnMailer {
  send(emails: PoddnEmail[]): Promise<void>;
}

/** Same on the web app: proves an unsubscribe link was made by us for this account. */
export function unsubscribeToken(serviceRoleKey: string, userId: string): string {
  return createHmac('sha256', serviceRoleKey).update(`poddn-email-unsubscribe-v1:${userId}`).digest('hex').slice(0, 32);
}

/** The worker's bearer token for the web app's Poddn email relay (apps/web/lib/email/relay.ts). */
export function poddnRelayToken(serviceRoleKey: string): string {
  return createHmac('sha256', serviceRoleKey).update('poddn-email-relay-v1').digest('hex');
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function digestSubject(d: Pick<Digest, 'count' | 'items'>): string {
  const first = d.items[0];
  if (!first) return 'New on Poddn';
  const lead = first.type === 'moderation' ? 'An update about your Poddn account' : pushCopy(first).title;
  return d.count > 1 ? `${lead}, and ${d.count - 1} more` : lead;
}

export function digestEmail(d: Digest, site: string, unsubscribe: string): PoddnEmail {
  const subject = digestSubject(d);
  const rows = d.items.map((i) => {
    const copy = pushCopy(i);
    return { title: copy.title, body: copy.body ?? '', url: `${site}${webPath(i)}` };
  });
  const more = d.count - d.items.length;
  const settings = `${site}/settings`;
  const text = [
    `Hi ${d.name},`,
    '',
    `Here's what happened on Poddn while you were away:`,
    '',
    ...rows.map((r) => `- ${r.title}${r.body ? ` ${r.body}` : ''}\n  ${r.url}`),
    ...(more > 0 ? ['', `And ${more} more in your inbox.`] : []),
    '',
    `Open Poddn: ${site}/listen`,
    '',
    `Choose which emails you get: ${settings}`,
    `Stop these emails: ${unsubscribe}`,
  ].join('\n');

  const rowHtml = rows.map((r) => `<tr><td style="padding:12px 0;border-top:1px solid #1d2026;font-family:${FONT};">
<a href="${esc(r.url)}" style="color:#ffffff;text-decoration:none;font-size:15px;line-height:1.45;font-weight:600;">${esc(r.title)}</a>${r.body ? `<div style="margin-top:2px;font-size:14px;line-height:1.45;color:#a6adbb;">${esc(r.body)}</div>` : ''}
</td></tr>`).join('');
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<title>${esc(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#050505;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#050505;">
<tr><td align="center" style="padding:40px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#0e0f12;border:1px solid #1d2026;border-radius:20px;">
<tr><td style="padding:32px 32px 8px;font-family:${FONT};">
<img src="${esc(site)}/icon-192.png" width="44" height="44" alt="Poddn" style="display:block;border-radius:12px;">
<h1 style="margin:20px 0 6px;font-size:21px;line-height:1.3;font-weight:700;color:#ffffff;">While you were away</h1>
<p style="margin:0 0 8px;font-size:15px;line-height:1.5;color:#a6adbb;">Hi ${esc(d.name)}, here's what's new on Poddn.</p>
</td></tr>
<tr><td style="padding:0 32px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rowHtml}</table>
${more > 0 ? `<p style="margin:4px 0 0;font-family:${FONT};font-size:14px;color:#a6adbb;">And ${more} more in your inbox.</p>` : ''}</td></tr>
<tr><td style="padding:24px 32px 32px;font-family:${FONT};">
<a href="${esc(site)}/listen" style="display:inline-block;background:#11e8f9;color:#001018;font-weight:700;font-size:15px;text-decoration:none;padding:12px 22px;border-radius:999px;">Open Poddn</a>
<p style="margin:24px 0 0;font-size:12.5px;line-height:1.5;color:#6b7280;">You get this because of your Poddn email settings. <a href="${esc(settings)}" style="color:#a6adbb;">Choose which emails you get</a> or <a href="${esc(unsubscribe)}" style="color:#a6adbb;">stop these emails</a>.</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
  return { to: d.email, subject, text, html, unsubscribe };
}

export function createPoddnRelayMailer(url: string, token: string, fetchImpl: typeof fetch = fetch): PoddnMailer {
  return {
    async send(emails) {
      for (let i = 0; i < emails.length; i += 100) {
        const res = await fetchImpl(url, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ emails: emails.slice(i, i + 100) }),
          signal: AbortSignal.timeout(30_000),
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as { error?: string } | null;
          throw new Error(`email relay ${res.status}: ${body?.error ?? 'send failed'}`);
        }
      }
    },
  };
}

export interface DigestOptions {
  mailer: PoddnMailer;
  /** The website, for links: https://www.poddn.com */
  site: string;
  serviceRoleKey: string;
  intervalMs: number;
  /** Checked before each round (nothing is claimed until it says yes). */
  ready?: () => Promise<boolean>;
  log?: Logger;
}

export function startEmailDigests(db: Db, opts: DigestOptions) {
  const log = opts.log ?? silentLogger;
  let timer: NodeJS.Timeout | null = null;
  let stopped = false;
  let running: Promise<void> | null = null;

  const sendDue = async (): Promise<number> => {
    if (opts.ready && !(await opts.ready())) return 0;
    const { data, error } = await db.rpc('claim_email_digests', { p_limit: 50 });
    if (error) throw new Error(error.message);
    const digests = (data ?? []) as Digest[];
    if (!digests.length) return 0;
    const emails = digests.map((d) => {
      const unsub = `${opts.site}/api/email/unsubscribe?u=${encodeURIComponent(d.user_id)}&t=${unsubscribeToken(opts.serviceRoleKey, d.user_id)}`;
      return digestEmail(d, opts.site, unsub);
    });
    // Already claimed: a failed send isn't retried (better a missed digest than a double one).
    await opts.mailer.send(emails);
    log.info('email digests sent', { emails: emails.length });
    return emails.length;
  };

  const schedule = () => {
    if (stopped) return;
    timer = setTimeout(() => {
      running = sendDue()
        .then(() => undefined)
        .catch((err) => log.warn('email digests failed', { error: errorMessage(err) }))
        .finally(() => {
          running = null;
          schedule();
        });
    }, opts.intervalMs);
  };
  schedule();
  return {
    sendDue,
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      await running;
    },
  };
}
