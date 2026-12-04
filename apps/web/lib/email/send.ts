/**
 * Outgoing email through Resend's REST API (no SDK needed). Server-only: reads RESEND_API_KEY.
 */
export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
}
export type SendResult = { ok: true; id: string | null } | { ok: false; error: string };
export type EmailSender = (msg: OutgoingEmail) => Promise<SendResult>;

export function emailEnv() {
  return {
    resendApiKey: process.env.RESEND_API_KEY ?? '',
    from: process.env.EMAIL_FROM || 'Poddn <login@poddn.com>',
    replyTo: process.env.EMAIL_REPLY_TO || 'support@poddn.com',
  };
}

export function resendSender(fetchImpl: typeof fetch = fetch): EmailSender | null {
  const env = emailEnv();
  if (!env.resendApiKey) return null;
  return async (msg) => {
    try {
      const res = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.resendApiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: env.from, to: [msg.to], reply_to: env.replyTo, subject: msg.subject, html: msg.html, text: msg.text }),
      });
      const body = (await res.json().catch(() => null)) as { id?: string; message?: string } | null;
      if (!res.ok) return { ok: false, error: `resend ${res.status}: ${body?.message ?? 'send failed'}` };
      return { ok: true, id: body?.id ?? null };
    } catch (e) {
      return { ok: false, error: `resend: ${(e as Error).message}` };
    }
  };
}
