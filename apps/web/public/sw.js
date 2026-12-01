// Minimal service worker: makes Poddn installable as a PWA (Meta Quest, Android).
// Audio streams and API calls always go to the network.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
