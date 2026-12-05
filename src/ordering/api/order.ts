// Public ordering API (customers). Routes injected only when PUBLIC_ORDERING=1.
//   GET  /api/order/info            → today's pickup slots, paused flag
//   POST /api/order/create          → place an order (re-priced on the server)
//   GET  /api/order/status?o=&k=    → status for the customer's order page
import type { APIRoute } from "astro";
import { env } from "../../lib/server/env";
import { cfg, localNow, slotsFor, priceLines, Invalid } from "../logic";
import { createOrder, getOrder, getSetting, recentByPhone } from "../db";
import { mailRestaurant } from "../mail";

export const prerender = false;
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const tz = () => env("SITE_TZ") || "Europe/Madrid";
const testAnytime = () => env("ORDER_TEST_ANYTIME") === "1";

async function today() {
  const now = localNow(tz());
  const paused = (await getSetting("paused_on")) === now.ymd;
  return { now, s: slotsFor(now, { paused, testAnytime: testAnytime() }) };
}

export const GET: APIRoute = async ({ params, url }) => {
  try {
    if (params.action === "info") {
      const { s } = await today();
      return json({ ...s, payment: cfg.payment, prep: cfg.prepMinutes });
    }
    if (params.action === "status") {
      const o = await getOrder(Number(url.searchParams.get("o")));
      if (!o || o.k !== url.searchParams.get("k")) return json({ error: "not found" }, 404);
      return json({ num: o.num, status: o.status, reason: o.reason, pickup_date: o.pickup_date, pickup_time: o.pickup_time, name: o.name,
        lines: JSON.parse(o.lines), total_cents: o.total_cents, payment: o.payment, paid: !!o.paid, test: !!o.test });
    }
  } catch (e) { console.error(e); return json({ error: "No se pudo cargar. Inténtalo de nuevo." }, 502); }
  return json({ error: "not found" }, 404);
};

export const POST: APIRoute = async ({ params, request, url }) => {
  if (params.action !== "create") return json({ error: "not found" }, 404);
  const o = request.headers.get("origin");
  if (!o || new URL(o).host !== url.host) return json({ error: "origin" }, 403);
  let b: Record<string, any> = {};
  try { b = await request.json(); } catch { /* empty */ }
  if (b.website) return json({ ok: true }); // honeypot
  try {
    const name = String(b.name || "").trim().slice(0, 60);
    const phone = String(b.phone || "").replace(/[^\d+]/g, "").slice(0, 16);
    const email = String(b.email || "").trim().toLowerCase().slice(0, 120);
    const notes = String(b.notes || "").trim().slice(0, 400);
    if (name.length < 2) throw new Invalid("Escribe tu nombre.");
    if (phone.replace(/\D/g, "").length < 9) throw new Invalid("Escribe un teléfono válido para avisarte.");
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Invalid("Ese email no parece correcto.");
    const { now, s } = await today();
    if (!s.slots.length) throw new Invalid(s.reason === "paused" ? "Ahora mismo no aceptamos pedidos online." : "Hoy ya no aceptamos pedidos online para recoger.");
    const time = String(b.time || "");
    if (!s.slots.includes(time)) throw new Invalid("Esa hora ya no está disponible. Elige otra.");
    const priced = priceLines(b.lines, now.ymd);
    if (Number(b.expectCents) && Number(b.expectCents) !== priced.totalCents) throw new Invalid("Algún precio ha cambiado. Revisa el total y vuelve a enviar.");
    if ((await recentByPhone(phone, new Date(Date.now() - 3600e3).toISOString())) >= cfg.maxOrdersPerPhonePerHour) throw new Invalid("Has hecho varios pedidos seguidos. Llámanos para cualquier cambio.");
    const row = await createOrder({ pickup_date: s.ymd, pickup_time: time, name, phone, email: email || null, notes: notes || null,
      lines: JSON.stringify(priced.lines), total_cents: priced.totalCents, payment: cfg.payment, lang: b.lang === "en" ? "en" : "es", test: s.test || env("ORDER_TEST") === "1" ? 1 : 0 });
    const full = await getOrder(row.id);
    if (full) await mailRestaurant(full, url.origin);
    return json({ ok: true, id: row.id, k: row.k, num: row.num });
  } catch (e) {
    if (e instanceof Invalid) return json({ error: e.message }, 400);
    console.error(e);
    return json({ error: "No se pudo enviar el pedido. Inténtalo de nuevo o llámanos." }, 502);
  }
};
