// Strava vuelve acá después de que autorizás; guarda el acceso y te lleva de vuelta a la app
import { getStore } from "@netlify/blobs";

const SITE = "https://marathon-terce.netlify.app";
const volver = (estado) => Response.redirect(`${SITE}/?tab=perfil&strava=${estado}`, 302);

export default async (req) => {
  const u = new URL(req.url);
  const code = u.searchParams.get("code"), state = u.searchParams.get("state"), err = u.searchParams.get("error");
  if (err) return volver("cancelado");
  if (!code || !state) return volver("error");
  const est = getStore("strava-estado");
  const info = await est.get(state, { type: "json" });
  await est.delete(state);
  if (!info || Date.now() - info.t > 15 * 60000) return volver("vencido");
  const scope = u.searchParams.get("scope") || "";
  if (scope.indexOf("activity:read") < 0) return volver("sinpermiso");
  const r = await fetch("https://www.strava.com/oauth/token", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: (process.env.STRAVA_CLIENT_ID || "").trim(), client_secret: (process.env.STRAVA_CLIENT_SECRET || "").trim(), code, grant_type: "authorization_code" }) });
  if (!r.ok) return volver("error");
  const j = await r.json();
  const a = j.athlete || {};
  if (a.id) await getStore("strava").set("ath-" + a.id, info.uid);
  await getStore("strava").setJSON(info.uid, { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at,
    atleta: { id: a.id, nombre: [a.firstname, a.lastname].filter(Boolean).join(" ") } });
  return volver("ok");
};

export const config = { path: "/api/strava-callback" };
