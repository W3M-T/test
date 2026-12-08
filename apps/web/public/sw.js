// Poddn service worker: makes Poddn installable as a PWA (Meta Quest, Android, iPhone home screen)
// and shows notifications people turned on in Settings (Web Push from the worker; see
// services/worker/src/push.ts). Audio streams and API calls always go to the network.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});

// Only paths on this site ("/b/…", "/u/…"), never another origin.
function target(path) {
  const p = typeof path === 'string' && /^\/(?![\/\\])/.test(path) ? path : '/listen';
  return new URL(p, self.location.origin).href;
}

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = { body: event.data ? event.data.text() : '' }; }
  event.waitUntil(self.registration.showNotification(d.title || 'Poddn', {
    body: d.body || '',
    tag: d.tag || 'poddn',
    renotify: true,
    icon: '/icon-192.png',
    data: { url: target(d.url) },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || target('/listen');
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
