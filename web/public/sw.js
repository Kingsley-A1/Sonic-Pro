// Sonic Piano service worker: play with no connection.
//
// Page: the kept copy, at once, on any network. A newer version is fetched
// quietly and used from the next visit, once all of its files are here.
// Built files and sounds: never change under the same address, so kept copy first.
const APP = "sonic-piano-app-1";
const SOUNDS = "sonic-piano-sounds-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(APP)
      .then((c) => c.addAll(["/", "/manifest.webmanifest", "/icons/192.png"]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const old = (await caches.keys()).filter((k) => k !== APP && k !== SOUNDS);
      await Promise.all(old.map((k) => caches.delete(k)));
      await self.clients.claim();
      // The first Sonic Piano always served its own kept copy. Reload it once so people see this one.
      if (old.some((k) => k.startsWith("king-sonic-pro") || k.startsWith("sonic-piano-v"))) {
        for (const client of await self.clients.matchAll({ type: "window" })) client.navigate("/").catch(() => {});
      }
    })(),
  );
});

const store = (path) => (path.startsWith("/samples/") || path.startsWith("/songs/") ? SOUNDS : APP);
const forever = (path) => path.startsWith("/samples/") || path.startsWith("/_next/static/") || path.startsWith("/icons/") || path.startsWith("/songs/");

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;
  if (request.mode === "navigate") event.respondWith(page(event));
  else if (forever(url.pathname)) event.respondWith(kept(request, url.pathname));
});

async function page(event) {
  const cache = await caches.open(APP);
  const hit = await cache.match("/");
  if (!hit || new URL(event.request.url).pathname !== "/") return fetch(event.request);
  event.waitUntil(refresh(cache, hit.clone()).catch(() => {}));
  return hit;
}

const builtFiles = (html) => [...new Set(html.match(/\/_next\/static\/[^"'\\\s)<>]+/g) ?? [])];

async function refresh(cache, old) {
  const fresh = await fetch("/", { cache: "no-cache" });
  if (!fresh.ok) return;
  const html = await fresh.clone().text();
  if (html === (await old.text())) return;
  // All or nothing: a page must never be kept without the files it needs.
  await Promise.all(builtFiles(html).map(async (u) => (await cache.match(u)) || cache.add(u)));
  await cache.put("/", fresh);
}

async function kept(request, path) {
  const cache = await caches.open(store(path));
  const hit = await cache.match(request.url);
  if (hit) return hit;
  const r = await fetch(request);
  if (r.status === 200) cache.put(request.url, r.clone()).catch(() => {});
  return r;
}

self.addEventListener("message", (event) => {
  if (event.data?.type !== "keep") return;
  const urls = event.data.urls.filter((u) => u.startsWith(location.origin) && (forever(new URL(u).pathname)));
  event.waitUntil(
    (async () => {
      try {
        for (const u of urls) {
          const cache = await caches.open(store(new URL(u).pathname));
          if (!(await cache.match(u))) await cache.add(u); // comes from the browser's own cache, not the network
        }
        // Drop files left over from earlier versions of the app.
        const app = await caches.open(APP);
        const next = builtFiles(await (await app.match("/")).text()).map((u) => new URL(u, location.origin).href);
        for (const r of await app.keys()) {
          if (new URL(r.url).pathname.startsWith("/_next/") && !urls.includes(r.url) && !next.includes(r.url)) await app.delete(r);
        }
        event.ports[0]?.postMessage("kept");
      } catch {
        event.ports[0]?.postMessage("failed");
      }
    })(),
  );
});
