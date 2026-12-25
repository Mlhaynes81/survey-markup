// Keeps the whole app on the phone so it opens on a job site with no signal.
// Change VERSION whenever any app file changes, or phones keep using the old copy.
const VERSION = 'survey-markup 2026-12-25.1';
const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/';
const FILES = ['./', 'app.css', 'app.js', 'store.js', 'plan.js', 'layers.js', 'camera.js', 'export.js', 'markup.js', 'planpic.js', 'report.js', 'book.js', 'pipe.js', 'find.js', 'suggest.js', 'compare.js', 'readplan.js', 'locate.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png',
  CDN + 'pdf.js/3.11.174/pdf.min.js', CDN + 'pdf.js/3.11.174/pdf.worker.min.js', CDN + 'pdf-lib/1.17.1/pdf-lib.min.js'];

self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(all => Promise.all(all.filter(k => k.startsWith('survey-markup ') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(VERSION).then(c => c.match(key, { ignoreSearch: e.request.mode === 'navigate' })).then(hit => hit || fetch(e.request)));
});
