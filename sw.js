const CACHE_NAME = "taj-master-v10";
const ASSETS = [
  "./?v=10",
  "./",
  "./index.html",
  "./styles.css?v=10",
  "./app.js?v=10",
  "./cloud.js?v=10",
  "./manifest.webmanifest?v=10",
  "./icon.svg?v=10",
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
