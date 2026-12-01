// Corre cada 15 minutos: revisa la hora de cada persona y manda los avisos que tocan
import { store, setupPush, sendToUser } from "../lib/shared.mjs";

const DIAS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function ahora(tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz || "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short" }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { fecha: `${p.year}-${p.month}-${p.day}`, min: parseInt(p.hour) * 60 + parseInt(p.minute), dia: DIAS.indexOf(p.weekday) };
}
const toMin = (hhmm) => { const [h, m] = String(hhmm || "").split(":").map(Number); return isNaN(h) ? -1 : h * 60 + (m || 0); };
const toca = (hhmm, now) => { const t = toMin(hhmm); const d = now.min - t; return t >= 0 && d >= 0 && d < 15; };

export default async () => {
  let wp;
  try { wp = setupPush(); } catch (e) { console.log(e.message); return; }
  const s = store();
  const { blobs } = await s.list();
  for (const { key } of blobs) {
    const rec = await s.get(key, { type: "json" });
    if (!rec || !(rec.subs || []).length) continue;
    const pr = rec.prefs || {}, now = ahora(pr.tz), hoy = (rec.agenda || {})[now.fecha] || {};
    const avisos = [];
    const add = (id, payload) => { const k = `${now.fecha}|${id}`; if (!rec.sent[k]) { rec.sent[k] = 1; avisos.push(payload); } };
    rec.sent = rec.sent || {};

    if (pr.agua && pr.agua.on) for (const h of pr.agua.horas || []) if (toca(h, now)) add("agua" + h, { title: "💧 Hora de un vaso de agua", body: "Tocá + vaso en la app para llevar la cuenta.", url: "/?tab=inicio", tag: "agua" });
    if (pr.entreno && pr.entreno.on && toca(pr.entreno.hora, now) && hoy.entreno) add("entreno", { title: "🏃 Hoy toca: " + hoy.entreno, body: hoy.entrenoNota || "Cuando termines, subí la captura y se carga sola.", url: "/?tab=inicio", tag: "entreno" });
    if (pr.comidas && pr.comidas.on) for (const [tipo, h] of Object.entries(pr.comidas.horas || {})) {
      if (!toca(h, now)) continue;
      const c = (hoy.comidas || {})[tipo];
      add("comida" + tipo, c ? { title: `🍽 ${tipo}: ${c}`, body: "Tocá ✓ Comí esto cuando termines.", url: "/?tab=cocina", tag: "comida" } : { title: `🍽 Hora de ${tipo.toLowerCase()}`, body: "Anotá lo que comas en la app.", url: "/?tab=cocina", tag: "comida" });
    }
    if (pr.pesaje && pr.pesaje.on && now.dia === Number(pr.pesaje.dia ?? 1) && toca(pr.pesaje.hora, now)) add("pesaje", { title: "⚖️ Toca pesarse", body: "En ayunas, después del baño. Cargalo en la app.", url: "/?tab=perfil", tag: "pesaje" });
    if (pr.sueno && pr.sueno.on && toca(pr.sueno.hora, now)) add("sueno", { title: "🌙 ¿Cómo dormiste?", body: "Cargá tu sueño: ajusta tu energía y el plan del día.", url: "/?tab=sleep", tag: "sueno" });

    // Embarazo: turnos (el día antes a las 20 h y 2 h antes) y vitaminas
    const hhmm = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
    for (const t of hoy.turnos || []) {
      const m = t.hora ? Math.max(7 * 60, toMin(t.hora) - 120) : 8 * 60;
      if (toca(hhmm(m), now)) add("turno" + t.titulo + t.hora, { title: "📅 Hoy: " + t.titulo, body: (t.hora ? "A las " + t.hora + ". " : "") + (t.nota || ""), url: "/?tab=emb", tag: "turno" });
    }
    const man = (rec.agenda || {})[new Date(Date.parse(now.fecha + "T12:00:00Z") + 86400000).toISOString().slice(0, 10)] || {};
    if (toca("20:00", now)) for (const t of man.turnos || []) add("turnoM" + t.titulo + t.hora, { title: "📅 Mañana: " + t.titulo, body: (t.hora ? "A las " + t.hora + ". " : "") + (t.nota || ""), url: "/?tab=emb", tag: "turno" });
    if (hoy.vit && toca(hoy.vit, now)) add("vit", { title: "💊 Vitaminas", body: "¿Ya tomaste lo que te indicó tu obstetra? Marcalo en la app.", url: "/?tab=emb", tag: "vit" });

    for (const a of avisos) await sendToUser(wp, rec, a);
    // limpiar registros de envíos de más de 3 días
    const lim = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
    for (const k of Object.keys(rec.sent)) if (k.slice(0, 10) < lim) delete rec.sent[k];
    await s.setJSON(key, rec);
  }
};

export const config = { schedule: "*/15 * * * *" };
