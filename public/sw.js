const CACHE_NAME = "learning4kids-shell-v1";

const FILES = [
  "/overview",
  "/overview.js",
  "/overview.css",

  "/dashboard",
  "/app.js",
  "/dashboard.css",

  "/style.css",
  "/api.js",

  "/sessions",
  "/sessions.js",
  "/sessions.css",
  "/session-api.js",
  "/delete-session.js",

  "/guide",
  "/guide.js",
  "/guide.css",

  "/live",
  "/live.js",
  "/live.css",
  "/live-api.js",
  "/live-navigation.js",

  "/analysis",
  "/analysis.js",
  "/analysis.css",

  "/forms",
  "/forms.js",

  "/shared/scoring.js",
  "/shared/dashboard.js",
  "/shared/development.js",
  "/shared/skills.js",
  "/shared/skills-weekly.js",
  "/shared/skills-monthly.js",
  "/shared/observation.js",
  "/shared/session.js",
  "/shared/live.js",

  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
];

const ALLOWED = new Set(FILES);

/* ---------- Install ---------- */

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);

      await cache.addAll(FILES);

      await self.skipWaiting();
    })()
  );
});

/* ---------- Activate ---------- */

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

  const pathname =
    url.pathname === "/"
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

        if (
          response.ok &&
          url.pathname !== "/" &&
          !url.search
        ) {
          try {
            await cache.put(
              pathname,
              response.clone()
            );
          } catch {
            // Network response is still usable.
          }
        }

        return response;
      } catch {
        const cached = await cache.match(
          pathname
        );

        if (cached) {
          return cached;
        }

        if (request.mode === "navigate") {
          const overview = await cache.match(
            "/overview"
          );

          if (overview) {
            return overview;
          }
        }

        return new Response(
          "Offline. Reconnect to continue.",

          {
            status: 503,

            headers: {
              "Content-Type":
                "text/plain; charset=utf-8",
            },
          }
        );
      }
    })()
  );
});
