const CACHE_NAME = "misericordia-cache-v1.4";
const OFFLINE_LYRICS_CACHE = "misericordia-offline-lyrics-v1.2.0.1";
const KEEP_CACHES = new Set([CACHE_NAME, OFFLINE_LYRICS_CACHE]);

const CORE_ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./songs.js",
  "./lessons.js",
  "./manifest.json",
  "./assets/choir-logo-2024.png",
  "./assets/Newsreader-VariableFont_opsz,wght.ttf",
  "./assets/Newsreader-Italic-VariableFont_opsz,wght.ttf",
  "./assets/sheets/hidden-god.html",
  "./assets/sheets/hidden-god/p1.jpg",
  "./assets/sheets/hidden-god/p2.jpg",
  "./assets/sheets/hidden-god/p3.jpg"
];

function isLocalhostRequest(url) {
  return url.hostname === "127.0.0.1" || url.hostname === "localhost";
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      for (const asset of CORE_ASSETS) {
        try {
          const response = await fetch(asset, { cache: "no-store" });
          if (response.ok) {
            await cache.put(asset, response);
          }
        } catch (_) {
          // Skip optional or missing assets during install
        }
      }
    })
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => !KEEP_CACHES.has(key))
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

async function matchOfflineCache(request) {
  const offlineCache = await caches.open(OFFLINE_LYRICS_CACHE);
  const directOffline =
    (await offlineCache.match(request)) ||
    (await offlineCache.match(request, { ignoreSearch: true }));
  if (directOffline) return directOffline;

  const shellCached =
    (await caches.match(request)) ||
    (await caches.match(request, { ignoreSearch: true }));
  if (shellCached) return shellCached;

  if (request.mode === "navigate") {
    return (await caches.match("./index.html")) || (await offlineCache.match("./index.html"));
  }

  return null;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const offlineFallback = async () => {
    const cached = await matchOfflineCache(request);
    return (
      cached ||
      new Response("Offline and not cached yet.", {
        status: 503,
        statusText: "Service Unavailable",
        headers: { "Content-Type": "text/plain; charset=utf-8" }
      })
    );
  };

  if (isLocalhostRequest(url)) {
    event.respondWith(
      fetch(request, { cache: "no-store" }).catch(offlineFallback)
    );
    return;
  }

  if (url.pathname.endsWith(".html") && request.mode !== "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(offlineFallback)
    );
    return;
  }

  event.respondWith(
    matchOfflineCache(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => null);

      return cached || networkFetch.then((res) => res || offlineFallback());
    })
  );
});