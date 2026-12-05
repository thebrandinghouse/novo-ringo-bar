// Order emails via Resend (same account as the panel login emails). Failures never block an order.
import { env } from "../lib/server/env";
import site from "../data/site.json";
import type { Order } from "./db";

const eur = (c: number) => (c / 100).toLocaleString("es-ES", { minimumFractionDigits: 2 }) + " €";
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

async function send(to: string, subject: string, html: string, text: string) {
  const key = env("RESEND_API_KEY"), from = env("ORDER_MAIL_FROM") || env("PANEL_MAIL_FROM");
  if (!key || !from || !to) return;
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, html, text }),
    });
    if (!r.ok) console.error("resend", r.status, (await r.text()).slice(0, 200));
  } catch (e) { console.error("resend", e); }
}

const wrap = (inner: string) => `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;padding:24px;color:#1C1714">${inner}
  <p style="font-size:13px;color:#8A7E74;margin-top:28px">${esc(site.name)} · ${esc(site.address.street)}, ${esc(site.address.city)} · ${esc(site.phoneDisplay)}</p></div>`;
const linesHtml = (o: Order, en: boolean) => (JSON.parse(o.lines) as { qty: number; name: string; name_en: string; total: number }[])
  .map((l) => `<tr><td style="padding:4px 0">${l.qty} × ${esc(en ? l.name_en : l.name)}</td><td style="text-align:right">${eur(Math.round(l.total * 100))}</td></tr>`).join("");

/** Customer: status change (accepted / ready / rejected). */
export async function mailCustomer(o: Order, origin: string) {
  if (!o.email) return;
  const en = o.lang === "en";
  const link = `${origin}/pedido?o=${o.id}&k=${o.k}${en ? "&l=en" : ""}`;
  const T = {
    accepted: en ? [`Order ${o.num} accepted`, `We're on it. Pick it up at <b>${o.pickup_time}</b>.`] : [`Pedido ${o.num} aceptado`, `Ya lo estamos preparando. Recógelo a las <b>${o.pickup_time}</b>.`],
    ready: en ? [`Order ${o.num} is ready`, `Your order is ready to pick up.`] : [`Pedido ${o.num} listo`, `Tu pedido está listo para recoger.`],
    rejected: en ? [`Order ${o.num} could not be accepted`, `Sorry, we can't prepare this order${o.reason ? `: ${esc(o.reason)}` : ""}. Call us if you have questions.`] : [`No podemos aceptar el pedido ${o.num}`, `Lo sentimos, no podemos preparar este pedido${o.reason ? `: ${esc(o.reason)}` : ""}. Llámanos si tienes dudas.`],
  } as Record<string, string[]>;
  const t = T[o.status]; if (!t) return;
  await send(o.email, `${t[0]} · ${site.name}`, wrap(`<h1 style="font-family:Georgia,serif;font-size:26px;margin:0 0 12px">${t[0]}</h1>
    <p style="font-size:16px;line-height:1.5">${t[1]}</p><table style="width:100%;font-size:15px;margin:16px 0">${linesHtml(o, en)}
    <tr><td style="padding-top:8px;border-top:1px solid #E2D5C3"><b>Total</b></td><td style="text-align:right;padding-top:8px;border-top:1px solid #E2D5C3"><b>${eur(o.total_cents)}</b></td></tr></table>
    <p><a href="${link}" style="background:#D3201B;color:#fff;text-decoration:none;font-weight:700;padding:14px 22px;border-radius:999px;display:inline-block">${en ? "See my order" : "Ver mi pedido"}</a></p>`),
    `${t[0]}. ${link}`);
}

/** Restaurant: a new order arrived (backup to the panel alarm). */
export async function mailRestaurant(o: Order, origin: string) {
  const to = env("ORDER_NOTIFY"); if (!to) return;
  await send(to, `Nuevo pedido ${o.num} · recoger ${o.pickup_time} · ${eur(o.total_cents)}`, wrap(`<h1 style="font-family:Georgia,serif;font-size:26px;margin:0 0 12px">Pedido ${o.num} · ${o.pickup_time}</h1>
    <p style="font-size:16px">${esc(o.name)} · ${esc(o.phone)}</p><table style="width:100%;font-size:15px;margin:16px 0">${linesHtml(o, false)}</table>
    ${o.notes ? `<p style="background:#FFF4D6;padding:10px 12px;border-radius:8px">${esc(o.notes)}</p>` : ""}
    <p><a href="${origin}/panel/pedidos" style="background:#D3201B;color:#fff;text-decoration:none;font-weight:700;padding:14px 22px;border-radius:999px;display:inline-block">Abrir Pedidos</a></p>`),
    `Pedido ${o.num} a las ${o.pickup_time}: ${origin}/panel/pedidos`);
}
