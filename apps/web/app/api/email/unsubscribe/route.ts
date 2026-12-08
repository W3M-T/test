import { serverEnv } from '@/lib/env';
import { unsubscribe, validUnsubscribe } from '@/lib/email/unsubscribe';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * The "stop these emails" link in Poddn email digests.
 * GET: a page with one button (link checkers and previews open links, so opening it changes nothing).
 * POST: turns every Poddn email off for that account. Mail apps' one-click unsubscribe (RFC 8058)
 * posts here directly, and so does the button.
 */
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function page(title: string, body: string, status = 200): Response {
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)} · Poddn</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#050505;color:#e6e8ec;font:16px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif}
main{max-width:420px;margin:24px;padding:32px;background:#0e0f12;border:1px solid #1d2026;border-radius:20px}
h1{margin:16px 0 8px;font-size:22px;color:#fff}p{margin:0 0 20px;color:#a6adbb}
button,a.btn{display:inline-block;border:0;cursor:pointer;background:#11e8f9;color:#001018;font:700 15px/1 inherit;padding:13px 22px;border-radius:999px;text-decoration:none}
a{color:#a6adbb}
</style></head>
<body><main><img src="/icon-192.png" width="44" height="44" alt="Poddn" style="border-radius:12px"><h1>${esc(title)}</h1>${body}</main></body></html>`;
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
}

const BAD = () => page('This link doesn’t work', '<p>It may be incomplete. You can choose which emails you get in <a href="/settings">Settings</a>.</p>', 400);

export function GET(req: Request) {
  const url = new URL(req.url);
  const u = url.searchParams.get('u');
  const t = url.searchParams.get('t');
  if (!validUnsubscribe(serverEnv().serviceRoleKey, u, t)) return BAD();
  const action = `/api/email/unsubscribe?u=${encodeURIComponent(u)}&t=${encodeURIComponent(t!)}`;
  return page('Stop Poddn emails?',
    `<p>You won’t get activity emails anymore. Sign-in codes and password emails still come.</p>
<form method="post" action="${esc(action)}"><button type="submit">Stop emails</button></form>
<p style="margin-top:20px;font-size:14px">Or pick which ones you get in <a href="/settings">Settings</a>.</p>`);
}

export async function POST(req: Request) {
  const url = new URL(req.url);
  const u = url.searchParams.get('u');
  const env = serverEnv();
  if (!validUnsubscribe(env.serviceRoleKey, u, url.searchParams.get('t'))) return BAD();
  const ok = await unsubscribe(u, { url: env.supabaseUrl, serviceRoleKey: env.serviceRoleKey }).catch(() => false);
  if (!ok) return page('That didn’t work', '<p>Try again in a minute, or turn emails off in <a href="/settings">Settings</a>.</p>', 502);
  return page('You’re unsubscribed', '<p>No more activity emails from Poddn. You can turn them back on any time in <a href="/settings">Settings</a>.</p><a class="btn" href="/listen">Open Poddn</a>');
}
