/**
 * WWTB's service worker (the proxy rewrites /sw.js on wwtb.poddn.com here). It shows push
 * notifications (chat, board updates; see lib/wwtb/pwa.ts and the worker's 'wwtb_notify' job), sets
 * the app icon badge, and opens WWTB at the right page when a notification is tapped. No caching:
 * WWTB pages are private and always fetched fresh.
 */
import { headers } from 'next/headers';
import { wwtbBase } from '@/lib/wwtb/host';
import { serviceWorkerSource } from '@/lib/wwtb/sw-source';

export async function GET() {
  const h = await headers();
  const base = wwtbBase(h.get('x-forwarded-host') ?? h.get('host'));
  return new Response(serviceWorkerSource(base), {
    headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow, noarchive' },
  });
}
