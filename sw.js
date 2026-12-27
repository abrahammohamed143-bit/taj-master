const CACHE_NAME = "taj-master-v13";
const ASSETS = [
  "./?v=13",
  "./",
  "./index.html",
  "./styles.css?v=13",
  "./app.js?v=13",
  "./cloud.js?v=13",
  "./manifest.webmanifest?v=13",
  "./icon.svg?v=13",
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

// لو الصفحة طلبت تفعيل النسخة الجديدة على طول (زرار التحديث في الإشعار)
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request))
  );
});
