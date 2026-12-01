// Marathon Tracker Pro: funciona sin internet.
// La página se busca primero en la red (siempre la última versión) y, si no hay conexión, se usa la copia guardada.
const CACHE = "mt-v11";
const PRECACHE = ["./", "manifest.webmanifest", "icons/icon-192.png", "https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.js"];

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

// ── Avisos (push) ──
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: "Marathon Tracker", body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "Marathon Tracker", {
    body: d.body || "", icon: "icons/icon-192.png", badge: "icons/icon-192.png", tag: d.tag || undefined, data: { url: d.url || "/" },
    requireInteraction: !!d.alarma, renotify: !!(d.alarma && d.tag), vibrate: d.alarma ? [400, 150, 400, 150, 800] : undefined
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "/";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    for (const c of list) { if ("focus" in c) { c.postMessage({ type: "goTab", url }); return c.focus(); } }
    return self.clients.openWindow(url);
  }));
});
