/**
 * Daily IndexNow submission of every URL in the sitemap (see lib/indexnow.ts and vercel.json).
 * Only Vercel Cron may call it.
 */
import sitemap from '@/app/sitemap';
import { cronAllowed, INDEXNOW_ENDPOINT, indexNowBody } from '@/lib/indexnow';
import { publicEnv } from '@/lib/env';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request): Promise<Response> {
  if (!cronAllowed(req.headers, process.env.CRON_SECRET)) return new Response('Not found', { status: 404 });
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production') {
    return Response.json({ skipped: 'not production' });
  }
  const entries = await sitemap();
  const body = indexNowBody(publicEnv().siteUrl, entries.map((e) => e.url));
  if (body.urlList.length === 0) return Response.json({ submitted: 0 });
  const res = await fetch(INDEXNOW_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
  });
  // 200 and 202 both mean accepted; anything else is logged for the next look at the logs.
  if (res.status !== 200 && res.status !== 202) console.error('indexnow', res.status, (await res.text()).slice(0, 300));
  return Response.json({ submitted: body.urlList.length, status: res.status });
}
