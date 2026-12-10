/**
 * SMART VLE TOOL - PWA & Offline Engine Controller
 * Immediately unregisters stale Service Workers and purges legacy SW caches so pages never stall on load.
 */

(function () {
  function cleanupStaleServiceWorkers() {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof navigator.serviceWorker.getRegistrations === 'function') {
      navigator.serviceWorker.getRegistrations().then(function (regs) {
        regs.forEach(function (reg) {
          reg.unregister().catch(function () {});
        });
      }).catch(function () {});
    }

    if (typeof caches !== 'undefined' && typeof caches.keys === 'function') {
      caches.keys().then(function (keys) {
        keys.forEach(function (key) {
          if (/^(monu-offline|workbox-|opencv-cdn-cache|cdnjs-cdn-cache|google-fonts-cache|gstatic-fonts-cache)/i.test(key)) {
            caches.delete(key).catch(function () {});
          }
        });
      }).catch(function () {});
    }
  }

  cleanupStaleServiceWorkers();

  window.PWAController = {
    openOfflineModal: function () {}
  };
})();
