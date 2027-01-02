// Builds the public website for a static host into _site/.
// Cloudflare Pages: the site sits at the root of its address (the default).
// For GitHub Pages set PAGES_BASE=/PostingApp: every link that starts at the site root
// ("/services", "/img/...") then gets that prefix. Links to the posting app itself (/app, /login, /review)
// point to the app's own server instead, since a static host can only show ready-made pages.
// Run after `npm run site`:  node tools/pages.mjs
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const BASE = (process.env.PAGES_BASE ?? "").replace(/\/$/, "");
const SITE = (process.env.SITE_URL ?? "https://hqlive.hq-live-639.workers.dev").replace(/\/$/, "");
// Where the posting app lives. Empty: on the same address (the Cloudflare worker runs it too).
const APP = (process.env.APP_URL ?? "").replace(/\/$/, "");
const OUT = "_site";
// The posting app's own pages need its server: left out only when the app lives somewhere else (APP_URL)
const SKIP = new Set(APP ? ["app.html", "app.js", "login.html", "review.html", "hub"] : []);
const TO_APP = /^\/(app|login|review|api|m)(\/|$|\?|#)/;

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT);
for (const f of readdirSync("public")) if (!SKIP.has(f)) cpSync(join("public", f), join(OUT, f), { recursive: true, filter: (src) => !/\/(\.taste-skill|shots)(\/|$)/.test(src) });

const fix = (url) => (url.startsWith("//") || !url.startsWith("/") ? url : TO_APP.test(url) && APP ? APP + url : BASE + url);
const fixHtml = (s) => s
  .replace(/\b(href|src|action|poster)="(\/[^"]*)"/g, (_, a, u) => `${a}="${fix(u)}"`)
  .replace(/\bsrcset="([^"]*)"/g, (_, v) => `srcset="${v.replace(/(^|,\s*)(\/[^\s,]+)/g, (m, p, u) => p + fix(u))}"`)
  .replace(/url\((['"]?)(\/[^)'"]*)\1\)/g, (_, q, u) => `url(${q}${fix(u)}${q})`);

const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const pages = [];
for (const p of walk(OUT)) {
  if (p.endsWith(".html")) {
    const html = readFileSync(p, "utf8");
    writeFileSync(p, fixHtml(html));
    if (!/\/work\/|\/hub\/|\/tiktok\/|(404|app|login|review)\.html$/.test(p) && !/<meta name="robots" content="noindex">/.test(html)) pages.push(relative(OUT, p).replace(/(index)?\.html$/, ""));
  } else if (p.endsWith(".css")) writeFileSync(p, readFileSync(p, "utf8").replace(/url\((['"]?)(\/[^)'"]*)\1\)/g, (_, q, u) => `url(${q}${fix(u)}${q})`));
}
writeFileSync(join(OUT, "robots.txt"), `User-agent: *\nDisallow: /app\nDisallow: /login\nDisallow: /api/\nDisallow: /review/\n\nSitemap: ${SITE}/sitemap.xml\n`);
writeFileSync(join(OUT, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.sort().map((p) => `  <url><loc>${SITE}/${p}</loc></url>`).join("\n")}\n</urlset>\n`);
console.log(`Static site in ${OUT}/: ${pages.length} pages, base ${BASE || "/"}, app ${APP || "on the same address"}`);
