// Renders a share picture for each guide (public/og/guide-<slug>.jpg): what Facebook and WhatsApp show when a guide is shared.
// Run after adding or renaming a guide: node site/og-guides.mjs
import { createRequire } from "node:module";
import { readFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { GUIDES } from "./guides.mjs";
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const b64 = (p) => readFileSync(here(p)).toString("base64");
const LOGO = "data:image/svg+xml;base64," + b64("./hqlive-logo-on-dark.svg");
const FONTS = `@font-face{font-family:Inter;font-weight:400 600;src:url(data:font/woff2;base64,${b64("../public/fonts/inter-latin.woff2")}) format("woff2")}
@font-face{font-family:"Space Grotesk";font-weight:500 700;src:url(data:font/woff2;base64,${b64("../public/fonts/space-grotesk-latin.woff2")}) format("woff2")}`;
const page = (g) => `<html><head><meta charset="utf-8"><style>${FONTS}
body{margin:0;width:1200px;height:630px;background:#0E0B14;color:#fff;font-family:Inter,sans-serif;position:relative;overflow:hidden}
.g1{position:absolute;left:-220px;top:-260px;width:700px;height:700px;border-radius:50%;background:radial-gradient(circle,rgba(61,220,132,.45),transparent 65%)}
.g2{position:absolute;right:-260px;bottom:-320px;width:900px;height:900px;border-radius:50%;background:radial-gradient(circle,rgba(124,58,237,.75),transparent 65%)}
.c{position:absolute;inset:70px 80px;display:flex;flex-direction:column;justify-content:space-between}
.k{font-weight:600;font-size:24px;letter-spacing:.14em;text-transform:uppercase;color:#3DDC84}
h1{font:700 ${g.title.length > 60 ? 62 : 70}px/1.05 "Space Grotesk",sans-serif;margin:18px 0 0;letter-spacing:-.02em;max-width:1000px}
.f{display:flex;justify-content:space-between;align-items:center;font-size:24px;font-weight:600;color:#DCD6E8}
.f img{width:220px}.f span{background:#3DDC84;color:#0E0B14;border-radius:999px;padding:12px 24px}
</style></head><body><div class="g1"></div><div class="g2"></div><div class="c">
<div><div class="k">Free guide · ${g.read} min read</div><h1>${g.title}</h1></div>
<div class="f"><img src="${LOGO}" alt=""><span>Read it free →</span></div></div></body></html>`;

const { chromium } = createRequire(import.meta.url)("playwright"); // needs Playwright installed
mkdirSync(here("../public/og"), { recursive: true });
const browser = await chromium.launch();
const p = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const g of GUIDES) {
  await p.setContent(page(g)); await p.waitForTimeout(400);
  await p.screenshot({ path: here(`../public/og/guide-${g.slug}.jpg`), type: "jpeg", quality: 86 });
}
await browser.close();
console.log("Share pictures for", GUIDES.length, "guides");
