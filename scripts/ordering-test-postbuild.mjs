// Test/preview builds of the ordering add-on: keep them out of search engines.
import fs from "node:fs";
const f = "dist/client/_headers";
const cur = fs.existsSync(f) ? fs.readFileSync(f, "utf8") : "";
if (!cur.includes("X-Robots-Tag")) fs.writeFileSync(f, cur + "\n/*\n  X-Robots-Tag: noindex, nofollow\n");
fs.writeFileSync("dist/client/robots.txt", "User-agent: *\nDisallow: /\n");
console.log("ordering test: noindex headers + robots.txt written");
