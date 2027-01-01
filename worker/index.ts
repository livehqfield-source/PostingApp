// LiveHQ on Cloudflare Workers (free plan): the whole posting app plus HQ Live's website.
// - The website's ready-made pages (_site/, built by `npm run pages`) are served by Cloudflare directly.
// - Everything else (/api, /app, /login, /review, /m photos and videos, /models speech models for Capture) goes to the same app that runs on
//   Render (src/app.ts); wrangler.jsonc lists those paths under run_worker_first.
// - Instead of a timer, Cloudflare wakes the worker every minute (the cron in wrangler.jsonc) to publish
//   what's due, and every 5 and 15 minutes to refresh channels and numbers.
// Keys (TURSO_*, RESEND_API_KEY, APP_SECRET, GOOGLE_*, META_*, ...) are set in Cloudflare under the
// worker's Settings > Variables and Secrets, never in this file.
import { app, commentHelperRun, betaCheckinRun } from "../src/app.js";
import { runtime } from "../src/runtime.js";
import { makeRater, type Presence } from "../src/rateCore.js";
import { refreshChannels, refreshMetrics, tick } from "../src/scheduler.js";
import { nextAccounts } from "../src/db.js";
import { checkProspects } from "../src/prospects.js";
import "../src/presence-analyzer.cjs"; // sets globalThis.PRESENCE

interface Env { ASSETS: { fetch: (req: Request) => Promise<Response> }; PUBLISHING?: string; AI?: { run: (model: string, input: object) => Promise<{ response?: unknown }> } }
// Cloudflare's own AI (the "ai" line in wrangler.jsonc). Free up to 10,000 units a day; after that it answers with an error until midnight UTC.
const AI_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
function connectAi(env: Env) {
  if (!env.AI || runtime.textAi) return;
  const ai = env.AI;
  runtime.textAi = async ({ system, user, maxTokens }) => {
    const r = await ai.run(process.env.CF_AI_MODEL || AI_MODEL, { messages: [{ role: "system", content: system }, { role: "user", content: user }], max_tokens: maxTokens, temperature: 0.2 });
    return typeof r.response === "string" ? r.response : r.response ? JSON.stringify(r.response) : null; // JSON answers can come back already read
  };
}
// Automatic publishing runs only when PUBLISHING is "on" (wrangler.jsonc). It starts paused after a move,
// so posts that came due while the app was offline don't all go out at once before the owner has checked them.
const publishingOn = (env: Env) => env.PUBLISHING === "on";
interface Ctx { waitUntil: (p: Promise<unknown>) => void; passThroughOnException?: () => void }

runtime.host = "worker";

// public/app.html is at /app, login.html at /login, ... in the assets (Cloudflare drops ".html")
let assets: Env["ASSETS"] | null = null;
runtime.serveFile = (path) => async (c) => {
  const url = new URL(c.req.url);
  url.pathname = path.replace(/^\.\/public/, "").replace(/\.html$/, "").replace(/\/index$/, "/");
  url.search = "";
  const r = await assets!.fetch(new Request(url, { headers: c.req.raw.headers }));
  return new Response(r.body, r);
};

// The rating checker: Cloudflare already blocks requests to private networks, so only the address's shape is checked.
async function assertPublicUrl(raw: string) {
  const u = new URL(raw);
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("Only web addresses can be checked");
  if (u.username || u.password) throw new Error("Addresses with a login can't be checked");
  if (u.port && u.port !== "80" && u.port !== "443") throw new Error("That address uses an unusual port");
  if (!u.hostname.includes(".") || /^[\d.]+$|^\[|localhost|\.local$|\.internal$/i.test(u.hostname)) throw new Error("That isn't a public website address");
  return u;
}
// The checker passes `credentials: 'omit'` to fetch, which Cloudflare doesn't accept, so it's dropped here.
const plainFetch = globalThis.fetch.bind(globalThis);
(globalThis as { fetch: typeof fetch }).fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  if (init && "credentials" in init) { const { credentials: _c, ...rest } = init; init = rest; }
  return plainFetch(input, init);
};
runtime.ratePresence = makeRater(() => (globalThis as unknown as { PRESENCE: Presence }).PRESENCE, assertPublicUrl);

runtime.readPage = async (raw) => {
  let url = raw;
  for (let hop = 0; hop < 5; hop++) {
    await assertPublicUrl(url);
    const r = await plainFetch(url, { redirect: "manual", signal: AbortSignal.timeout(15_000), headers: { "user-agent": "Mozilla/5.0 (compatible; HQLiveResearch/1.0)", accept: "text/html,*/*;q=0.8" } });
    const loc = r.headers.get("location");
    if (r.status >= 300 && r.status < 400 && loc) { await r.body?.cancel(); url = new URL(loc, url).href; continue; }
    if (!r.ok) throw new Error(`it answered ${r.status}`);
    const reader = r.body?.getReader(), dec = new TextDecoder();
    let html = "", size = 0;
    while (reader && size < 1_000_000) { const { done, value } = await reader.read(); if (done) break; size += value.byteLength; html += dec.decode(value, { stream: true }); }
    await reader?.cancel().catch(() => {});
    return { url, html };
  }
  throw new Error("too many redirects");
};

const APP_PATHS = /^\/(api|app|login|review|m|models|hooks)(\/|$|\.)|^\/app\.js$/;

export default {
  fetch(req: Request, env: Env, ctx: Ctx) {
    assets = env.ASSETS; connectAi(env);
    const { pathname } = new URL(req.url);
    if (pathname === "/api/ping" && !publishingOn(env)) return Response.json({ ok: true, publishing: "paused" });
    if (APP_PATHS.test(pathname)) return app.fetch(req, env, ctx as never);
    return env.ASSETS.fetch(req);
  },
  // Each cron in wrangler.jsonc is its own run, with its own allowance of about 50 outside calls (free plan),
  // so each run does a small share of the work:
  //   every minute      publish up to 2 due posts (a backlog goes out 2 a minute)
  //   every 5 minutes   videos and comments for the next 2 channels
  //   every 15 minutes  follower counts and likes for the next 2 channels
//   every 2 minutes   Find clients: check the next 3 businesses' websites
  async scheduled(event: { cron: string }, env: Env, ctx: Ctx) {
    assets = env.ASSETS; connectAi(env);
    if (!publishingOn(env)) return;
    const job = event.cron === "*/5 * * * *" ? nextAccounts("channels", 2).then((a) => refreshChannels(a))
      : event.cron === "*/15 * * * *" ? nextAccounts("metrics", 2).then((a) => refreshMetrics(a)).then(() => commentHelperRun(3)).then(() => betaCheckinRun())
      // Find clients: checks the websites of a few businesses found on OpenStreetMap and writes their emails.
      : event.cron === "*/2 * * * *" ? checkProspects(runtime.ratePresence!, 3, process.env.PUBLIC_URL || "https://hqlive.hq-live-639.workers.dev")
      : tick(2);
    ctx.waitUntil(job.catch((e) => console.error(`scheduled job ${event.cron} failed`, e)));
  },
};
