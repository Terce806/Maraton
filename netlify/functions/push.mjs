// /api/push — guarda el celular, las preferencias y la agenda de cada cuenta. También manda un aviso de prueba.
import { store, setupPush, uidFromToken, sendToUser } from "../lib/shared.mjs";

const PUBLICA = "BMr9tNdx-NALfaTwoSGHhAm9MzLGtZWCnuXRWQ1V1aC4MYhIcwVgqdo6BUu_NFJ3Mn_MDx9PH6qR19Gg6Lo1wL8";

export default async (req) => {
  if (req.method === "GET") {
    const diag = (process.env.DIAG_TOKEN || "").trim();
    if (!diag || req.headers.get("x-diag-token") !== diag) return new Response("No encontrado", { status: 404 });
    // diagnóstico sin datos privados: ¿están las claves y funciona el guardado?
    const pub = (process.env.VAPID_PUBLIC_KEY || "").trim(), priv = (process.env.VAPID_PRIVATE_KEY || "").trim();
    let guardado = false;
    try { const s = store(); await s.set("_diag", String(Date.now())); guardado = !!(await s.get("_diag")); } catch (e) { guardado = "error: " + e.message; }
    return Response.json({ clavePublica: pub ? (pub === PUBLICA ? "ok" : "no coincide con la de la app") : "falta", clavePrivada: priv ? (priv.length === 43 ? "ok" : "largo raro: " + priv.length) : "falta", guardado });
  }
  if (req.method !== "POST") return new Response("Método no permitido", { status: 405 });
  let body;
  try { body = await req.json(); } catch { return Response.json({ error: "Pedido inválido" }, { status: 400 }); }
  const uid = await uidFromToken(body.idToken);
  if (!uid) return Response.json({ error: "Sesión no válida. Volvé a entrar a la app." }, { status: 401 });

  const s = store();
  const rec = (await s.get(uid, { type: "json" })) || { subs: [], prefs: {}, agenda: {}, sent: {} };

  if (body.subscription && body.subscription.endpoint) {
    rec.subs = (rec.subs || []).filter((x) => x.endpoint !== body.subscription.endpoint);
    rec.subs.push(body.subscription);
    rec.subs = rec.subs.slice(-5);
  }
  if (body.unsubscribe) rec.subs = (rec.subs || []).filter((x) => x.endpoint !== body.unsubscribe);
  if (body.prefs) rec.prefs = body.prefs;
  if (body.agenda) rec.agenda = body.agenda;
  if (body.tomado && typeof body.tomado === "string") {
    rec.tomados = rec.tomados || {};
    rec.tomados[body.tomado.slice(0, 120)] = 1;
    const lim = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
    for (const k of Object.keys(rec.tomados)) if (k.slice(0, 10) < lim) delete rec.tomados[k];
  }
  rec.updated = new Date().toISOString();

  let enviados = null; const errores = [];
  if (body.test) {
    try {
      const wp = setupPush();
      enviados = await sendToUser(wp, rec, { title: "🔔 ¡Los avisos funcionan!", body: "Te vamos a avisar del agua, las comidas y el entreno.", url: "/" }, errores);
    } catch (e) {
      await s.setJSON(uid, rec);
      return Response.json({ error: e.message }, { status: 500 });
    }
  }
  await s.setJSON(uid, rec);
  return Response.json({ ok: true, celulares: (rec.subs || []).length, enviados, errores });
};

export const config = { path: "/api/push" };
