/**
 * Poddn's own auth emails (sent through Resend, never Supabase's mailer). Each has a 6-digit
 * code for the page that's waiting and a one-tap link for whoever opens it on the same device.
 * Inline styles + tables only: that's what email clients render.
 */
import { BRAND } from '@poddn/core';

export type AuthEmailKind = 'signup' | 'recovery';

export interface AuthEmail {
  subject: string;
  html: string;
  text: string;
}

const COPY: Record<AuthEmailKind, { subject: (code: string) => string; title: string; body: string; button: string; ignore: string }> = {
  signup: {
    subject: (code) => `${code} is your ${BRAND.name} code`,
    title: 'Confirm your email',
    body: `Enter this code on ${BRAND.name} to finish creating your account. It expires in an hour.`,
    button: 'Or confirm with one tap',
    ignore: 'Didn’t sign up? Ignore this email and no account will be created.',
  },
  recovery: {
    subject: (code) => `${code} is your ${BRAND.name} password reset code`,
    title: 'Reset your password',
    body: `Enter this code on ${BRAND.name} to choose a new password. It expires in an hour.`,
    button: 'Or reset with one tap',
    ignore: 'Didn’t ask for this? Ignore this email. Your password stays the same.',
  },
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function authEmail(kind: AuthEmailKind, { code, link, siteUrl }: { code: string; link: string; siteUrl: string }): AuthEmail {
  const c = COPY[kind];
  const site = siteUrl.replace(/\/+$/, '');
  const host = site.replace(/^https?:\/\//, '');
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<title>${esc(c.title)}</title>
</head>
<body style="margin:0;padding:0;background:#050505;">
<div style="display:none;max-height:0;overflow:hidden;">Your code is ${esc(code)}.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#050505;">
<tr><td align="center" style="padding:40px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;background:#0e0f12;border:1px solid #1d2026;border-radius:20px;">
<tr><td style="padding:36px 32px 8px;font-family:${FONT};">
<img src="${esc(site)}/icon-192.png" width="44" height="44" alt="${BRAND.name}" style="display:block;border-radius:12px;">
<h1 style="margin:24px 0 8px;font-size:22px;line-height:1.3;font-weight:700;color:#ffffff;">${esc(c.title)}</h1>
<p style="margin:0;font-size:15px;line-height:1.5;color:#a6adbb;">${esc(c.body)}</p>
</td></tr>
<tr><td align="center" style="padding:24px 32px;">
<div style="font-family:'SF Mono',Menlo,Consolas,'Courier New',monospace;font-size:34px;letter-spacing:10px;font-weight:700;color:#11e8f9;background:#00131f;border:1px solid #0b3a52;border-radius:14px;padding:16px 8px 16px 18px;">${esc(code)}</div>
</td></tr>
<tr><td align="center" style="padding:0 32px 28px;font-family:${FONT};">
<a href="${esc(link)}" style="display:inline-block;background:#08bef5;color:#00131f;font-size:15px;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:999px;">${esc(c.button)}</a>
</td></tr>
<tr><td style="padding:0 32px 32px;font-family:${FONT};font-size:13px;line-height:1.5;color:#6b7280;">
${esc(c.ignore)}<br>
${esc(BRAND.tagline)} · <a href="${esc(site)}" style="color:#6b7280;">${esc(host)}</a> · <a href="mailto:support@poddn.com" style="color:#6b7280;">support@poddn.com</a>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
  const text = `${c.title}\n\n${c.body}\n\nYour code: ${code}\n\n${c.button.replace(/^Or /, '')}: ${link}\n\n${c.ignore}\n\n${BRAND.name} · ${host} · support@poddn.com\n`;
  return { subject: c.subject(code), html, text };
}
