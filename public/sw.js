const CACHE_NAME = "audit-app-v16";
const APP_SHELL = [
  "./",
  "./audit.html",
  "./index.html",
  "./favicon.png",
  "./icons/app-icon-192-v5.png",
  "./icons/app-icon-512-v5.png"
];

function isPwaMetadataRequest(url) {
  return url.pathname.endsWith("/manifest.webmanifest") || url.pathname.includes("/icons/");
}

self.addEventListener("install", (event) => {
  // Wait for old clients to close instead of replacing their controller during edits.
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => /^audit-app-v\d+$/.test(key) && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      ),
    ),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);
  if (!url.href.startsWith(self.registration.scope)) {
    return;
  }

  if (request.mode === "navigate") {
    // The 3D shortcut opens the same cached editor, including when offline.
    if (url.pathname.endsWith("/index.html") && url.searchParams.get("view") === "3d") {
      url.searchParams.delete("view");
    }
    event.respondWith(
      fetch(request, { cache: "no-store" })
        .then((response) => {
          if (response && response.status === 200 && response.type === "basic") {
            const responseClone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(url.href, responseClone));
          }
          return response;
        })
        .catch(() => caches.open(CACHE_NAME).then((cache) => cache.match(url.href))
          .then((cached) => cached || Response.error())),
    );
    return;
  }

  if (isPwaMetadataRequest(url)) {
    event.respondWith(
      fetch(request, { cache: "no-store" }),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) {
        return cached;
      }
      return fetch(request).then((response) => {
        if (!response || response.status !== 200 || response.type !== "basic") {
          return response;
        }
        const responseClone = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(request, responseClone));
        return response;
      });
    }),
  );
});
