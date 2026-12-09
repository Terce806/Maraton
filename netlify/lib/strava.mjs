// Utilidades de Strava compartidas por /api/strava y el webhook
import { getStore } from "@netlify/blobs";

export const tokens = () => getStore("strava");

export function claves() {
  const id = (process.env.STRAVA_CLIENT_ID || "").trim(), secret = (process.env.STRAVA_CLIENT_SECRET || "").trim();
  if (!id || !secret) throw new Error("Faltan las claves de Strava en Netlify (STRAVA_CLIENT_ID y STRAVA_CLIENT_SECRET).");
  return { id, secret };
}

// índice atleta de Strava -> cuenta de la app (para el webhook)
export async function indexarAtleta(uid, t) {
  if (t && t.atleta && t.atleta.id) await tokens().set("ath-" + t.atleta.id, uid);
}

export async function tokenVigente(uid) {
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
export function mapear(a) {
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

