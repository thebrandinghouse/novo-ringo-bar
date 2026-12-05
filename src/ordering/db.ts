// Thin client for the OrderBook Durable Object (binding ORDERS). The API routes only talk to this file,
// so the storage can be swapped (e.g. D1) without touching them.
import { env as cfEnv } from "cloudflare:workers";
import type { Order, NewOrder, OrderBook } from "./orderbook";
export type { Order } from "./orderbook";

const book = () => {
  const ns = (cfEnv as unknown as { ORDERS?: DurableObjectNamespace<OrderBook> }).ORDERS;
  if (!ns) throw new Error("Durable Object binding ORDERS is not configured.");
  return ns.get(ns.idFromName("orders"));
};
export const createOrder = (o: NewOrder) => book().create(o) as Promise<{ id: number; num: number; k: string }>;
export const getOrder = (id: number) => book().get(id) as Promise<Order | null>;
export const recentByPhone = (phone: string, since: string) => book().recentByPhone(phone, since) as Promise<number>;
export const listOrders = (today: string) => book().list(today) as Promise<Order[]>;
export const setStatus = (id: number, s: Order["status"], reason: string | null = null) => book().setStatus(id, s, reason) as Promise<Order | null>;
export const getSetting = (k: string) => book().getSetting(k) as Promise<string | null>;
export const setSetting = (k: string, v: string | null) => book().setSetting(k, v) as Promise<void>;
