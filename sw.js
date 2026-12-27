const CACHE_NAME = "taj-master-v9";
const ASSETS = [
  "./?v=9",
  "./",
  "./index.html",
  "./styles.css?v=9",
  "./app.js?v=9",
  "./cloud.js?v=9",
  "./manifest.webmanifest?v=9",
  "./icon.svg?v=9",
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
