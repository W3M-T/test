/**
 * WWTB's web app manifest (the proxy rewrites /manifest.webmanifest on wwtb.poddn.com here), so
 * people can add WWTB to their home screen and open it like an app. Paths follow the host: "/" on
 * wwtb.poddn.com, "/wwtb/" in local development.
 */
import { headers } from 'next/headers';
import { wwtbBase } from '@/lib/wwtb/host';

export async function GET() {
  const h = await headers();
  const base = wwtbBase(h.get('x-forwarded-host') ?? h.get('host'));
  const manifest = {
    id: `${base}/`,
    name: 'WWTB · What We Talkn About',
    short_name: 'WWTB',
    description: 'The team’s topic board and chat.',
    start_url: `${base}/`,
    scope: `${base}/`,
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#050505',
    theme_color: '#050505',
    icons: [
      { src: `${base}/icons/192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: `${base}/icons/512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: `${base}/icons/maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Team chat', short_name: 'Chat', url: `${base}/chat` },
      { name: 'Rundown', url: `${base}/rundown` },
    ],
  };
  return new Response(JSON.stringify(manifest), {
    headers: { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow, noarchive' },
  });
}
