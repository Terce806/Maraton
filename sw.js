// Marathon Tracker Pro: funciona sin internet.
// La página se busca primero en la red (siempre la última versión) y, si no hay conexión, se usa la copia guardada.
const CACHE = "mt-v1";
const PRECACHE = ["./", "https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.js"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Nunca cachear IA, Firebase ni otras APIs
  if (url.hostname.includes("anthropic.com") || url.hostname.includes("firebase") || url.hostname.includes("googleapis")) return;
  if (req.mode === "navigate" || url.origin === location.origin) {
    e.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req.mode === "navigate" ? "./" : req, copy));
        return res;
      }).catch(() => caches.match(req.mode === "navigate" ? "./" : req))
    );
    return;
  }
  if (url.hostname === "cdnjs.cloudflare.com" || url.hostname === "www.gstatic.com") {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
        return res;
      }))
    );
  }
});
