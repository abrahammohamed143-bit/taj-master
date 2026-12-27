const CACHE_NAME = "taj-master-v11";
const ASSETS = [
  "./?v=11",
  "./",
  "./index.html",
  "./styles.css?v=11",
  "./app.js?v=11",
  "./cloud.js?v=11",
  "./manifest.webmanifest?v=11",
  "./icon.svg?v=11",
  "./sw.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(Promise.all([
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
    ),
    self.clients.claim()
  ]));
});

self.addEventListener("fetch", (event) => {
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request))
  );
});
