/** The WWTB service worker's source, served by app/wwtb/sw.js/route.ts for the host's link prefix. */
export function serviceWorkerSource(base: string): string {
  return `// WWTB service worker
const BASE = ${JSON.stringify(base)};

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

function target(path) {
  const p = typeof path === 'string' && /^\\/(?![\\/\\\\])/.test(path) ? path : '/';
  return new URL(BASE + (p === '/' ? '/' : p), self.location.origin).href;
}

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = { body: event.data ? event.data.text() : '' }; }
  event.waitUntil((async () => {
    if (typeof d.unread === 'number' && self.navigator.setAppBadge) {
      try { if (d.unread > 0) await self.navigator.setAppBadge(d.unread); else await self.navigator.clearAppBadge(); } catch (e) {}
    }
    await self.registration.showNotification(d.title || 'WWTB', {
      body: d.body || '',
      tag: d.tag || 'wwtb',
      renotify: true,
      icon: BASE + '/icons/192.png',
      badge: BASE + '/icons/badge-96.png',
      data: { url: target(d.url) },
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || target('/');
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (new URL(c.url).origin !== self.location.origin) continue;
      try { await c.focus(); } catch (e) {}
      if ('navigate' in c && c.url !== url) { try { await c.navigate(url); } catch (e) {} }
      return;
    }
    await self.clients.openWindow(url);
  })());
});
`;
}
