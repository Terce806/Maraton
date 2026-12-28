// /api/strava-webhook — Strava avisa acá apenas se sube un entreno (por ejemplo, desde Garmin).
// Mandamos un aviso al celular; al tocarlo, la app abre y lo importa.
//   GET ?setup=1   registra el webhook en Strava (una sola vez)
//   GET ?estado=1  muestra si está registrado
import { getStore } from "@netlify/blobs";
import { tokens, claves, tokenVigente, mapear } from "../lib/strava.mjs";
import { store, setupPush, sendToUser } from "../lib/shared.mjs";

const CALLBACK = "https://marathon-terce.netlify.app/api/strava-webhook";

async function verifyToken() {
  const { secret } = claves();
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("webhook:" + secret));
  return [...new Uint8Array(h)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const NOMBRES = { run: "🏃 Entreno nuevo", bici: "🚴 Salida en bici", trek: "🥾 Caminata", gym: "🏋️ Gimnasio" };

async function procesar(ev) {
  if (ev.object_type !== "activity" || ev.aspect_type !== "create") return;
  const uid = await tokens().get("ath-" + ev.owner_id);
  if (!uid) return;
  // Strava reintenta: no avisar dos veces la misma actividad
  const vistos = getStore("strava-vistos");
  if (await vistos.get(String(ev.object_id))) return;
  await vistos.set(String(ev.object_id), String(Date.now()));
  const t = await tokenVigente(uid);
  if (!t) return;
  const r = await fetch(`https://www.strava.com/api/v3/activities/${ev.object_id}`, { headers: { Authorization: "Bearer " + t.access_token } });
  if (!r.ok) return;
  const m = mapear(await r.json());
  if (!m) return;
  const s = store();
  const rec = await s.get(uid, { type: "json" });
  if (!rec || !(rec.subs || []).length) return;
  const ritmo = m.clase === "run" && m.km && m.min ? (() => { const p = m.min / m.km, mm = Math.floor(p), ss = Math.round((p - mm) * 60); return ` · ${mm}:${String(ss).padStart(2, "0")}/km`; })() : "";
  const body = [m.km ? `${m.km.toFixed(1)} km` : null, m.min ? `${Math.round(m.min)} min` : null].filter(Boolean).join(" · ") + ritmo + (m.fc ? ` · FC ${m.fc}` : "") + "\nTocá para verlo en la app.";
  const wp = setupPush();
  await sendToUser(wp, rec, { title: (NOMBRES[m.clase] || "Entreno nuevo") + ": " + (m.nombre || ""), body, url: "/?tab=inicio&sync=1", tag: "strava-" + ev.object_id });
  await s.setJSON(uid, rec);
}

export default async (req, context) => {
  const u = new URL(req.url);
  if (req.method === "GET") {
    // Strava confirma el webhook
    if (u.searchParams.get("hub.mode") === "subscribe") {
      if (u.searchParams.get("hub.verify_token") !== (await verifyToken())) return new Response("token inválido", { status: 403 });
      return Response.json({ "hub.challenge": u.searchParams.get("hub.challenge") });
    }
    const diag = (process.env.DIAG_TOKEN || "").trim();
    if (!diag || req.headers.get("x-diag-token") !== diag) return new Response("No encontrado", { status: 404 });
    try {
      const { id, secret } = claves();
      const lista = await (await fetch(`https://www.strava.com/api/v3/push_subscriptions?client_id=${id}&client_secret=${secret}`)).json();
      const activo = Array.isArray(lista) && lista.some((x) => x.callback_url === CALLBACK);
      if (u.searchParams.get("setup") === "1" && !activo) {
        const f = new FormData();
        f.set("client_id", id); f.set("client_secret", secret); f.set("callback_url", CALLBACK); f.set("verify_token", await verifyToken());
        const r = await fetch("https://www.strava.com/api/v3/push_subscriptions", { method: "POST", body: f });
        const j = await r.json().catch(() => ({}));
        return Response.json({ registrado: r.ok, detalle: r.ok ? "listo" : j });
      }
      return Response.json({ registrado: activo, otros: Array.isArray(lista) ? lista.filter((x) => x.callback_url !== CALLBACK).length : null });
    } catch (e) {
      return Response.json({ error: e.message }, { status: 500 });
    }
  }
  if (req.method !== "POST") return new Response("Método no permitido", { status: 405 });
  let ev; try { ev = await req.json(); } catch { return new Response("ok"); }
  // Strava necesita la respuesta en menos de 2 segundos: el trabajo sigue después
  const tarea = procesar(ev).catch((e) => console.error("webhook:", e));
  if (context && typeof context.waitUntil === "function") context.waitUntil(tarea); else await tarea;
  return new Response("ok");
};

export const config = { path: "/api/strava-webhook" };
