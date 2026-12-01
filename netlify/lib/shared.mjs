// Utilidades compartidas por las funciones de avisos
import { getStore } from "@netlify/blobs";
import webpush from "web-push";

const FIREBASE_API_KEY = "AIzaSyCLRLe9AaXOBlbZG22d7F_-T_HqFzfwujU"; // clave pública del proyecto (la misma que usa la web)

export const store = () => getStore("avisos");

export function setupPush() {
  const pub = process.env.VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) throw new Error("Faltan las claves VAPID en Netlify (Environment variables).");
  webpush.setVapidDetails("https://marathon-terce.netlify.app", pub.trim(), priv.trim());
  return webpush;
}

// Verifica el login de Firebase y devuelve el uid de la cuenta
export async function uidFromToken(idToken) {
  if (!idToken) return null;
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_API_KEY}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken })
  });
  if (!r.ok) return null;
  const j = await r.json();
  return (j.users && j.users[0] && j.users[0].localId) || null;
}

// Manda un aviso a todos los celulares de una cuenta; borra los que ya no existen
export async function sendToUser(wp, rec, payload, errores) {
  const vivos = [];
  let ok = 0;
  for (const sub of rec.subs || []) {
    try { await wp.sendNotification(sub, JSON.stringify(payload), { TTL: 3600, urgency: payload.alarma ? "high" : "normal" }); vivos.push(sub); ok++; }
    catch (e) {
      if (errores) errores.push(`${new URL(sub.endpoint).host}: ${e.statusCode || ""} ${(e.body || e.message || "").toString().slice(0, 160)}`);
      if (e.statusCode !== 404 && e.statusCode !== 410) vivos.push(sub);
    }
  }
  rec.subs = vivos;
  return ok;
}
