// Worker entry for sites with the ordering add-on: the normal Astro handler + the OrderBook Durable Object.
import { handle } from "@astrojs/cloudflare/handler";
export { OrderBook } from "./orderbook";
export default { fetch: handle };
