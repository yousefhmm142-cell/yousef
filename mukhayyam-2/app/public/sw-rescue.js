// Imported by the service worker (vite.config.ts). A device whose saved copy of the page is gone gets
// an error on every page; the new worker must not wait there for every tab to be closed.
self.addEventListener('install', (event) => {
  event.waitUntil(
    Promise.all([caches.match('/index.html', { ignoreSearch: true }), caches.match('/', { ignoreSearch: true })]).then(
      ([old, now]) => {
        if (!old && !now) return self.skipWaiting()
      },
    ),
  )
})
