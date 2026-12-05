// TBH ordering add-on: shared, framework-free logic (used by the Worker API and at build time).
// Pickup only. Prices always come from menu.json on the server; the browser never decides a price.
import menuJson from "../data/menu.json";
import hoursJson from "../data/hours.json";
import closuresJson from "../data/closures.json";
import cfgJson from "../data/ordering.json";

export type Size = { es: string; en: string; price: number };
export type MenuItem = { id: string; cat: string; name: string; name_en: string; price: number | null; priceMax?: number | null; sizes?: Size[]; status: string; soldOutOn: string | null };
export type Line = { id: string; size?: number; qty: number };
export type PricedLine = { id: string; size: number | null; qty: number; name: string; name_en: string; unit: number; total: number };

export const cfg = cfgJson as typeof cfgJson;
const menu = menuJson as { categories: { id: string; visible: boolean }[]; items: MenuItem[] };
const hours = hoursJson as { week: [string, string][][] };
const closures = closuresJson as { from: string; to: string }[];

const cents = (n: number) => Math.round(n * 100);

/** Can this dish be ordered online at all (ignoring today's sold-out flag)? Fixed price or explicit sizes only. */
export function orderable(i: MenuItem) {
  if (i.status === "off" || cfg.exclude.includes(i.id) || cfg.excludeCats.includes(i.cat)) return false;
  const cat = menu.categories.find((c) => c.id === i.cat);
  if (!cat || !cat.visible) return false;
  if (i.sizes?.length) return true;
  return i.price != null && !(i.priceMax && i.priceMax > i.price);
}

/** Wall-clock "now" in the restaurant's time zone. */
export function localNow(tz: string, at = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" })
    .formatToParts(at).map((x) => [x.type, x.value]));
  const dow = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(p.weekday);
  return { ymd: `${p.year}-${p.month}-${p.day}`, dow, mins: +p.hour * 60 + +p.minute };
}
const toM = (s: string) => +s.slice(0, 2) * 60 + +s.slice(3);
const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export type Slots = { ymd: string; slots: string[]; reason: "ok" | "closed-day" | "holiday" | "too-late" | "paused"; test?: boolean; nextOpen?: string };

/** Pickup times still available today. testAnytime: on preview sites, invent slots outside opening hours so the flow can be tried any time. */
export function slotsFor(now: { ymd: string; dow: number; mins: number }, opts: { paused?: boolean; testAnytime?: boolean } = {}): Slots {
  const step = cfg.slotMinutes, ready = now.mins + cfg.prepMinutes;
  let reason: Slots["reason"] = "ok";
  let slots: string[] = [];
  const holiday = closures.some((c) => c.from <= now.ymd && c.to >= now.ymd);
  const shifts = hours.week[now.dow] || [];
  if (opts.paused) reason = "paused";
  else if (holiday) reason = "holiday";
  else if (!shifts.length) reason = "closed-day";
  else {
    for (const [a, b] of shifts) {
      const first = Math.ceil(Math.max(ready, toM(a) + cfg.prepMinutes) / step) * step;
      for (let t = first; t <= toM(b) - cfg.lastSlotBeforeClose; t += step) slots.push(hhmm(t));
    }
    if (!slots.length) reason = "too-late";
  }
  if (!slots.length && opts.testAnytime && reason !== "paused") {
    const first = Math.ceil(ready / step) * step;
    slots = Array.from({ length: 8 }, (_, k) => hhmm(first + k * step)).filter((s, k, a) => k === 0 || s > a[0]);
    return { ymd: now.ymd, slots, reason: "ok", test: true };
  }
  return { ymd: now.ymd, slots, reason };
}

export class Invalid extends Error {}

/** Re-price a basket from the menu. Throws Invalid with a customer-friendly Spanish message. */
export function priceLines(lines: unknown, today: string): { lines: PricedLine[]; totalCents: number } {
  if (!Array.isArray(lines) || !lines.length) throw new Invalid("Tu pedido está vacío.");
  if (lines.length > cfg.maxLines) throw new Invalid("Demasiados platos distintos en un pedido. Llámanos.");
  const out: PricedLine[] = [];
  for (const raw of lines as Line[]) {
    const it = menu.items.find((i) => i.id === String(raw?.id));
    const qty = Math.floor(Number(raw?.qty));
    if (!it || !orderable(it)) throw new Invalid("Un plato de tu pedido ya no está disponible. Revisa el pedido.");
    if (it.soldOutOn === today) throw new Invalid(`${it.name} está agotado hoy.`);
    if (!(qty >= 1 && qty <= cfg.maxQty)) throw new Invalid("Cantidad no válida.");
    let unit = it.price ?? 0, size: number | null = null, name = it.name, name_en = it.name_en || it.name;
    if (it.sizes?.length) {
      size = Math.floor(Number(raw.size));
      const s = it.sizes[size];
      if (!s) throw new Invalid(`Elige un tamaño para ${it.name}.`);
      unit = s.price; name = `${it.name} (${s.es})`; name_en = `${name_en} (${s.en || s.es})`;
    }
    const prev = out.find((l) => l.id === it.id && l.size === size);
    if (prev) { prev.qty = Math.min(cfg.maxQty, prev.qty + qty); prev.total = cents(prev.unit) * prev.qty / 100; continue; }
    out.push({ id: it.id, size, qty, name, name_en, unit, total: (cents(unit) * qty) / 100 });
  }
  return { lines: out, totalCents: out.reduce((s, l) => s + cents(l.unit) * l.qty, 0) };
}

/** What the carta needs to render add buttons (built into the static page). */
export const clientMenu = () => menu.items.filter(orderable).map((i) => ({
  id: i.id, n: i.name, ne: i.name_en || i.name, p: i.price, s: i.sizes?.map((s) => ({ es: s.es, en: s.en, p: s.price })) ?? null,
}));
