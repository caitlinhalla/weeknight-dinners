// Keeps the app shell available offline and makes the site installable.
// API calls and sign-in always go to the network.
const CACHE = "wd-v3";
const SHELL = ["./", "index.html", "app.js", "config.js", "manifest.webmanifest", "icons/icon-192.png"];
const SHELL_URLS = new Set(SHELL.map((p) => new URL(p, self.location).href));

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Network first for our own pages and files, so updates show right away; cache as a fallback offline.
// Only shell files are cached, keyed without the query string, so sign-in redirects (?code=...)
// and other one-off URLs never pile up in the cache.
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  const key = url.origin + url.pathname;
  const keep = SHELL_URLS.has(key);
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok && keep) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); }
        return res;
      })
      .catch(() => caches.match(key).then((r) => r || caches.match("index.html")))
  );
});
