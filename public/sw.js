const CACHE_NAME = "learning4kids-shell-v2";

const FILES = [
  "/overview",
  "/overview.js",
  "/overview.css",

  "/dashboard",
  "/app.js",
  "/dashboard.css",

  "/sessions",
  "/sessions.js",
  "/sessions.css",
  "/draft-recovery.js",

  "/guide",
  "/guide.js",
  "/guide.css",

  "/analysis",
  "/analysis.js",
  "/analysis.css",

  "/style.css",
  "/navigation.css",
  "/api.js",

  "/shared/scoring.js",
  "/shared/skills.js",
  "/shared/skills-weekly.js",
  "/shared/skills-monthly.js",
  "/shared/session.js",
  "/shared/observation.js",
  "/shared/dashboard.js",
  "/shared/development.js",

  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
];

const ALLOWED = new Set(FILES);

/* ---------- Installation ---------- */

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);

      await cache.addAll(FILES);

      await self.skipWaiting();
    })()
  );
});

/* ---------- Remove old caches ---------- */

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();

      await Promise.all(
        names
          .filter((name) =>
            name.startsWith("learning4kids-shell-") &&
            name !== CACHE_NAME
          )
          .map((name) => caches.delete(name))
      );

      await self.clients.claim();
    })()
  );
});

/* ---------- Network first ---------- */

self.addEventListener("fetch", (event) => {
  const request = event.request;

  const url = new URL(request.url);

  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/") ||
    url.pathname === "/healthz"
  ) {
    return;
  }

  const pathname = url.pathname === "/"
    ? "/overview"
    : url.pathname;

  if (!ALLOWED.has(pathname)) {
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);

      try {
        const response = await fetch(request);

        if (response.ok && !url.search && !response.redirected) {
          try {
            await cache.put(pathname, response.clone());
          } catch {
            // The network response is still available.
          }
        }

        return response;
      } catch {
        const cached = await cache.match(pathname);

        if (cached) {
          return cached;
        }

        return new Response(
          "Offline. Reconnect to load saved football data.",
          {
            status: 503,

            headers: {
              "Content-Type": "text/plain; charset=utf-8",
            },
          }
        );
      }
    })()
  );
});
