// /api/strava — conecta la cuenta de Strava y trae las actividades
import { getStore } from "@netlify/blobs";
import { uidFromToken } from "../lib/shared.mjs";
import { tokens, claves, tokenVigente, mapear, indexarAtleta } from "../lib/strava.mjs";

const SITE = "https://marathon-terce.netlify.app";
const REDIRECT = SITE + "/api/strava-callback";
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
      if (t) await indexarAtleta(uid, t).catch(() => {});
      return Response.json({ conectado: !!t, atleta: t ? t.atleta : null });
    }
    if (body.action === "disconnect") {
      const t = await tokenVigente(uid);
      if (t) await fetch("https://www.strava.com/oauth/deauthorize", { method: "POST", headers: { Authorization: "Bearer " + t.access_token } }).catch(() => {});
      if (t && t.atleta && t.atleta.id) await tokens().delete("ath-" + t.atleta.id).catch(() => {});
      await tokens().delete(uid);
      return Response.json({ ok: true });
    }
    if (body.action === "sync") {
      const t = await tokenVigente(uid);
      if (!t) return Response.json({ conectado: false, actividades: [] });
      await indexarAtleta(uid, t).catch(() => {});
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
