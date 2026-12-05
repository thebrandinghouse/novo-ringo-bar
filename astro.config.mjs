// @ts-check
// TBH site engine. Deploy target is chosen at build time:
//   DEPLOY_TARGET=cloudflare (default)  → Cloudflare Workers (static assets + panel API Worker)
//   DEPLOY_TARGET=vercel                → Vercel (legacy; sites not yet migrated)
import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";

const target = process.env.DEPLOY_TARGET || (process.env.VERCEL ? "vercel" : "cloudflare"); // Vercel builds keep working during the move
const adapter =
  target === "vercel"
    ? (await import("@astrojs/vercel")).default({ webAnalytics: { enabled: true } })
    : (await import("@astrojs/cloudflare")).default({ imageService: "compile", prerenderEnvironment: "node", ...(process.env.WRANGLER_CONFIG ? { configPath: process.env.WRANGLER_CONFIG } : {}) }); // pages + images built in Node (sharp, qrcode); only the panel API runs in the Worker

// TBH ordering add-on (pickup orders). Off unless PUBLIC_ORDERING=1 — production builds are unchanged.
const ordering = process.env.PUBLIC_ORDERING === "1";
const orderingRoutes = {
  name: "tbh-ordering",
  hooks: {
    "astro:config:setup": ({ injectRoute }) => {
      injectRoute({ pattern: "/pedido", entrypoint: "./src/ordering/pages/pedido.astro" });
      injectRoute({ pattern: "/panel/pedidos", entrypoint: "./src/ordering/pages/pedidos.astro" });
      injectRoute({ pattern: "/api/order/[action]", entrypoint: "./src/ordering/api/order.ts" });
      injectRoute({ pattern: "/api/pedidos/[action]", entrypoint: "./src/ordering/api/pedidos.ts" });
    },
  },
};

export default defineConfig({
  site: process.env.SITE_URL || "https://www.ringopizzeria.com",
  output: "static", // every public page is prerendered HTML; only /api/panel/* runs on demand
  adapter,
  session: false, // the panel uses its own signed cookie; no Astro sessions/KV needed
  trailingSlash: "never",
  build: { inlineStylesheets: "always" }, // no render-blocking CSS request
  // Old URLs from the client's previous site
  redirects: { "/hacer-pedido": "/#pedir", "/pedir-a-ringo": "/#pedir" },
  integrations: [
    ...(ordering ? [orderingRoutes] : []),
    sitemap({
      filter: (page) => !page.includes("/panel") && !page.includes("/404") && !page.includes("/pedido"),
      i18n: { defaultLocale: "es", locales: { es: "es-ES", en: "en-GB" } },
    }),
  ],
});
