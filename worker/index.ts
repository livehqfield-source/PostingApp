// LiveHQ on Cloudflare Workers (free plan): the whole posting app plus HQ Live's website.
// - The website's ready-made pages (_site/, built by `npm run pages`) are served by Cloudflare directly.
// - Everything else (/api, /app, /login, /review, /m photos and videos) goes to the same app that runs on
//   Render (src/app.ts); wrangler.jsonc lists those paths under run_worker_first.
// - Instead of a timer, Cloudflare wakes the worker every minute (the cron in wrangler.jsonc) to publish
//   what's due, and every 5 and 15 minutes to refresh channels and numbers.
// Keys (TURSO_*, RESEND_API_KEY, APP_SECRET, GOOGLE_*, META_*, ...) are set in Cloudflare under the
// worker's Settings > Variables and Secrets, never in this file.
import { app } from "../src/app.js";
import { runtime } from "../src/runtime.js";
import { makeRater, type Presence } from "../src/rateCore.js";
import { refreshChannels, refreshMetrics, tick } from "../src/scheduler.js";
import "../src/presence-analyzer.cjs"; // sets globalThis.PRESENCE

interface Env { ASSETS: { fetch: (req: Request) => Promise<Response> }; PUBLISHING?: string }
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

const APP_PATHS = /^\/(api|app|login|review|m)(\/|$|\.)|^\/app\.js$/;

export default {
  fetch(req: Request, env: Env, ctx: Ctx) {
    assets = env.ASSETS;
    const { pathname } = new URL(req.url);
    if (pathname === "/api/ping" && !publishingOn(env)) return Response.json({ ok: true, publishing: "paused" });
    if (APP_PATHS.test(pathname)) return app.fetch(req, env, ctx as never);
    return env.ASSETS.fetch(req);
  },
  // Every minute: publish what's due. Every 5 minutes: channels and comments. Every 15: follower numbers.
  async scheduled(event: { scheduledTime: number }, env: Env, ctx: Ctx) {
    assets = env.ASSETS;
    if (!publishingOn(env)) return;
    const minute = new Date(event.scheduledTime).getUTCMinutes();
    const jobs: Promise<unknown>[] = [tick()];
    if (minute % 5 === 2) jobs.push(refreshChannels().catch((e) => console.error("channel refresh failed", e)));
    if (minute % 15 === 7) jobs.push(refreshMetrics().catch((e) => console.error("metrics refresh failed", e)));
    ctx.waitUntil(Promise.all(jobs));
  },
};
