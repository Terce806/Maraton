// /api/strava — conecta la cuenta de Strava y trae las actividades
import { getStore } from "@netlify/blobs";
import { uidFromToken } from "../lib/shared.mjs";

const SITE = "https://marathon-terce.netlify.app";
const REDIRECT = SITE + "/api/strava-callback";
const tokens = () => getStore("strava");

function claves() {
  const id = (process.env.STRAVA_CLIENT_ID || "").trim(), secret = (process.env.STRAVA_CLIENT_SECRET || "").trim();
  if (!id || !secret) throw new Error("Faltan las claves de Strava en Netlify (STRAVA_CLIENT_ID y STRAVA_CLIENT_SECRET).");
  return { id, secret };
}

async function tokenVigente(uid) {
  const s = tokens();
  const t = await s.get(uid, { type: "json" });
  if (!t) return null;
  if (t.expires_at * 1000 > Date.now() + 60000) return t;
  const { id, secret } = claves();
  const r = await fetch("https://www.strava.com/oauth/token", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: id, client_secret: secret, grant_type: "refresh_token", refresh_token: t.refresh_token }) });
  if (!r.ok) { if (r.status === 400 || r.status === 401) await s.delete(uid); return null; }
  const j = await r.json();
  const nuevo = { ...t, access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at };
  await s.setJSON(uid, nuevo);
  return nuevo;
}

const TIPOS_RUN = ["Run", "TrailRun", "VirtualRun"], TIPOS_BICI = ["Ride", "VirtualRide", "MountainBikeRide", "GravelRide", "EBikeRide"], TIPOS_TREK = ["Hike", "Walk"];
function mapear(a) {
  const t = a.sport_type || a.type, km = Math.round((a.distance || 0) / 10) / 100, min = Math.round((a.moving_time || 0) / 6) / 10;
  const base = { stravaId: a.id, fecha: (a.start_date_local || "").slice(0, 10), nombre: a.name, km, min,
    fc: a.average_heartrate ? Math.round(a.average_heartrate) : null, fcmax: a.max_heartrate ? Math.round(a.max_heartrate) : null,
    desnivel: a.total_elevation_gain ? Math.round(a.total_elevation_gain) : null, cal: a.calories ? Math.round(a.calories) : (a.kilojoules ? Math.round(a.kilojoules) : null),
    velKmh: a.average_speed ? Math.round(a.average_speed * 36) / 10 : null, velMaxKmh: a.max_speed ? Math.round(a.max_speed * 36) / 10 : null,
    cadencia: a.average_cadence ? Math.round(a.average_cadence * (TIPOS_RUN.includes(t) ? 2 : 1)) : null, potencia: a.average_watts ? Math.round(a.average_watts) : null,
    temp: a.average_temp ?? null, trainer: !!a.trainer };
  if (TIPOS_RUN.includes(t)) return { ...base, clase: "run", trail: t === "TrailRun", cinta: !!a.trainer };
  if (TIPOS_BICI.includes(t)) return { ...base, clase: "bici", indoor: t === "VirtualRide" || !!a.trainer };
  if (TIPOS_TREK.includes(t)) return { ...base, clase: "trek", caminata: t === "Walk" };
  if (t === "WeightTraining" || t === "Workout" || t === "Crossfit") return { ...base, clase: "gym" };
  return null;
}

export default async (req) => {
  if (req.method === "GET") {
    const id = (process.env.STRAVA_CLIENT_ID || "").trim(), secret = (process.env.STRAVA_CLIENT_SECRET || "").trim();
    return Response.json({ clientId: id ? (/^\d+$/.test(id) ? "ok" : "raro (tiene que ser solo números)") : "falta", clientSecret: secret ? (/^[0-9a-f]{40}$/.test(secret) ? "ok" : "raro (largo " + secret.length + ")") : "falta" });
  }
  if (req.method !== "POST") return new Response("Método no permitido", { status: 405 });
  let body; try { body = await req.json(); } catch { return Response.json({ error: "Pedido inválido" }, { status: 400 }); }
  const uid = await uidFromToken(body.idToken);
  if (!uid) return Response.json({ error: "Sesión no válida. Volvé a entrar a la app." }, { status: 401 });
  try {
    if (body.action === "start") {
      const { id } = claves();
      const nonce = crypto.randomUUID();
      await getStore("strava-estado").setJSON(nonce, { uid, t: Date.now() });
      const url = `https://www.strava.com/oauth/authorize?client_id=${encodeURIComponent(id)}&redirect_uri=${encodeURIComponent(REDIRECT)}&response_type=code&approval_prompt=auto&scope=read,activity:read_all&state=${nonce}`;
      return Response.json({ url });
    }
    if (body.action === "status") {
      const t = await tokens().get(uid, { type: "json" });
      return Response.json({ conectado: !!t, atleta: t ? t.atleta : null });
    }
    if (body.action === "disconnect") {
      const t = await tokenVigente(uid);
      if (t) await fetch("https://www.strava.com/oauth/deauthorize", { method: "POST", headers: { Authorization: "Bearer " + t.access_token } }).catch(() => {});
      await tokens().delete(uid);
      return Response.json({ ok: true });
    }
    if (body.action === "sync") {
      const t = await tokenVigente(uid);
      if (!t) return Response.json({ conectado: false, actividades: [] });
      const after = Math.max(0, Math.floor(Number(body.after) || (Date.now() / 1000 - 30 * 86400)));
      const out = [];
      for (let page = 1; page <= 4; page++) {
        const r = await fetch(`https://www.strava.com/api/v3/athlete/activities?after=${after}&per_page=50&page=${page}`, { headers: { Authorization: "Bearer " + t.access_token } });
        if (r.status === 429) return Response.json({ error: "Strava pidió esperar unos minutos (demasiados pedidos)." }, { status: 429 });
        if (!r.ok) return Response.json({ error: "Strava respondió " + r.status }, { status: 502 });
        const lista = await r.json();
        lista.forEach((a) => { const m = mapear(a); if (m) out.push(m); });
        if (lista.length < 50) break;
      }
      return Response.json({ conectado: true, actividades: out });
    }
    return Response.json({ error: "Acción desconocida" }, { status: 400 });
  } catch (e) {
    return Response.json({ error: e.message }, { status: 500 });
  }
};

export const config = { path: "/api/strava" };
