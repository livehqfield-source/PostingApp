// LiveHQ on a normal Node server (locally with npm start): the app from app.ts, plus the
// agency website's pages, the sitemap, the scheduler and the keep-alive. On Cloudflare, worker/index.ts does this job.
import { serve } from "@hono/node-server";
import { ensureYtdlp, linkFetch } from "./linkFetch.js";
import { serveStatic } from "@hono/node-server/serve-static";
import type { Context } from "hono";
import { readFile } from "node:fs/promises";
import { readdirSync, statSync } from "node:fs";
import { app, googleFile } from "./app.js";
import { now } from "./db.js";
import { runtime } from "./runtime.js";
import { ratePresence, readPage } from "./rate.js";
import { startScheduler } from "./scheduler.js";
import { startKeepAlive } from "./keepalive.js";

runtime.host = "node";
runtime.serveFile = (path) => serveStatic({ path });
runtime.ratePresence = ratePresence;
runtime.readPage = readPage;
export { app };

// Tells Google which pages to list (the website) and which to leave out (the backend).
// When each page last changed (the deploy that last rebuilt it)
const lastmod = (p: string) => { try { return statSync(`./public/${p || "index"}.html`).mtime.toISOString().slice(0, 10); } catch { return now().slice(0, 10); } };
const GUIDE_SLUGS = (() => { try { return readdirSync("./public/guides").filter((f) => f.endsWith(".html")).map((f) => f.slice(0, -5)); } catch { return []; } })();
const SITE_PAGES = ["", "services", "how-we-work", "packages", "guides", ...GUIDE_SLUGS.map((g) => "guides/" + g), "free-page-check", "rate", "post-packs", "free-post-maker", "qr-menu", "review-card", "our-work", "faq", "contact", "client-portal", "privacy", "terms"];
const origin = (c: Context) => new URL(c.req.url).origin.replace(/^http:\/\/(?!localhost)/, "https://");
app.get("/robots.txt", (c) => c.text(`User-agent: *\nDisallow: /app\nDisallow: /login\nDisallow: /api/\nDisallow: /review/\n\nSitemap: ${origin(c)}/sitemap.xml\n`));
app.get("/sitemap.xml", (c) => {
  c.header("Content-Type", "application/xml; charset=utf-8");
  return c.body(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${SITE_PAGES.map((p) => `  <url><loc>${origin(c)}/${p}</loc><lastmod>${lastmod(p)}</lastmod><priority>${p === "" ? "1.0" : ["contact", "services", "free-page-check"].includes(p) ? "0.8" : p.startsWith("guides") ? "0.7" : "0.6"}</priority></url>`).join("\n")}\n</urlset>\n`);
});
app.get("/:file{google[A-Za-z0-9_-]+\\.html}", (c) => {
  const f = googleFile();
  return f && c.req.param("file") === f ? c.text(`google-site-verification: ${f}`) : c.notFound();
});

// The agency website's pages, at clean addresses (/services, /contact, …). Built by site/build.mjs.
for (const page of ["services", "our-work", "how-we-work", "client-portal", "packages", "faq", "contact", "guides", "free-page-check", "rate", ...GUIDE_SLUGS.map((g) => "guides/" + g)]) {
  app.get(`/${page}`, serveStatic({ path: `./public/${page}.html` }));
  app.get(`/${page}/`, (c) => c.redirect(`/${page}`, 301));
  app.get(`/${page}.html`, (c) => c.redirect(`/${page}`, 301));
}
// Privacy and terms keep working at .html too: TikTok, Google and Meta have those addresses on file.
for (const page of ["privacy", "terms"]) app.get(`/${page}`, serveStatic({ path: `./public/${page}.html` }));
// Example designs (public/work/<name>/): their files are relative, so the address needs its closing slash
// The game hub (public/hub/): its links are relative to the folder, so the address needs its closing slash
app.get("/hub", (c) => c.redirect("/hub/", 301));
app.get("/work/:name{[a-z0-9-]+}", (c) => c.redirect(`/work/${c.req.param("name")}/`, 301));
app.use("/*", serveStatic({ root: "./public" }));
app.get("*", async (c) => c.html(await readFile("./public/404.html", "utf8"), 404));

/** The old address on Render (Render sets RENDER itself): everything is at the new address now. */
export const NEW_SITE = "https://hqlive.hq-live-639.workers.dev";
export async function movedFrom(req: Request): Promise<Response> {
  const u = new URL(req.url);
  const link = await linkFetch(req); // Capture's link downloader runs here: Cloudflare can't run yt-dlp
  if (link) return link;
  if (u.pathname === "/api/health" || u.pathname === "/api/ping") return Response.json({ ok: true, moved: NEW_SITE }); // Render's own check
  return new Response(null, { status: 308, headers: { location: NEW_SITE + u.pathname + u.search } });
}

if (process.env.LIVEHQ_NO_LISTEN !== "1" && process.env.RENDER) {
  // No scheduler here: it works on the same database as Cloudflare, with older keys, so it must not publish or refresh anything
  serve({ fetch: movedFrom, port: Number(process.env.PORT ?? 3000) }, () => console.log(`Moved: sending visitors to ${NEW_SITE}`));
  void ensureYtdlp(); // get Capture's link fetcher ready while nobody is waiting
} else if (process.env.LIVEHQ_NO_LISTEN !== "1") {
  const port = Number(process.env.PORT ?? 3000);
  serve({ fetch: app.fetch, port }, () => console.log(`LiveHQ running on http://localhost:${port}`));
  startScheduler();
  startKeepAlive();
}
