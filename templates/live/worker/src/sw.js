// The app's service worker, served at /sw.js. It only keeps the page itself, so the app opens with no
// signal; the page keeps its own copy of the data (app/index.html, "offline copies").
export const SW_JS = `
const SHELL = "wf-shell";
const fresh = req => fetch(req, {cache: "no-store"}).then(async r => {
  if (r.status >= 500) throw new Error(r.status);
  if (r.ok) await (await caches.open(SHELL)).put("/", r.clone());
  return r;
});
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(fresh("/")); });
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.mode !== "navigate" || url.origin !== location.origin || url.pathname !== "/") return;
  e.respondWith((async () => {
    const saved = await (await caches.open(SHELL)).match("/");
    if (!saved) return fetch(e.request);
    // one bar of signal hangs rather than fails: after 4 s the saved page wins
    const slow = new Promise(ok => setTimeout(() => ok(saved), 4000));
    return Promise.race([fresh(url.pathname + url.search).catch(() => saved), slow]);
  })());
});
`;
