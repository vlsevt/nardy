// Сервис-воркер: кэширует оболочку приложения, чтобы оно быстро открывалось.
// Сама игра идёт через сервер, поэтому нужен интернет.
const CACHE = 'nardy-v14';
const SHELL = ['/', '/index.html', '/style.css', '/client.js', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/skins/putin.png', '/skins/trump.png', '/skins/putin.mp3', '/skins/trump.mp3'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Сначала сеть (чтобы обновления приходили сразу), при отсутствии сети — кэш
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.pathname.startsWith('/socket.io')) return;
  e.respondWith(
    fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(url.pathname === '/' ? '/' : e.request, copy));
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
