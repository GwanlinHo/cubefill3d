// service-worker.js - 預先快取所有靜態資源，離線亦可完整遊玩
const CACHE = 'cubefill3d-v10';

const ASSETS = [
    './',
    './index.html',
    './manifest.json',
    './css/style.css',
    './assets/icon.svg',
    './assets/screenshot.jpg',
    './vendor/three.module.js',
    './js/main.js',
    './js/core/polycube.js',
    './js/core/solver.js',
    './js/core/generator.js',
    './js/core/gamestate.js',
    './js/engine/view3d.js',
    './js/engine/orbit.js',
    './js/ui/thumbnail.js',
    './js/ui/records.js',
    './js/ui/sound.js',
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE)
            .then((cache) => cache.addAll(ASSETS))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET') return;
    event.respondWith(
        caches.match(event.request).then((cached) => {
            if (cached) return cached;
            return fetch(event.request).then((response) => {
                // 同源資源順手寫入快取，之後離線也能取用
                if (response && response.status === 200 && response.type === 'basic') {
                    const copy = response.clone();
                    caches.open(CACHE).then((cache) => cache.put(event.request, copy));
                }
                return response;
            }).catch(() => cached);
        })
    );
});
