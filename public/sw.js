// Only cache the public shell, static chunks and shared lesson files.
const cacheName = "sikshasetu-shell-v1";
self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    const page = await fetch("/");
    if (!page.ok) throw new Error("Shell unavailable");
    const html = await page.clone().text();
    const assets = [...html.matchAll(/(?:href|src)="(\/_next\/static\/[^"]+)"/g)].map(m => m[1]);
    await cache.addAll([...new Set(assets), "/icon.svg", "/manifest.webmanifest"]);
    await cache.put("/", page);
  })());
});
self.addEventListener("fetch", event => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  const home = req.mode === "navigate" && url.pathname === "/";
  if (!home && !/^\/(?:_next\/static\/|content\/|icon\.svg$|manifest\.webmanifest$)/.test(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const key = home ? "/" : req;
    try {
      const response = await fetch(req);
      if (response.ok) await cache.put(key, response.clone()).catch(() => {});
      return response;
    } catch {
      return (await cache.match(key)) || Response.error();
    }
  })());
});
