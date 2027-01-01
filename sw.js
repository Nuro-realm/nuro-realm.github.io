// Offline-first Service Worker for nuro spikes iPhone PWA.
// Caches the exhibition shell, fonts, catalog JSON, and viewed plates.
// Media MP4 streams bypass cache so range requests stream cleanly from the gallery server.
const CACHE_NAME = "nuro-spikes-shell-v3";
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./css/app.css",
  "./js/app.js",
  "./js/guest_pass.js",
  "./js/nuro_avatar.js",
  "./js/guardrail_qa.js",
  "./js/qr_scanner.js",
  "./js/sha256_fallback.js",
  "./js/meme_studio.js",
  "./vendor/jsQR.js",
  "./data/spikes_tour_catalog.json",
  "./data/meme_vault.json",
  "./fonts/NUE-Read-II-Regular.woff2",
  "./fonts/Nueblack-Regular.woff2",
  "./assets/avatar/nuro-guide-mask.jpg",
  "./assets/avatar/spike-lead-cover.jpg",
  "./assets/icons/nuro-icon-192.png",
  "./assets/icons/nuro-icon-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;
  // Never cache range-streamed MP4 video endpoints or API health probes
  if (url.pathname.startsWith("/media/") || url.pathname.startsWith("/api/") || url.pathname.endsWith(".mp4")) return;

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((resp) => {
        if (resp && resp.status === 200 && resp.type === "basic") {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return resp;
      });
    })
  );
});
