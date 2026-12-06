const CACHE_VERSION = "archive-shell-v4";
const SHELL_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./css/styles.css",
  "./js/crypto.js",
  "./js/ui.js",
  "./js/ranking.js",
  "./js/app.js",
  "./assets/icon-180.png",
  "./assets/icon-192.png",
  "./assets/icon-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(SHELL_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Network-first for encrypted data and metadata so daily research updates arrive immediately
  if (url.pathname.includes("/data/")) {
    event.respondWith(
      fetch(request, { cache: "no-store" })
        .then(async (response) => {
          if (response && response.ok) {
            const copy = response.clone();
            const cache = await caches.open(CACHE_VERSION);
            await cache.put(request, copy);
            return response;
          }
          const cached = await caches.match(request);
          return cached || response;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          return cached || Response.error();
        })
    );
    return;
  }

  // Network-first with cache fallback for HTML/JS/CSS shell so updates roll out cleanly
  event.respondWith(
    fetch(request)
      .then(async (response) => {
        if (response && response.ok) {
          const copy = response.clone();
          const cache = await caches.open(CACHE_VERSION);
          await cache.put(request, copy);
          return response;
        }
        const cached = await caches.match(request);
        return cached || response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        return cached || Response.error();
      })
  );
});
