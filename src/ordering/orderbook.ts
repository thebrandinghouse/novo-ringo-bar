// Order storage: one SQLite-backed Durable Object per site ("OrderBook").
// Strongly consistent, free on the Workers plan, needs no extra API permissions. Orders never go into git.
import { DurableObject } from "cloudflare:workers";

export type Order = {
  id: number; num: number; k: string; created_at: string; updated_at: string; pickup_date: string; pickup_time: string;
  name: string; phone: string; email: string | null; notes: string | null; lines: string; total_cents: number;
  payment: string; paid: number; status: "new" | "accepted" | "ready" | "done" | "rejected"; reason: string | null; lang: string; test: number;
};
export type NewOrder = Omit<Order, "id" | "num" | "k" | "created_at" | "updated_at" | "status" | "reason" | "paid">;

export class OrderBook extends DurableObject {
  sql: SqlStorage;
  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as any);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT, num INTEGER NOT NULL, k TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      pickup_date TEXT NOT NULL, pickup_time TEXT NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT, notes TEXT,
      lines TEXT NOT NULL, total_cents INTEGER NOT NULL, payment TEXT NOT NULL, paid INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'new', reason TEXT, lang TEXT NOT NULL DEFAULT 'es', test INTEGER NOT NULL DEFAULT 0)`);
    this.sql.exec(`CREATE INDEX IF NOT EXISTS orders_day ON orders(pickup_date, status)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`);
  }
  private one<T>(q: string, ...v: unknown[]) { return (this.sql.exec(q, ...v).toArray()[0] as T) ?? null; }

  create(o: NewOrder) {
    const now = new Date().toISOString();
    const k = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
    const num = (this.one<{ n: number }>(`SELECT COALESCE(MAX(num),0)+1 AS n FROM orders WHERE pickup_date=?`, o.pickup_date)!).n; // daily ticket 1, 2, 3…
    return this.one<{ id: number; num: number; k: string }>(`INSERT INTO orders (num,k,created_at,updated_at,pickup_date,pickup_time,name,phone,email,notes,lines,total_cents,payment,lang,test)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id, num, k`,
      num, k, now, now, o.pickup_date, o.pickup_time, o.name, o.phone, o.email, o.notes, o.lines, o.total_cents, o.payment, o.lang, o.test)!;
  }
  get(id: number) { return this.one<Order>(`SELECT * FROM orders WHERE id=?`, id); }
  recentByPhone(phone: string, sinceIso: string) { return this.one<{ n: number }>(`SELECT COUNT(*) AS n FROM orders WHERE phone=? AND created_at>=?`, phone, sinceIso)!.n; }
  list(today: string) {
    return this.sql.exec(`SELECT * FROM orders WHERE pickup_date=? OR (pickup_date<? AND status IN ('new','accepted','ready')) ORDER BY pickup_date, pickup_time, id`, today, today).toArray() as unknown as Order[];
  }
  setStatus(id: number, status: Order["status"], reason: string | null) {
    this.sql.exec(`UPDATE orders SET status=?, reason=?, updated_at=? WHERE id=?`, status, reason, new Date().toISOString(), id);
    return this.get(id);
  }
  getSetting(key: string) { return this.one<{ value: string }>(`SELECT value FROM settings WHERE key=?`, key)?.value ?? null; }
  setSetting(key: string, value: string | null) {
    if (value == null) this.sql.exec(`DELETE FROM settings WHERE key=?`, key);
    else this.sql.exec(`INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, key, value);
  }
}
