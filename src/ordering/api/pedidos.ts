// Restaurant side of ordering (Panel → Pedidos). Same login cookie as the panel.
//   GET  /api/pedidos/list                → today's orders + paused flag
//   POST /api/pedidos/accept|ready|done|reject|reopen {id, reason?}
//   POST /api/pedidos/pause {paused: boolean}   (pause = only for today; resumes tomorrow by itself)
import type { APIRoute } from "astro";
import { env } from "../../lib/server/env";
import { currentUser, sameOrigin } from "../../lib/server/auth";
import { localNow, slotsFor } from "../logic";
import { listOrders, getOrder, setStatus, getSetting, setSetting, type Order } from "../db";
import { mailCustomer } from "../mail";

export const prerender = false;
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const tz = () => env("SITE_TZ") || "Europe/Madrid";

const view = (o: Order) => ({ id: o.id, num: o.num, status: o.status, reason: o.reason, date: o.pickup_date, time: o.pickup_time, name: o.name, phone: o.phone,
  email: !!o.email, notes: o.notes, lines: JSON.parse(o.lines), total_cents: o.total_cents, payment: o.payment, paid: !!o.paid, created_at: o.created_at, test: !!o.test });

async function state() {
  const now = localNow(tz());
  const paused = (await getSetting("paused_on")) === now.ymd;
  const s = slotsFor(now, { paused, testAnytime: env("ORDER_TEST_ANYTIME") === "1" });
  return { today: now.ymd, paused, accepting: s.slots.length > 0, reason: s.reason, test: !!s.test, orders: (await listOrders(now.ymd)).map(view) };
}

export const GET: APIRoute = async ({ params, cookies }) => {
  if (!currentUser(cookies)) return json({ error: "auth" }, 401);
  if (params.action !== "list") return json({ error: "not found" }, 404);
  try { return json(await state()); } catch (e) { console.error(e); return json({ error: "No se pudieron cargar los pedidos." }, 502); }
};

const NEXT: Record<string, { from: Order["status"][]; to: Order["status"] }> = {
  accept: { from: ["new"], to: "accepted" },
  ready: { from: ["accepted"], to: "ready" },
  done: { from: ["ready", "accepted"], to: "done" },
  reject: { from: ["new", "accepted"], to: "rejected" },
  reopen: { from: ["done", "ready"], to: "accepted" },
};

export const POST: APIRoute = async ({ params, request, cookies, url }) => {
  if (!sameOrigin(request)) return json({ error: "origin" }, 403);
  if (!currentUser(cookies)) return json({ error: "auth" }, 401);
  let b: Record<string, any> = {};
  try { b = await request.json(); } catch { /* empty */ }
  try {
    if (params.action === "pause") {
      await setSetting("paused_on", b.paused ? localNow(tz()).ymd : null);
      return json(await state());
    }
    const step = NEXT[String(params.action)];
    if (!step) return json({ error: "not found" }, 404);
    const o = await getOrder(Number(b.id));
    if (!o) return json({ error: "Ese pedido no existe." }, 404);
    if (!step.from.includes(o.status)) return json(await state()); // already moved (another device): just refresh
    const u = await setStatus(o.id, step.to, step.to === "rejected" ? String(b.reason || "").slice(0, 140) || null : null);
    if (u && ["accepted", "ready", "rejected"].includes(u.status) && params.action !== "reopen") await mailCustomer(u, url.origin);
    return json(await state());
  } catch (e) { console.error(e); return json({ error: "No se pudo guardar. Inténtalo otra vez." }, 502); }
};
