// HQ Live's website on Cloudflare (free plan).
// Cloudflare serves the ready-made pages in _site/ by itself; this small program only answers the
// website's three forms of traffic, the same way the posting app on Render does:
//   POST /api/leads  the enquiry form: saves it in the Turso database, rates any links, emails the client and the owner
//   POST /api/rate   the free "Rate your business" tool
//   POST /api/hit    the visit counter for the backend's Website page
// Keys (TURSO_DATABASE_URL, TURSO_AUTH_TOKEN, RESEND_API_KEY, LEADS_EMAIL, APP_SECRET, ...) are set in
// Cloudflare under the worker's Settings > Variables and Secrets, never in this file.
import { createClient, type Client, type InValue } from "@libsql/client/web";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { alertsOn, alertsTo, esc, leadEmail, sendClientMail, sendMail } from "../src/notify.js";
import { clientEmail, findLinks, rateLinks, ratingHtml, ratingText, type Links } from "../src/leadRating.js";
import { makeRater, type Presence, type RateInput } from "../src/rateCore.js";
import { SITE_EVENTS, deviceOf, isBot, sourceOf, visitorOf } from "../src/siteEvents.js";
import "../src/presence-analyzer.cjs"; // sets globalThis.PRESENCE

interface Env {
  ASSETS: { fetch: (req: Request) => Promise<Response> };
  SELF?: { fetch: (req: Request) => Promise<Response> };
  TURSO_DATABASE_URL?: string;
  TURSO_AUTH_TOKEN?: string;
}
interface Ctx { waitUntil: (p: Promise<unknown>) => void }

/* ---------------- Database (the same Turso database the posting app uses) ---------------- */
let client: Client | null = null;
const dbFor = (env: Env) => {
  if (!env.TURSO_DATABASE_URL) throw new Error("TURSO_DATABASE_URL isn't set in Cloudflare.");
  return (client ??= createClient({ url: env.TURSO_DATABASE_URL, authToken: env.TURSO_AUTH_TOKEN }));
};
const now = () => new Date().toISOString();
const newId = (prefix: string) => prefix + "_" + randomBytes(9).toString("base64url");
async function run(env: Env, sql: string, ...args: InValue[]) { await dbFor(env).execute({ sql, args }); }
async function get<T>(env: Env, sql: string, ...args: InValue[]): Promise<T | undefined> {
  const rs = await dbFor(env).execute({ sql, args });
  return rs.rows[0] ? (Object.fromEntries(rs.columns.map((c, i) => [c, rs.rows[0][i]])) as T) : undefined;
}
const logActivity = (env: Env, ws: string, message: string) => run(env, "INSERT INTO activity (workspace_id, at, message) VALUES (?, ?, ?)", ws, now(), message);
const owner = (env: Env) => get<{ id: string }>(env, "SELECT id FROM workspaces ORDER BY created_at LIMIT 1");
const ownerEmail = async (env: Env, ws: string) => (await get<{ email: string }>(env, "SELECT email FROM users WHERE workspace_id=? ORDER BY created_at LIMIT 1", ws))?.email;

/* ---------------- Helpers ---------------- */
class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const ipOf = (req: Request) => req.headers.get("cf-connecting-ip") ?? "internal";
// A few tries per 15 minutes per visitor (kept per Cloudflare server, so it's a rough limit)
const attempts = new Map<string, { n: number; at: number }>();
function throttle(key: string, max = 10) {
  const a = attempts.get(key);
  if (a && Date.now() - a.at < 15 * 60_000) { if (a.n >= max) throw new HttpError(429, "Too many attempts. Try again in 15 minutes."); a.n++; }
  else attempts.set(key, { n: 1, at: Date.now() });
  if (attempts.size > 5000) attempts.clear();
}

/* ---------------- The rating checker ---------------- */
// Cloudflare already blocks requests to private networks, so only the address's shape is checked here.
async function assertPublicUrl(raw: string) {
  const u = new URL(raw);
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("Only web addresses can be checked");
  if (u.username || u.password) throw new Error("Addresses with a login can't be checked");
  if (u.port && u.port !== "80" && u.port !== "443") throw new Error("That address uses an unusual port");
  if (!u.hostname.includes(".") || /^[\d.]+$|^\[|localhost|\.local$|\.internal$/i.test(u.hostname)) throw new Error("That isn't a public website address");
  return u;
}
// The checker passes `credentials: 'omit'` to fetch, which Cloudflare doesn't accept, so it gets a fetch without it
const plainFetch = globalThis.fetch.bind(globalThis);
(globalThis as { fetch: typeof fetch }).fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  if (init && "credentials" in init) { const { credentials: _c, ...rest } = init; init = rest; }
  return plainFetch(input, init);
};
const ratePresence = makeRater(() => (globalThis as unknown as { PRESENCE: Presence }).PRESENCE, assertPublicUrl);

/* ---------------- POST /api/rate ---------------- */
const RateReq = z.object({
  name: z.string().trim().min(1, "Please add your business name.").max(120),
  website: z.string().trim().max(300).default(""), facebook: z.string().trim().max(300).default(""),
  instagram: z.string().trim().max(300).default(""), tiktok: z.string().trim().max(300).default(""),
}).refine((b) => b.website || b.facebook || b.instagram || b.tiktok, { message: "Add your website or at least one social media link." });

async function rate(req: Request, env: Env) {
  const b = RateReq.parse(await req.json());
  const internal = ipOf(req) === "internal"; // an enquiry being rated (below), not a visitor
  if (!internal) throttle("rate:" + ipOf(req));
  let result: { overall: number };
  try { result = (await ratePresence(b as RateInput)) as { overall: number }; }
  catch (e) { throw new HttpError(400, (e as Error).message || "We couldn't check that. Check the links and try again."); }
  if (!internal) {
    const o = await owner(env).catch(() => undefined);
    if (o) await logActivity(env, o.id, `Rating tool: ${b.name}${b.website ? " (" + b.website + ")" : ""} scored ${result.overall}/5`).catch(() => {});
  }
  return json(result);
}

/* ---------------- POST /api/leads ---------------- */
const Lead = z.object({
  name: z.string().trim().min(1, "Please add your name.").max(100), business: z.string().trim().max(120).default(""),
  email: z.string().trim().toLowerCase().email("Please check your email address."), phone: z.string().trim().max(40).default(""),
  services: z.array(z.string().max(40)).max(10).default([]), message: z.string().trim().max(3000).default(""),
  website: z.string().max(200).optional(), // hidden field people never fill in; bots do
});
type LeadIn = z.infer<typeof Lead>;

async function leads(req: Request, env: Env, ctx: Ctx) {
  const b = Lead.parse(await req.json());
  if (b.website) return json({ ok: true }); // a bot: pretend it worked
  throttle("lead:" + ipOf(req));
  const o = await owner(env);
  if (!o) throw new HttpError(409, "Enquiries aren't open yet.");
  await run(env, "INSERT INTO leads (id, workspace_id, name, business, email, phone, services, message, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
    newId("ld"), o.id, b.name, b.business, b.email, b.phone, b.services.join(", "), b.message, now());
  await logActivity(env, o.id, `New website enquiry from ${b.name}${b.business ? " (" + b.business + ")" : ""}`);
  // The emails go out after the reply: a failed email never loses the enquiry, it's already saved
  if (alertsOn()) ctx.waitUntil(enquiryEmails(env, o.id, b, new URL(req.url).origin));
  return json({ ok: true });
}

// The rating runs as its own request (through the SELF binding), so a slow or heavy check can't
// stop the emails: if it fails, the emails still go, just without the rating.
async function rateViaSelf(env: Env, origin: string, input: { name: string } & Links) {
  const req = new Request(origin + "/api/rate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) });
  const r = env.SELF ? await env.SELF.fetch(req) : await ratePresenceDirect(input);
  if (r instanceof Response) {
    const j = (await r.json().catch(() => ({}))) as { error?: string };
    if (!r.ok) throw new Error(j.error || `the check stopped (${r.status})`);
    return j;
  }
  return r;
}
const ratePresenceDirect = (input: RateInput) => ratePresence(input);

async function enquiryEmails(env: Env, ws: string, b: LeadIn, origin: string) {
  try {
    const to = alertsTo(await ownerEmail(env, ws));
    const links = findLinks(`${b.message}\n${b.business}`);
    const { rating, error } = await rateLinks(b.business || b.name, links, (input) => rateViaSelf(env, origin, input), 25_000);
    if (rating) await logActivity(env, ws, `Enquiry from ${b.name}: rated ${rating.overall}/5`).catch(() => {});
    let clientNote = "";
    try {
      const cm = clientEmail(b.name, b.business, links, rating);
      await sendClientMail(b.email, cm.subject, cm.html, cm.text, to || undefined);
      clientNote = `Sent ${b.email} their ${rating ? "rating" : "confirmation"} email.`;
    } catch (e) {
      const msg = (e as Error).message;
      clientNote = /\(403\)|verify a domain|testing emails/i.test(msg)
        ? `Couldn't email ${b.email} their rating yet: Resend only sends to your own address. Forward this rating to them for now.`
        : `Couldn't email ${b.email}: ${msg}`;
    }
    const parts = [rating ? ratingHtml(rating, links, { allChecks: true, fixCount: 20 }) : error ? `<p style="color:#B91C1C">Couldn't rate their links: ${esc(error)}</p>` : `<p style="color:#555">No website or social links in the enquiry, so no rating.</p>`,
      `<p style="font-size:13px;color:#555">${esc(clientNote)}</p>`];
    const text = [rating ? ratingText(rating, links, { allChecks: true, fixCount: 20 }) : error ? `Couldn't rate their links: ${error}` : "No links in the enquiry, so no rating.", clientNote].join("\n\n");
    const m = leadEmail(b, origin, { html: parts.join("\n"), text, score: rating?.overall });
    await sendMail(to, m.subject, m.html, m.text, b.email);
  } catch (e) {
    console.error("Lead alert email failed:", (e as Error).message);
    await logActivity(env, ws, `Email problem: ${(e as Error).message}`.slice(0, 300)).catch(() => {});
  }
}

/* ---------------- POST /api/hit ---------------- */
const Hit = z.object({ kind: z.enum(SITE_EVENTS), path: z.string().max(300), referrer: z.string().max(500).default(""), utm: z.string().max(60).default("") });
async function hit(req: Request, env: Env) {
  const ua = req.headers.get("user-agent") ?? "";
  if (isBot(ua) || /(^|;\s*)lhq_dev=1/.test(req.headers.get("cookie") ?? "")) return new Response(null, { status: 204 });
  const b = Hit.safeParse(await req.json().catch(() => ({})));
  if (!b.success) return new Response(null, { status: 204 });
  try { throttle("hit:" + ipOf(req), 60); } catch { return new Response(null, { status: 204 }); }
  const path = b.data.path.split(/[?#]/)[0].replace(/\.html$/, "").replace(/\/index$/, "/").replace(/(.)\/$/, "$1") || "/";
  await run(env, "INSERT INTO site_visits (at, kind, path, source, device, visitor) VALUES (?,?,?,?,?,?)",
    now(), b.data.kind, path.slice(0, 120), sourceOf(b.data.referrer, b.data.utm, new URL(req.url).hostname), deviceOf(ua), visitorOf(ipOf(req), ua, now().slice(0, 10)));
  return new Response(null, { status: 204 });
}

/* ---------------- GET /api/status ---------------- */
// Says which settings are in place (never their values) and the last email problem, for setting up.
async function status(env: Env) {
  const set = (k: string) => Boolean(process.env[k]);
  let db = false, emailProblem: string | null = null;
  try {
    const o = await owner(env); db = Boolean(o);
    const row = o && (await get<{ message: string; at: string }>(env, "SELECT message, at FROM activity WHERE workspace_id=? AND message LIKE 'Email problem:%' AND at > ? ORDER BY id DESC LIMIT 1", o.id, new Date(Date.now() - 864e5).toISOString()));
    emailProblem = row ? `${row.at}: ${row.message.replace(/re_[A-Za-z0-9_]+/g, "re_…")}` : null;
  } catch { /* no database yet */ }
  return json({ database: db, emailKey: set("RESEND_API_KEY"), leadsEmail: set("LEADS_EMAIL"), appSecret: set("APP_SECRET"), gmailScript: set("GMAIL_SCRIPT_URL") && set("GMAIL_SCRIPT_KEY"), emailProblem });
}

/* TEMPORARY: free-plan CPU test, removed after testing */
async function probe(req: Request) {
  const { scryptSync, randomBytes: rb } = await import("node:crypto");
  const q = new URL(req.url).searchParams, op = q.get("op"), mb = Math.min(Number(q.get("mb") || 1), 10);
  if (op === "scrypt") { scryptSync("a test password", rb(16), 64); return json({ ok: op }); }
  if (op === "b64") { const b = Buffer.alloc(mb * 1048576, 7); const s = b.toString("base64"); const back = Buffer.from(s, "base64"); return json({ ok: op, mb, len: back.length }); }
  if (op === "json") { const s = JSON.stringify({ d: Buffer.alloc(mb * 1048576, 7).toString("base64") }); return json({ ok: op, mb, len: JSON.parse(s).d.length }); }
  if (op === "pbkdf2") { await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new Uint8Array(16), iterations: Number(q.get("it") || 100000) }, await crypto.subtle.importKey("raw", new TextEncoder().encode("pw"), "PBKDF2", false, ["deriveBits"]), 256); return json({ ok: op }); }
  return json({ ok: "noop" });
}

/* ---------------- Routing ---------------- */
export default {
  async fetch(req: Request, env: Env, ctx: Ctx): Promise<Response> {
    const { pathname } = new URL(req.url);
    if (!pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    try {
      if (req.method !== "POST" && pathname !== "/api/status" && pathname !== "/api/_probe") throw new HttpError(405, "Use POST.");
      if (pathname === "/api/leads") return await leads(req, env, ctx);
      if (pathname === "/api/rate") return await rate(req, env);
      if (pathname === "/api/hit") return await hit(req, env);
      if (pathname === "/api/status") return await status(env);
      if (pathname === "/api/_probe") return await probe(req); // TEMPORARY: free-plan CPU test, removed after testing
      throw new HttpError(404, "Not found.");
    } catch (e) {
      if (e instanceof z.ZodError) return json({ error: e.issues[0]?.message ?? "Please check the form." }, 400);
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: "Something went wrong on our side. Please WhatsApp us instead." }, 500);
    }
  },
};
