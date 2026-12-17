/**
 * WWTB notifications: Web Push to the devices people turned it on for, and email through Resend.
 *
 * Push uses the standard Web Push protocol (VAPID keys; the payload is encrypted for the device).
 * The database only accepts subscriptions on the browsers' own push services, and this file checks
 * again before posting, so the worker never sends requests anywhere else.
 */
import { createHmac } from 'node:crypto';
import webpush from 'web-push';

// ------------------------------------------------------------------ push
export interface PushTarget {
  id: number;
  endpoint: string;
  p256dh: string;
  auth: string;
  unread?: number;
}

export interface PushMessage {
  title: string;
  body: string;
  url: string;
  tag: string;
}

export type PushOutcome = 'ok' | 'gone' | 'failed';

export interface PushSender {
  send(target: PushTarget, message: PushMessage): Promise<PushOutcome>;
}

/** Same list as the database's check on wwtb.push_subs.endpoint. */
const PUSH_HOST = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/;

export function isPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && !u.port && !u.username && !u.password && PUSH_HOST.test(u.hostname);
  } catch {
    return false;
  }
}

/** What the service worker receives (kept small: push services cap payloads at about 4 KB). */
export function pushPayload(target: PushTarget, message: PushMessage): string {
  return JSON.stringify({
    title: message.title.slice(0, 120),
    body: message.body.slice(0, 400),
    url: message.url,
    tag: message.tag,
    unread: typeof target.unread === 'number' ? target.unread : undefined,
  });
}

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

type SendNotification = typeof webpush.sendNotification;

export function createWebPushSender(vapid: VapidConfig, send: SendNotification = webpush.sendNotification.bind(webpush)): PushSender {
  return {
    async send(target, message) {
      if (!isPushEndpoint(target.endpoint)) return 'gone';
      try {
        await send(
          { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
          pushPayload(target, message),
          {
            vapidDetails: vapid,
            // Chat goes stale fast; board news can wait a day for a phone that's off.
            TTL: message.tag.startsWith('wwtb-chat') ? 6 * 3600 : 24 * 3600,
            urgency: message.tag.startsWith('wwtb-chat') ? 'high' : 'normal',
            timeout: 10_000,
          },
        );
        return 'ok';
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        // 404/410: the subscription is gone (unsubscribed, app removed). 403 with VAPID: wrong key pair, keep it.
        return status === 404 || status === 410 ? 'gone' : 'failed';
      }
    },
  };
}

// ------------------------------------------------------------------ the Poddn app (Expo push)
/** A team member's phones with the Poddn app signed in (public.push_tokens). */
export interface AppTarget {
  member_id: number;
  tokens: string[];
  unread?: number;
}

export interface AppSendResult {
  ok: number;
  failed: number;
  /** Tokens Expo says are no longer registered (the app was removed, or signed out). */
  gone: string[];
}

export interface AppSender {
  send(targets: AppTarget[], message: PushMessage): Promise<AppSendResult>;
}

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const EXPO_TOKEN = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{1,200}\]$/;

/**
 * The phone notification. `data.wwtb` is the WWTB page to open inside the app (the app's push
 * handler routes it to its WWTB screen); the app icon's badge is left to Poddn's own count.
 */
export function appMessages(targets: AppTarget[], message: PushMessage) {
  const chat = message.tag.startsWith('wwtb-chat');
  return targets.flatMap((t) =>
    [...new Set(t.tokens ?? [])].filter((to) => EXPO_TOKEN.test(to)).map((to) => ({
      to,
      title: message.title.slice(0, 120),
      body: message.body.slice(0, 400),
      sound: 'default' as const,
      priority: chat ? ('high' as const) : ('default' as const),
      ttl: chat ? 6 * 3600 : 24 * 3600,
      data: { wwtb: message.url, tag: message.tag },
    })),
  );
}

export function createExpoAppSender(accessToken: string | null, fetchImpl: typeof fetch = fetch): AppSender {
  return {
    async send(targets, message) {
      const all = appMessages(targets, message);
      const result: AppSendResult = { ok: 0, failed: 0, gone: [] };
      for (let i = 0; i < all.length; i += 100) {
        const chunk = all.slice(i, i + 100);
        try {
          const res = await fetchImpl(EXPO_PUSH_URL, {
            method: 'POST',
            headers: {
              accept: 'application/json',
              'content-type': 'application/json',
              ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
            },
            body: JSON.stringify(chunk),
            signal: AbortSignal.timeout(15_000),
          });
          if (!res.ok) {
            result.failed += chunk.length;
            continue;
          }
          const body = (await res.json()) as { data?: { status: string; details?: { error?: string } }[] };
          chunk.forEach((m, j) => {
            const d = body.data?.[j];
            if (d?.status === 'ok') result.ok += 1;
            else if (d?.details?.error === 'DeviceNotRegistered') result.gone.push(m.to);
            else result.failed += 1;
          });
        } catch {
          result.failed += chunk.length;
        }
      }
      return result;
    },
  };
}

// ------------------------------------------------------------------ email
export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  /** Sends up to 100 emails in one call. Throws if Resend refuses. */
  send(emails: OutgoingEmail[]): Promise<void>;
}

export function createResendMailer(apiKey: string, from: string, settingsUrl: string, fetchImpl: typeof fetch = fetch): Mailer {
  return {
    async send(emails) {
      if (emails.length === 0) return;
      for (let i = 0; i < emails.length; i += 100) {
        const batch = emails.slice(i, i + 100).map((e) => ({
          from,
          to: [e.to],
          subject: e.subject,
          text: e.text,
          html: e.html,
          headers: { 'List-Unsubscribe': `<${settingsUrl}>` },
        }));
        const res = await fetchImpl('https://api.resend.com/emails/batch', {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(batch),
          signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as { message?: string } | null;
          throw new Error(`resend ${res.status}: ${body?.message ?? 'send failed'}`);
        }
      }
    },
  };
}

/** The bearer token for the web app's WWTB email relay (apps/web/lib/wwtb/email-relay.ts). */
export function relayToken(serviceRoleKey: string): string {
  return createHmac('sha256', serviceRoleKey).update('wwtb-email-relay-v1').digest('hex');
}

/**
 * Sends through the web app, which holds the Resend key (used when the worker has no RESEND_API_KEY
 * of its own). The web app fixes the sender and the unsubscribe link.
 */
export function createRelayMailer(url: string, token: string, fetchImpl: typeof fetch = fetch): Mailer {
  return {
    async send(emails) {
      for (let i = 0; i < emails.length; i += 100) {
        const batch = emails.slice(i, i + 100).map(({ to, subject, html, text }) => ({ to, subject, html, text }));
        const res = await fetchImpl(url, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ emails: batch }),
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

/**
 * Boot check for the relay: an empty batch sends nothing, but tells us whether the web app accepts
 * our token (400, "emails must be a non-empty list") or not (401), or has no Resend key (503).
 */
export async function checkRelay(url: string, token: string, fetchImpl: typeof fetch = fetch): Promise<'ok' | 'unauthorized' | 'unconfigured' | string> {
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ emails: [] }),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 400) return 'ok';
    if (res.status === 401) return 'unauthorized';
    if (res.status === 503) return 'unconfigured';
    return `http ${res.status}`;
  } catch (e) {
    return (e as Error).message;
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/** One WWTB email: a heading, some rows, a button, and where to change settings. */
export function wwtbEmailHtml(opts: { title: string; intro?: string; rows: { from?: string; text: string }[]; button: string; url: string; settingsUrl: string; site: string }): string {
  const rows = opts.rows.map((r) => `<tr><td style="padding:10px 0;border-top:1px solid #1d2026;font-family:${FONT};font-size:15px;line-height:1.5;color:#e6e8ec;">${r.from ? `<b style="color:#ffffff;">${esc(r.from)}</b><br>` : ''}${esc(r.text).replace(/\n/g, '<br>')}</td></tr>`).join('');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<title>${esc(opts.title)}</title>
</head>
<body style="margin:0;padding:0;background:#050505;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#050505;">
<tr><td align="center" style="padding:40px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#0e0f12;border:1px solid #1d2026;border-radius:20px;">
<tr><td style="padding:32px 32px 8px;font-family:${FONT};">
<img src="${esc(opts.site)}/icons/192.png" width="44" height="44" alt="WWTB" style="display:block;border-radius:12px;">
<h1 style="margin:20px 0 8px;font-size:21px;line-height:1.3;font-weight:700;color:#ffffff;">${esc(opts.title)}</h1>
${opts.intro ? `<p style="margin:0 0 8px;font-size:15px;line-height:1.5;color:#a6adbb;">${esc(opts.intro)}</p>` : ''}
</td></tr>
<tr><td style="padding:0 32px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table></td></tr>
<tr><td style="padding:24px 32px 32px;font-family:${FONT};">
<a href="${esc(opts.url)}" style="display:inline-block;background:#11e8f9;color:#001018;font-weight:700;font-size:15px;text-decoration:none;padding:12px 22px;border-radius:999px;">${esc(opts.button)}</a>
<p style="margin:24px 0 0;font-size:12.5px;line-height:1.5;color:#6b7280;">You get this because of your WWTB settings. <a href="${esc(opts.settingsUrl)}" style="color:#a6adbb;">Change them</a>.</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

export interface ChatDigestInput {
  email: string;
  name: string;
  count: number;
  last_id: number;
  messages: { from: string; body: string; at: string }[];
}

export function chatDigestEmail(input: ChatDigestInput, site: string): OutgoingEmail {
  const url = `${site}/chat`;
  const settingsUrl = `${site}/settings`;
  const n = input.count;
  const subject = n === 1 ? `${input.messages[0]?.from ?? 'Someone'} wrote in the WWTB chat` : `${n} new messages in the WWTB chat`;
  const more = n > input.messages.length ? n - input.messages.length : 0;
  const intro = more ? `Here are the latest ${input.messages.length}, plus ${more} more.` : undefined;
  const text = [
    subject,
    '',
    ...(intro ? [intro, ''] : []),
    ...input.messages.map((m) => `${m.from}: ${m.body}`),
    '',
    `Open the chat: ${url}`,
    `Change your email settings: ${settingsUrl}`,
  ].join('\n');
  return {
    to: input.email,
    subject,
    text,
    html: wwtbEmailHtml({ title: subject, intro, rows: input.messages.map((m) => ({ from: m.from, text: m.body })), button: 'Open the chat', url, settingsUrl, site }),
  };
}

export interface BoardEmailInput {
  subject: string;
  body: string;
  url: string;
  recipients: { email: string; name: string }[];
}

export function boardEmails(input: BoardEmailInput, site: string): OutgoingEmail[] {
  // The chat is WWTB's home now; board news links to the board itself.
  const url = `${site}${input.url === '/' ? '/board' : input.url}`;
  const settingsUrl = `${site}/settings`;
  const button = input.url === '/rundown' ? 'See the rundown' : 'Open the board';
  const text = `${input.body}\n\n${button}: ${url}\nChange your email settings: ${settingsUrl}`;
  const html = wwtbEmailHtml({ title: input.subject.replace(/^WWTB: /, ''), rows: [{ text: input.body }], button, url, settingsUrl, site });
  return input.recipients.map((r) => ({ to: r.email, subject: input.subject, text, html }));
}
