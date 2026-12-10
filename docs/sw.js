/**
 * SMART VLE TOOL - Cleanup Service Worker
 * Clears legacy precaches and unregisters itself so browsers never hang on stale caches or offline fetches.
 */

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
      .then(() => self.registration.unregister())
      .then(() => self.clients.matchAll({ type: 'window' }))
      .then((clientList) => {
        // Do not force-reload active tabs; existing tabs continue smoothly cleanly unintercepted
        return clientList;
      })
      .catch(() => undefined)
  );
});
