var CACHE = 'workout-shell-v3-simple-training';
var ASSETS = ['./', './index.html', './catalog.js', './app.js', './manifest.json', './icon.png'];
self.addEventListener('install', function (event) {
  event.waitUntil(caches.open(CACHE).then(function (cache) {
    return cache.addAll(ASSETS.map(function (url) { return new Request(url, { cache: 'reload' }); }));
  }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (event) {
  event.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (key) { return key.indexOf('workout-shell-') === 0 && key !== CACHE; }).map(function (key) { return caches.delete(key); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (event) {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(caches.match(event.request).then(function (hit) {
    if (hit) return hit;
    return fetch(event.request).then(function (response) {
      if (response.ok) { var clone = response.clone(); event.waitUntil(caches.open(CACHE).then(function (cache) { return cache.put(event.request, clone); })); }
      return response;
    }).catch(function () { if (event.request.mode === 'navigate') return caches.match('./index.html'); return Response.error(); });
  }));
});
