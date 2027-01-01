// LiveHQ: the posting app and the website's forms (every /api route, /app, /login, /review).
// Runs locally through src/server.ts and on Cloudflare through worker/index.ts.
import { Hono, type Context } from "hono";
import { compress } from "hono/compress";
import { cors } from "hono/cors";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { z } from "zod";
import { all, get, localMedia, logActivity, newId, now, nextAccounts, run, tx, type Stmt, type AccountRow, type PostRow, type TargetRow } from "./db.js";
import { hashPassword, verifyPassword, newToken, sha256, encrypt } from "./security.js";
import { PLATFORM_IDS, platform, platformList, type RemoteComment } from "./platforms/index.js";
import { PROVIDERS, providerById, providerFor, providerReady, tiktokCreatorInfo, type Found, type TtSettings } from "./platforms/social.js";
import { GUIDES } from "./platforms/setup.js";
import { alertsOn, alertsTo, esc, gmailOn, leadEmail, sendClientMail, sendMail } from "./notify.js";
import { DAILY_CAP, KINDS, TOWNS, blocked, checkProspects, findProspects, sentToday, textToHtml, type ProspectRow } from "./prospects.js";
import { authUrl, finishAuth, parseSecret, sendChunk, startUpload, videoTitle, youtubeConfigured } from "./platforms/youtube.js";
import { decrypt } from "./security.js";
import { claudeConfigured, draftPosts, explainAnalytics, basicDraft, fridgeScan, fridgeMeals } from "./ai.js";
import { BREAKDOWN_GUIDE, buildPromptOf, helperUrls, parseGameUrl, parseRobloxLink, placeFileName, robloxPromptOf, rootPlaceOf, starterPlace, titleOf, universeOf } from "./games.js";
import { analytics, basicInsights, bestTimes } from "./analytics.js";
import { cleanTikTokUser, eulerAccount, eulerToken, tokenAllowed } from "./tiktokLive.js";
import { checkTiktokPost, importFromNetwork, publishPost, refreshChannels, refreshComments, tick } from "./scheduler.js";
import { later, runtime, serveFile } from "./runtime.js";
import { home } from "./stocklyHome.js";
import { ringza, ringzaAdmin, hooks, twilioConfigured } from "./ringza.js";
import { slotza, szPublic } from "./slotza.js";
import { CATEGORIES, OFF_IMAGE, matchScore, offBarcode, offSearch, productKey, type Product } from "./stockly.js";
import { SITE_EVENTS, deviceOf, isBot, pruneVisits, recordHit, siteStats, sourceOf, visitorOf } from "./siteStats.js";
import { seedDemo, clearDemo, deleteBrands } from "./demo.js";
import { clientEmail, findLinks, rateLinks, ratingHtml, ratingText, type Rating } from "./leadRating.js";
import { DEFAULT_SELLING, getBrief, listBriefs, saveBrief, writeBrief, type Subject } from "./briefs.js";
import { textAiReady } from "./textAi.js";
import { dropSuggestion, notesOf, saveNote, suggestions, teamCounts, teamDrafts, WRITER_PLATFORMS, writePosts, writeReplies, writeReply, type Waiting } from "./team.js";

type User = { id: string; workspace_id: string; email: string; name: string };
type Env = { Variables: { user: User; viaKey?: boolean } };
export const app = new Hono<Env>();
const PROD = process.env.NODE_ENV === "production";
const BASE_URL = (process.env.PUBLIC_URL ?? process.env.RENDER_EXTERNAL_URL ?? (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : "")).replace(/\/$/, "");
const SESSION_DAYS = 30;
const COLORS = ["#b5651d", "#1d4ed8", "#0f766e", "#c2410c", "#be185d", "#4d7c0f", "#334155"];

class HttpError extends Error { constructor(public status: 400 | 401 | 403 | 404 | 409 | 429 | 502 | 503, msg: string) { super(msg); } }
app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.message }, err.status);
  if (err instanceof z.ZodError) return c.json({ error: err.issues.map((i) => (i.path.length ? i.path.join(".") + ": " : "") + i.message).join("; ") }, 400);
  console.error(err);
  return c.json({ error: "Something went wrong on our side." }, 500);
});

// Send pages, styles, scripts and data compressed (about a fifth of the size); photos and videos are already compressed
app.use("*", async (c, next) => (runtime.host === "worker" ? next() : compress()(c, next))); // Cloudflare compresses by itself

app.use("*", async (c, next) => {
  await next();
  // Pages are always checked for a newer version, so changes show up straight away.
  // So do the backend's script and styles (unless the address carries a ?v= version), or phones keep running an old copy.
  const type = c.res.headers.get("content-type") ?? "";
  if (c.req.method === "GET" && !c.res.headers.has("Cache-Control") && (type.startsWith("text/html") || (/javascript|text\/css/.test(type) && !c.req.query("v")))) c.header("Cache-Control", "no-cache");
  // Fonts and share pictures never change at the same address: let browsers keep them for a year
  if (/^\/(fonts|og)\//.test(c.req.path) && c.res.status === 200) c.header("Cache-Control", "public, max-age=31536000, immutable");
  // Photos and icons: let browsers keep them for a week, so a returning visitor doesn't download them again
  else if (c.req.method === "GET" && c.res.status === 200 && !c.res.headers.has("Cache-Control") && /\.(webp|jpe?g|png|svg|ico|woff2)$/.test(c.req.path)) c.header("Cache-Control", "public, max-age=604800");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "same-origin");
  // The game hub (public/hub/) and TikTok games (public/tiktok/) are shown inside the app's pages, so only they may be framed, and only by this site
  c.header("X-Frame-Options", /^\/(hub|tiktok)\//.test(c.req.path) ? "SAMEORIGIN" : "DENY");
});

// CSRF guard: state-changing API calls must be JSON, which a cross-site form can't send.
app.use("/api/*", async (c, next) => {
  // Video pieces aren't JSON; they carry a custom header instead, which a cross-site form can't set either.
  if (c.req.method !== "GET" && c.req.method !== "HEAD" && !(c.req.header("content-type") ?? "").includes("application/json") && c.req.header("x-livehq-upload") !== "1")
    throw new HttpError(400, "Send JSON.");
  await next();
});

/* ---------------- Auth ---------------- */
const attempts = new Map<string, { n: number; at: number }>();
function throttle(key: string) {
  const a = attempts.get(key);
  if (a && Date.now() - a.at < 15 * 60_000) {
    if (a.n >= 10) throw new HttpError(429, "Too many attempts. Try again in 15 minutes.");
    a.n++;
  } else attempts.set(key, { n: 1, at: Date.now() });
}
async function startSession(c: Context, userId: string) {
  const token = newToken();
  await run("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)", sha256(token), userId, new Date(Date.now() + SESSION_DAYS * 864e5).toISOString());
  setCookie(c, "lhq", token, { httpOnly: true, sameSite: "Lax", secure: PROD, path: "/", maxAge: SESSION_DAYS * 86400 });
  // Remembers this device as the owner's, so the website shows the Backend Login button here only.
  // It grants nothing by itself: getting in still needs the password.
  setCookie(c, "lhq_dev", "1", { sameSite: "Lax", secure: PROD, path: "/", maxAge: 400 * 86400 });
}
async function sessionUser(c: Context) {
  const t = getCookie(c, "lhq");
  return t ? get<{ id: string }>("SELECT s.user_id AS id FROM sessions s WHERE s.token_hash=? AND s.expires_at > ?", sha256(t), now()) : undefined;
}
const Signup = z.object({ name: z.string().trim().min(1).max(80), email: z.string().trim().toLowerCase().email(), password: z.string().min(8, "Password must be at least 8 characters").max(200), workspace: z.string().trim().max(80).optional() });
// Only the first account can sign up: after that the backend is private to its owner.
// (Set ALLOW_SIGNUP=1 in the environment to open sign-ups again.)
const signupOpen = async () => process.env.ALLOW_SIGNUP === "1" || !(await get("SELECT 1 FROM users LIMIT 1"));
app.get("/api/auth/status", async (c) => c.json({ signupOpen: await signupOpen() }));
app.post("/api/auth/signup", async (c) => {
  const b = Signup.parse(await c.req.json());
  throttle("signup:" + (c.req.header("x-forwarded-for") ?? "local"));
  if (!(await signupOpen())) throw new HttpError(403, "This backend is private. Log in with the owner's account.");
  if (await get("SELECT 1 FROM users WHERE email=?", b.email)) throw new HttpError(409, "An account with that email already exists. Log in instead.");
  const ws = newId("ws"), uid = newId("us"), t = now();
  await tx([
    ["INSERT INTO workspaces (id, name, created_at) VALUES (?,?,?)", ws, b.workspace || b.name + "'s workspace", t],
    ["INSERT INTO users (id, workspace_id, email, name, pw_hash, created_at) VALUES (?,?,?,?,?,?)", uid, ws, b.email, b.name, hashPassword(b.password), t],
  ]);
  await startSession(c, uid);
  return c.json({ ok: true });
});
app.post("/api/auth/login", async (c) => {
  const b = z.object({ email: z.string().trim().toLowerCase(), password: z.string() }).parse(await c.req.json());
  throttle("login:" + b.email);
  const u = await get<{ id: string; pw_hash: string }>("SELECT id, pw_hash FROM users WHERE email=?", b.email);
  if (!u || !verifyPassword(b.password, u.pw_hash)) throw new HttpError(401, "Wrong email or password.");
  attempts.delete("login:" + b.email);
  await startSession(c, u.id);
  return c.json({ ok: true });
});
app.post("/api/auth/logout", async (c) => {
  const t = getCookie(c, "lhq");
  if (t) await run("DELETE FROM sessions WHERE token_hash=?", sha256(t));
  deleteCookie(c, "lhq", { path: "/" });
  return c.json({ ok: true });
});

/* ---------------- Website visitor stats ---------------- */
// The website's pages call this when they open and when someone taps WhatsApp, email or Facebook.
const hitsPerIp = new Map<string, { n: number; at: number }>();
const Hit = z.object({ kind: z.enum(SITE_EVENTS), path: z.string().max(300), referrer: z.string().max(500).default(""), utm: z.string().max(60).default("") });
// The public website also runs on Cloudflare Pages (*.pages.dev); let it send enquiries, ratings and visit stats here
const pagesOrigin = (o: string) => (/^https:\/\/([a-z0-9-]+\.)*[a-z0-9-]+\.(pages|workers)\.dev$/.test(o) || o === "https://livehqfield-source.github.io" ? o : null);
for (const p of ["/api/hit", "/api/leads", "/api/rate", "/api/tiktok/trial"]) app.use(p, cors({ origin: pagesOrigin, allowMethods: ["POST"], allowHeaders: ["content-type"] }));

app.post("/api/hit", async (c) => {
  const ua = c.req.header("user-agent") ?? "";
  // Bots and the owner's own devices (the Backend Login cookie) aren't counted
  if (isBot(ua) || getCookie(c, "lhq_dev") === "1") return c.body(null, 204);
  const b = Hit.safeParse(await c.req.json().catch(() => ({})));
  if (!b.success) return c.body(null, 204);
  const ip = (c.req.header("x-forwarded-for") ?? "local").split(",")[0].trim();
  const r = hitsPerIp.get(ip);
  if (r && Date.now() - r.at < 60_000) { if (++r.n > 60) return c.body(null, 204); } else hitsPerIp.set(ip, { n: 1, at: Date.now() });
  if (hitsPerIp.size > 5000) hitsPerIp.clear();
  const path = b.data.path.split(/[?#]/)[0].replace(/\.html$/, "").replace(/\/index$/, "/").replace(/(.)\/$/, "$1") || "/";
  await recordHit({ kind: b.data.kind, path, source: sourceOf(b.data.referrer, b.data.utm, new URL(c.req.url).hostname), device: deviceOf(ua), visitor: visitorOf(ip, ua, now().slice(0, 10)) });
  later(c, pruneVisits());
  return c.body(null, 204);
});

// Everything below /api except auth, health and review links needs a session.
app.use("/api/*", async (c, next) => {
  const p = c.req.path;
  if (p.startsWith("/api/auth/") || p.startsWith("/api/review/") || p === "/api/health" || p === "/api/ping" || p === "/api/hit" || p === "/api/tiktok/token" || p === "/api/tiktok/trial" || p === "/api/tiktok/invite/open" || p === "/api/tiktok/beat" || p === "/api/tiktok/feedback" || p === "/api/overlays/key" || p === "/api/overlays/store" || p === "/api/fridgee/scan" || p === "/api/fridgee/meals" || p.startsWith("/api/stockly/") || p.startsWith("/api/ringza/") || p.startsWith("/api/slotza/") || (p === "/api/leads" && c.req.method === "POST") || (p === "/api/rate" && c.req.method === "POST")) return next();
  const t = getCookie(c, "lhq");
  let u = t ? await get<User>("SELECT u.id, u.workspace_id, u.email, u.name FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at > ?", sha256(t), now()) : undefined;
  // Or an API key ("Authorization: Bearer lhq_..."), made in Settings, for helpers like Claude.
  const bearer = /^Bearer (lhq_[\w-]{20,})$/.exec(c.req.header("authorization") ?? "")?.[1];
  if (!u && bearer) {
    const h = sha256(bearer);
    u = await get<User>("SELECT u.id, u.workspace_id, u.email, u.name FROM api_keys k JOIN users u ON u.id=k.user_id WHERE k.key_hash=?", h);
    if (u) {
      // A key can't manage keys or change the password: those need the owner logged in.
      if (p.startsWith("/api/keys") || p === "/api/account/password") throw new HttpError(403, "Log in to the backend to do this.");
      c.set("viaKey", true);
      await run("UPDATE api_keys SET last_used_at=? WHERE key_hash=?", now(), h);
    }
  }
  if (!u) throw new HttpError(401, "Please log in.");
  c.set("user", u);
  await next();
});

/* ---------------- API keys (Settings → Claude access) ---------------- */
app.get("/api/keys", async (c) => c.json(await all("SELECT id, name, hint, created_at, last_used_at FROM api_keys WHERE workspace_id=? ORDER BY created_at DESC", ws(c))));
app.post("/api/keys", async (c) => {
  const { name } = z.object({ name: z.string().trim().min(1, "Give the key a name.").max(60) }).parse(await c.req.json());
  if (((await get<{ n: number }>("SELECT COUNT(*) AS n FROM api_keys WHERE workspace_id=?", ws(c)))?.n ?? 0) >= 10) throw new HttpError(409, "You have 10 keys already. Remove one first.");
  const key = "lhq_" + newToken(), id = newId("key");
  await run("INSERT INTO api_keys (id, workspace_id, user_id, name, key_hash, hint, created_at) VALUES (?,?,?,?,?,?,?)", id, ws(c), c.get("user").id, name, sha256(key), key.slice(-4), now());
  await logActivity(ws(c), `Created the API key "${name}"`);
  return c.json({ id, name, key }); // the only time the key is shown
});
app.delete("/api/keys/:id", async (c) => {
  const r = await run("DELETE FROM api_keys WHERE id=? AND workspace_id=?", c.req.param("id"), ws(c));
  if (!r.changes) throw new HttpError(404, "Key not found.");
  await logActivity(ws(c), "Removed an API key");
  return c.json({ ok: true });
});
const ws = (c: Context<Env>) => c.get("user").workspace_id;

app.get("/api/health", async (c) => c.json({ ok: true }));

// Change password: checks the current one, then logs out every other device.
app.post("/api/account/password", async (c) => {
  const b = z.object({ current: z.string(), next: z.string().min(8, "Your new password must be at least 8 characters.").max(200) }).parse(await c.req.json());
  const u = c.get("user");
  throttle("pw:" + u.id);
  const row = await get<{ pw_hash: string }>("SELECT pw_hash FROM users WHERE id=?", u.id);
  if (!row || !verifyPassword(b.current, row.pw_hash)) throw new HttpError(400, "Your current password isn't right.");
  const keep = sha256(getCookie(c, "lhq") ?? "");
  await tx([
    ["UPDATE users SET pw_hash=? WHERE id=?", hashPassword(b.next), u.id],
    ["DELETE FROM sessions WHERE user_id=? AND token_hash<>?", u.id, keep],
  ]);
  attempts.delete("pw:" + u.id);
  return c.json({ ok: true });
});

/* ---------------- Website enquiries ---------------- */
const Lead = z.object({
  name: z.string().trim().min(1, "Please add your name.").max(100), business: z.string().trim().max(120).default(""),
  email: z.string().trim().toLowerCase().email("Please check your email address."), phone: z.string().trim().max(40).default(""),
  services: z.array(z.string().max(40)).max(10).default([]), message: z.string().trim().max(3000).default(""),
  website: z.string().max(200).optional(), // hidden field people never fill in; bots do
});
app.post("/api/leads", async (c) => {
  const b = Lead.parse(await c.req.json());
  if (b.website) return c.json({ ok: true }); // a bot: pretend it worked
  throttle("lead:" + (c.req.header("x-forwarded-for") ?? "local"));
  const owner = await get<{ id: string }>("SELECT id FROM workspaces ORDER BY created_at LIMIT 1");
  if (!owner) throw new HttpError(409, "Enquiries aren't open yet.");
  await run("INSERT INTO leads (id, workspace_id, name, business, email, phone, services, message, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
    newId("ld"), owner.id, b.name, b.business, b.email, b.phone, b.services.join(", "), b.message, now());
  await logActivity(owner.id, `New website enquiry from ${b.name}${b.business ? " (" + b.business + ")" : ""}`);
  if (alertsOn()) later(c, enquiryEmails(owner.id, b, siteUrl(c))); // after the reply; a failed email never loses the enquiry, it's already saved
  return c.json({ ok: true });
});
// Rates the links in the enquiry, emails the client their rating, then emails the owner the lot.
async function enquiryEmails(ownerId: string, b: z.infer<typeof Lead>, appUrl: string) {
  try {
    const to = alertsTo(await ownerEmail(ownerId));
    const links = findLinks(`${b.message}\n${b.business}`);
    const { rating, error } = await rateLinks(b.business || b.name, links, rater(), 25_000);
    if (rating) await logActivity(ownerId, `Enquiry from ${b.name}: rated ${rating.overall}/5`);
    let clientNote = "";
    try {
      const cm = clientEmail(b.name, b.business, links, rating);
      await sendClientMail(b.email, cm.subject, cm.html, cm.text, to || undefined);
      clientNote = `Sent ${b.email} their ${rating ? "rating" : "confirmation"} email.`;
    } catch (e) {
      const msg = (e as Error).message;
      clientNote = /\(403\)|verify a domain|testing emails/i.test(msg)
        ? `Couldn't email ${b.email} their rating yet: Resend only sends to your own address. Set up the Gmail script (GMAIL_SCRIPT_URL and GMAIL_SCRIPT_KEY in Cloudflare) so clients get it from your Gmail. Forward this rating to them for now.`
        : `Couldn't email ${b.email}: ${msg}`;
      console.error("Client email failed:", (e as Error).message);
    }
    const parts = [rating ? ratingHtml(rating, links, { allChecks: true, fixCount: 20 }) : error ? `<p style="color:#B91C1C">Couldn't rate their links: ${esc(error)}</p>` : `<p style="color:#555">No website or social links in the enquiry, so no rating.</p>`,
      `<p style="font-size:13px;color:#555">${esc(clientNote)}</p>`];
    const text = [rating ? ratingText(rating, links, { allChecks: true, fixCount: 20 }) : error ? `Couldn't rate their links: ${error}` : "No links in the enquiry, so no rating.", clientNote].join("\n\n");
    const m = leadEmail(b, appUrl, { html: parts.join("\n"), text, score: rating?.overall });
    await sendMail(to, m.subject, m.html, m.text, b.email);
  } catch (e) {
    console.error("Lead alert email failed:", (e as Error).message);
  }
}
// The free "Rate your online presence" tool on the website. Anyone can use it, a few times per 15 minutes.
const RateReq = z.object({
  name: z.string().trim().min(1, "Please add your business name.").max(120),
  website: z.string().trim().max(300).default(""), facebook: z.string().trim().max(300).default(""),
  instagram: z.string().trim().max(300).default(""), tiktok: z.string().trim().max(300).default(""),
}).refine((b) => b.website || b.facebook || b.instagram || b.tiktok, { message: "Add your website or at least one social media link." });
app.post("/api/rate", async (c) => {
  const b = RateReq.parse(await c.req.json());
  throttle("rate:" + (c.req.header("x-forwarded-for") ?? "local").split(",")[0].trim());
  let result: { overall: number };
  try { result = (await rater()(b)) as { overall: number }; }
  catch (e) { throw new HttpError(400, (e as Error).message || "We couldn't check that. Check the links and try again."); }
  const owner = await get<{ id: string }>("SELECT id FROM workspaces ORDER BY created_at LIMIT 1");
  if (owner) await logActivity(owner.id, `Rating tool: ${b.name}${b.website ? " (" + b.website + ")" : ""} scored ${result.overall}/5`);
  return c.json(result);
});
const rater = () => { if (!runtime.ratePresence) throw new Error("The rating tool isn't set up on this server."); return runtime.ratePresence; };
const ownerEmail = async (workspaceId: string) => (await get<{ email: string }>("SELECT email FROM users WHERE workspace_id=? ORDER BY created_at LIMIT 1", workspaceId))?.email;
app.get("/api/leads/alerts", async (c) => c.json({ on: alertsOn(), to: alertsTo(await ownerEmail(ws(c))) }));
app.get("/api/site-stats", async (c) => {
  const days = [7, 30, 90].includes(Number(c.req.query("days"))) ? Number(c.req.query("days")) : 30;
  // The website belongs to the first workspace (the agency), like its enquiries
  const owner = await get<{ id: string }>("SELECT id FROM workspaces ORDER BY created_at LIMIT 1");
  if (owner?.id !== ws(c)) throw new HttpError(403, "Website stats are only for the agency's own account.");
  return c.json(await siteStats(ws(c), days, c.req.query("tz") || "Africa/Johannesburg"));
});
app.post("/api/leads/alerts/test", async (c) => {
  throttle("alerttest:" + ws(c));
  const m = leadEmail({ name: "Test enquiry", business: "HQ Live", email: c.get("user").email, phone: "", services: ["Website design"], message: "This is a test. New enquiries from your website will arrive like this." }, siteUrl(c));
  try { await sendMail(alertsTo(await ownerEmail(ws(c))), "Test: " + m.subject, m.html, m.text); }
  catch (e) { throw new HttpError(400, (e as Error).message); }
  return c.json({ ok: true, to: alertsTo(await ownerEmail(ws(c))) });
});
app.get("/api/leads", async (c) => c.json(await all("SELECT id, name, business, email, phone, services, message, status, created_at FROM leads WHERE workspace_id=? ORDER BY created_at DESC LIMIT 500", ws(c))));
app.patch("/api/leads/:id", async (c) => {
  const { status } = z.object({ status: z.enum(["new", "contacted", "won", "lost"]) }).parse(await c.req.json());
  const r = await run("UPDATE leads SET status=? WHERE id=? AND workspace_id=?", status, c.req.param("id"), ws(c));
  if (!r.changes) throw new HttpError(404, "Enquiry not found.");
  return c.json({ ok: true });
});
/* ---------------- Find clients (see prospects.ts) ---------------- */
const publicUrl = (c: Context) => (process.env.PUBLIC_URL || new URL(c.req.url).origin).replace(/\/$/, "");
app.get("/api/prospects", async (c) => {
  const rows = await all<ProspectRow>("SELECT * FROM prospects WHERE workspace_id=? ORDER BY CASE status WHEN 'ready' THEN 0 ELSE 1 END, COALESCE(sent_at, checked_at, created_at) DESC LIMIT 400", ws(c));
  const counts = await all<{ status: string; n: number }>("SELECT status, COUNT(*) AS n FROM prospects WHERE workspace_id=? GROUP BY status", ws(c));
  return c.json({
    towns: TOWNS.map((t) => t[0]), kinds: [{ id: "all", label: "all kinds of businesses" }, ...Object.entries(KINDS).map(([id, k]) => ({ id, label: k[0] }))],
    sender: gmailOn() ? "gmail" : "none", sentToday: await sentToday(ws(c)), cap: DAILY_CAP,
    counts: Object.fromEntries(counts.map((r) => [r.status, r.n])),
    prospects: rows.map((p) => {
      const r = p.rating ? JSON.parse(p.rating) as { verdict?: string; socials?: { label: string; found: boolean; score: number }[] } : null;
      return { id: p.id, name: p.name, kind: KINDS[p.kind]?.[0] ?? p.kind, town: p.town, area: p.area, website: p.website, email: p.email, phone: p.phone,
        status: p.status, overall: p.overall, verdict: r?.verdict ?? null, socials: (r?.socials ?? []).filter((s) => s.found).map((s) => s.label),
        subject: p.subject, body: p.body, error: p.error, createdAt: p.created_at, sentAt: p.sent_at };
    }),
  });
});
app.post("/api/prospects/find", async (c) => {
  const b = z.object({ town: z.string().max(60), kind: z.string().max(30), radius: z.number().min(2).max(20).default(6) }).parse(await c.req.json());
  throttle("find:" + ws(c));
  try { return c.json(await findProspects(ws(c), b.town, b.kind, b.radius)); } catch (e) { throw new HttpError(409, (e as Error).message); }
});
/* ---------------- Lead research: one-page briefs (see briefs.ts) ---------------- */
app.get("/api/briefs", async (c) => c.json({ ai: textAiReady(), selling: DEFAULT_SELLING, briefs: await listBriefs(ws(c)) }));
app.get("/api/briefs/:id", async (c) => { const b = await getBrief(ws(c), c.req.param("id")); if (!b) throw new HttpError(404, "That brief isn't here."); return c.json(b); });
app.delete("/api/briefs/:id", async (c) => { await run("DELETE FROM briefs WHERE id=? AND workspace_id=?", c.req.param("id"), ws(c)); return c.json({ ok: true }); });
app.post("/api/briefs", async (c) => {
  const b = z.object({
    name: z.string().trim().max(120).default(""), website: z.string().trim().max(300).default(""), selling: z.string().trim().max(400).default(""),
    prospectId: z.string().max(60).optional(), leadId: z.string().max(60).optional(),
  }).parse(await c.req.json());
  if (await get("SELECT 1 FROM briefs WHERE workspace_id=? AND created_at > ? LIMIT 1 OFFSET 59", ws(c), new Date(Date.now() - 864e5).toISOString())) throw new HttpError(429, "That's 60 briefs in a day, the most the free AI can write. Try again tomorrow.");
  const s: Subject = { name: b.name, website: b.website, selling: b.selling || DEFAULT_SELLING, rules: (await notesOf(ws(c))).researcher };
  if (b.prospectId) {
    const p = await get<ProspectRow>("SELECT * FROM prospects WHERE id=? AND workspace_id=?", b.prospectId, ws(c));
    if (!p) throw new HttpError(404, "Business not found.");
    Object.assign(s, { name: p.name, website: p.website, email: p.email, phone: p.phone, kind: KINDS[p.kind]?.[0], place: p.area && !p.area.includes(p.town) ? `${p.area}, ${p.town}` : p.area || p.town, rating: p.rating ? JSON.parse(p.rating) : null });
  } else if (b.leadId) {
    const l = await get<{ name: string; business: string; email: string; phone: string; message: string }>("SELECT name, business, email, phone, message FROM leads WHERE id=? AND workspace_id=?", b.leadId, ws(c));
    if (!l) throw new HttpError(404, "Enquiry not found.");
    Object.assign(s, { name: l.business || l.name, website: b.website || findLinks(l.message).website || "", email: l.email, phone: l.phone, message: l.message });
  }
  if (!s.name) throw new HttpError(400, "Enter the company's name.");
  if (s.website && !/^https?:\/\//i.test(s.website)) s.website = "https://" + s.website;
  if (s.website && !s.rating) s.rating = await (rater()({ name: s.name, website: s.website }) as Promise<Rating>).catch(() => null);
  const saved = await saveBrief(ws(c), s, await writeBrief(s), b.prospectId ?? null);
  await logActivity(ws(c), `Research brief: ${s.name}`);
  return c.json(saved);
});
// Checks a couple now, so there's no wait for the timer.
app.post("/api/prospects/check", async (c) => c.json({ checked: await checkProspects(rater(), 2, publicUrl(c)) }));
app.patch("/api/prospects/:id", async (c) => {
  const b = z.object({
    status: z.enum(["new", "ready", "skipped", "replied", "won", "not_interested", "optout"]).optional(),
    subject: z.string().trim().max(200).optional(), body: z.string().max(5000).optional(),
  }).parse(await c.req.json());
  const p = await get<ProspectRow>("SELECT * FROM prospects WHERE id=? AND workspace_id=?", c.req.param("id"), ws(c));
  if (!p) throw new HttpError(404, "Business not found.");
  if (b.status === "ready" && (!p.email || !p.body)) throw new HttpError(409, "There's no email address or draft for this business.");
  await run("UPDATE prospects SET status=COALESCE(?, status), subject=COALESCE(?, subject), body=COALESCE(?, body) WHERE id=?", b.status ?? null, b.subject ?? null, b.body ?? null, p.id);
  return c.json({ ok: true });
});
// Checks the Gmail connection with an email to the owner's own address
app.post("/api/prospects/test-email", async (c) => {
  if (!gmailOn()) throw new HttpError(409, "Gmail isn't connected yet: add GMAIL_SCRIPT_URL and GMAIL_SCRIPT_KEY in Cloudflare.");
  throttle("testmail:" + ws(c));
  const to = c.get("user").email, text = "This is a test from HQ Live.\n\nYour Gmail is connected, so the emails under Leads, Find clients will be sent from this address when you press Send.";
  try { await sendClientMail(to, "HQ Live: your Gmail is connected", textToHtml(text), text); } catch (e) {
    const m = (e as Error).message;
    throw new HttpError(400, /wrong key/.test(m) ? "The password doesn't match. GMAIL_SCRIPT_KEY in Cloudflare must be exactly the same as KEY in the script." : /<|40[134]|302/.test(m) ? "Google didn't let HQ Live in. In the script, deploy again with Execute as: Me, and Who has access: Anyone. Then check GMAIL_SCRIPT_URL ends in /exec." : m);
  }
  return c.json({ ok: true, to });
});
app.post("/api/prospects/:id/send", async (c) => {
  const b = z.object({ subject: z.string().trim().min(3, "Add a subject.").max(200), body: z.string().trim().min(40, "The email is too short.").max(5000) }).parse(await c.req.json());
  const p = await get<ProspectRow>("SELECT * FROM prospects WHERE id=? AND workspace_id=?", c.req.param("id"), ws(c));
  if (!p) throw new HttpError(404, "Business not found.");
  if (p.status !== "ready") throw new HttpError(409, p.status === "sent" ? "This business was already emailed." : "This business isn't ready to email.");
  if (!gmailOn()) throw new HttpError(409, "Sending from your Gmail isn't set up on Cloudflare yet: add GMAIL_SCRIPT_URL and GMAIL_SCRIPT_KEY.");
  if (await sentToday(ws(c)) >= DAILY_CAP) throw new HttpError(429, `That's ${DAILY_CAP} emails today, the safe daily limit for a Gmail address. Send the rest tomorrow.`);
  const why = await blocked(ws(c), p);
  if (why) { await run("UPDATE prospects SET status='skipped', error=? WHERE id=?", why, p.id); throw new HttpError(409, why + " It was moved to Skipped."); }
  // Claim it first, so a double click never sends twice.
  const claimed = await run("UPDATE prospects SET status='sending', subject=?, body=? WHERE id=? AND status='ready'", b.subject, b.body, p.id);
  if (!claimed.changes) throw new HttpError(409, "This email is already being sent.");
  try {
    await sendClientMail(p.email, b.subject, textToHtml(b.body), b.body);
  } catch (e) {
    await run("UPDATE prospects SET status='ready', error=? WHERE id=?", (e as Error).message, p.id);
    throw new HttpError(409, (e as Error).message);
  }
  await run("UPDATE prospects SET status='sent', sent_at=?, error=NULL WHERE id=?", now(), p.id);
  await logActivity(ws(c), `Find clients: emailed ${p.name} (${p.email})`);
  return c.json({ ok: true, sentToday: await sentToday(ws(c)) });
});
// Hit by the keep-alive pings. Also runs a scheduler pass, so a post due while the app was asleep goes out right away.
app.get("/api/ping", async (c) => {
  later(c, tick());
  return c.json({ ok: true, at: now() });
});
app.get("/api/me", async (c) => {
  const u = c.get("user");
  const w = (await get<{ name: string; ai_enabled: number }>("SELECT name, ai_enabled FROM workspaces WHERE id=?", u.workspace_id))!;
  return c.json({
    user: { name: u.name, email: u.email },
    workspace: { name: w.name, aiEnabled: !!w.ai_enabled },
    ai: { claude: claudeConfigured() },
    tiktokUpload: process.env.TIKTOK_UPLOAD === "1",
    tiktokDirect: process.env.TIKTOK_DIRECT === "1",
    platforms: platformList().map(({ adapter, ...p }) => p),
  });
});
app.patch("/api/settings", async (c) => {
  const b = z.object({ aiEnabled: z.boolean().optional(), workspaceName: z.string().trim().min(1).max(80).optional() }).parse(await c.req.json());
  if (b.aiEnabled !== undefined) await run("UPDATE workspaces SET ai_enabled=? WHERE id=?", b.aiEnabled ? 1 : 0, ws(c));
  if (b.workspaceName) await run("UPDATE workspaces SET name=? WHERE id=?", b.workspaceName, ws(c));
  return c.json({ ok: true });
});

/* ---------------- Brands ---------------- */
const brandOf = async (c: Context<Env>, id: string) => {
  const b = await get<{ id: string; name: string }>("SELECT id, name FROM brands WHERE id=? AND workspace_id=?", id, ws(c));
  if (!b) throw new HttpError(404, "Brand not found.");
  return b;
};
app.get("/api/brands", async (c) => c.json(await all("SELECT id, name, color, demo FROM brands WHERE workspace_id=? ORDER BY demo, created_at", ws(c))));
app.post("/api/brands", async (c) => {
  const b = z.object({ name: z.string().trim().min(1).max(80), color: z.string().regex(/^#[0-9a-f]{6}$/i).optional() }).parse(await c.req.json());
  const n = (await get<{ n: number }>("SELECT COUNT(*) AS n FROM brands WHERE workspace_id=?", ws(c)))!.n;
  const id = newId("br");
  await run("INSERT INTO brands (id, workspace_id, name, color, created_at) VALUES (?,?,?,?,?)", id, ws(c), b.name, b.color ?? COLORS[n % COLORS.length], now());
  await logActivity(ws(c), `Added brand ${b.name}`);
  return c.json({ id });
});
app.patch("/api/brands/:id", async (c) => {
  await brandOf(c, c.req.param("id"));
  const b = z.object({ name: z.string().trim().min(1).max(80).optional(), color: z.string().regex(/^#[0-9a-f]{6}$/i).optional() }).parse(await c.req.json());
  if (b.name) await run("UPDATE brands SET name=? WHERE id=?", b.name, c.req.param("id"));
  if (b.color) await run("UPDATE brands SET color=? WHERE id=?", b.color, c.req.param("id"));
  return c.json({ ok: true });
});
app.delete("/api/brands/:id", async (c) => {
  const b = await brandOf(c, c.req.param("id"));
  await deleteBrands("id=?", b.id);
  await logActivity(ws(c), `Deleted brand ${b.name}`);
  return c.json({ ok: true });
});

/* ---------------- Social accounts ---------------- */
app.get("/api/accounts", async (c) => {
  const rows = await all<{ profile: string | null; comments: string | null; comments_seen_at: string | null; comments_done: string | null }>(
    "SELECT id, brand_id, platform, handle, status, last_error, demo, created_at, profile, comments, comments_seen_at, comments_done FROM accounts WHERE workspace_id=? ORDER BY created_at", ws(c));
  return c.json(rows.map(({ comments, comments_seen_at, comments_done, ...r }) => {
    const list: RemoteComment[] = comments ? JSON.parse(comments) : [];
    return { ...r, profile: r.profile ? JSON.parse(r.profile) : null, has_comments: comments !== null,
      new_comments: list.filter((x) => !comments_seen_at || x.at > comments_seen_at).length, unreplied: unreplied(list, comments_done).length };
  }));
});
app.post("/api/accounts", async (c) => {
  const b = z.object({ brandId: z.string(), platform: z.enum(PLATFORM_IDS as [string, ...string[]]), handle: z.string().trim().min(1).max(200), secret: z.string().min(1).max(500) }).parse(await c.req.json());
  await brandOf(c, b.brandId);
  const info = platform(b.platform)!;
  if (!info.adapter) throw new HttpError(400, `${info.name} can't be connected yet. ${info.note}`);
  if (info.connect === "oauth") throw new HttpError(400, `Connect ${info.name} with the Sign in button on the Connections page.`);
  let handle: string;
  try { ({ handle } = await info.adapter.connect(b.handle, b.secret)); }
  catch { throw new HttpError(400, `${info.name} didn't accept those details. Check the handle and use an app password, not your main password.`); }
  const id = newId("ac");
  await run("INSERT INTO accounts (id, workspace_id, brand_id, platform, handle, secret_enc, created_at) VALUES (?,?,?,?,?,?,?)", id, ws(c), b.brandId, b.platform, handle, encrypt(b.secret), now());
  await logActivity(ws(c), `Connected ${info.name} account @${handle}`);
  return c.json({ id, handle });
});
app.post("/api/accounts/:id/sync", async (c) => {
  const a = await get<AccountRow>("SELECT * FROM accounts WHERE id=? AND workspace_id=?", c.req.param("id"), ws(c));
  if (!a) throw new HttpError(404, "Account not found.");
  const adapter = platform(a.platform)?.adapter;
  try {
    let n = 0;
    if (adapter?.importPosts) n = (await importFromNetwork(a)).total;
    if (adapter?.profile && a.secret_enc) await run("UPDATE accounts SET profile=?, last_error=NULL WHERE id=?", JSON.stringify(await adapter.profile(a.handle, decrypt(a.secret_enc))), a.id);
    let warning: string | null = null;
    try { await refreshComments(a); } catch (e) { warning = e instanceof Error ? e.message : String(e); await run("UPDATE accounts SET last_error=? WHERE id=?", warning, a.id); }
    return c.json({ ok: true, found: n, warning });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await run("UPDATE accounts SET last_error=? WHERE id=?", msg, a.id);
    throw new HttpError(400, msg);
  }
});
/* Sync every connected channel at once: videos, channel details and comments. */
app.post("/api/sync-all", async (c) => {
  // On Cloudflare's free plan one request can only make about 50 outside calls, so it syncs 3 channels
  // per tap (the next 3 each time); the rest also sync by themselves every few minutes.
  const accounts = runtime.host === "worker"
    ? (await nextAccounts("sync-all", 3)).filter((a) => a.workspace_id === ws(c))
    : await all<AccountRow>("SELECT * FROM accounts WHERE workspace_id=? AND status='ok' AND demo=0 AND secret_enc IS NOT NULL", ws(c));
  let channels = 0, scheduled = 0, published = 0;
  const errors: string[] = [];
  for (const a of accounts) {
    const adapter = platform(a.platform)?.adapter;
    if (!adapter?.importPosts) continue;
    channels++;
    const problems: string[] = [];
    try {
      const r = await importFromNetwork(a);
      scheduled += r.scheduled; published += r.published;
      if (adapter.profile) await run("UPDATE accounts SET profile=? WHERE id=?", JSON.stringify(await adapter.profile(a.handle, decrypt(a.secret_enc!))), a.id);
    } catch (e) { problems.push(e instanceof Error ? e.message : String(e)); }
    try { await refreshComments(a); } catch (e) { problems.push(e instanceof Error ? e.message : String(e)); }
    if (problems.length) errors.push(`${a.handle}: ${problems.join(" ")}`);
    await run("UPDATE accounts SET last_error=? WHERE id=?", problems.length ? problems.join(" ") : null, a.id);
  }
  // Where to look: the next video that's scheduled to go out.
  const next = await get<{ scheduled_at: string }>("SELECT scheduled_at FROM posts WHERE workspace_id=? AND status='scheduled' AND scheduled_at >= ? ORDER BY scheduled_at LIMIT 1", ws(c), now());
  return c.json({ channels, scheduled, published, errors, next: next?.scheduled_at ?? null });
});

/** Comments still waiting for the channel's reply: not answered by the channel, not its own, not marked done. */
function unreplied(list: RemoteComment[], doneJson: string | null | undefined) {
  const done = new Set<string>(doneJson ? JSON.parse(doneJson) : []);
  return list.filter((x) => !x.answered && !x.mine && !done.has(x.id));
}
async function videoTitles(brandId: string) {
  const titles = new Map<string, string>();
  for (const r of await all<{ media: string }>("SELECT media FROM posts WHERE brand_id=? AND media IS NOT NULL", brandId)) {
    try { const y = JSON.parse(r.media)?.youtube; if (y?.videoId) titles.set(y.videoId, y.title ?? ""); } catch { /* ignore */ }
  }
  return titles;
}
const inboxOf = (a: AccountRow) => {
  try { if (a.platform === "yt" && a.secret_enc) return `https://studio.youtube.com/channel/${parseSecret(decrypt(a.secret_enc)).channelId}/comments/inbox`; } catch { /* ignore */ }
  return null;
};

/* The Comments page: every channel's comments that still need a reply, channel by channel. */
app.get("/api/comments", async (c) => {
  const brand = c.req.query("brand");
  const accts = await all<AccountRow>("SELECT * FROM accounts WHERE workspace_id=? AND comments IS NOT NULL" + (brand ? " AND brand_id=?" : "") + " ORDER BY created_at", ...(brand ? [ws(c), brand] : [ws(c)]));
  const out = [], hints = await suggestions(ws(c));
  for (const a of accts) {
    const titles = await videoTitles(a.brand_id);
    const list = unreplied(JSON.parse(a.comments!), a.comments_done);
    const profile = a.profile ? JSON.parse(a.profile) : {};
    out.push({
      accountId: a.id, brandId: a.brand_id, platform: a.platform, channel: profile.title || a.handle, avatar: profile.avatar ?? null,
      inbox: inboxOf(a), canReply: !!platform(a.platform)?.adapter?.reply && !a.demo,
      comments: list.map((x) => ({ ...x, postTitle: x.postId ? titles.get(x.postId) ?? null : null, suggestion: hints.get(a.id + "|" + x.id) ?? null })),
    });
  }
  return c.json(out);
});
async function accountOf(c: Context, id: string) {
  const a = await get<AccountRow>("SELECT * FROM accounts WHERE id=? AND workspace_id=?", id, ws(c));
  if (!a) throw new HttpError(404, "Account not found.");
  return a;
}
async function markDone(a: AccountRow, commentId: string) {
  const done: string[] = a.comments_done ? JSON.parse(a.comments_done) : [];
  if (!done.includes(commentId)) done.push(commentId);
  await dropSuggestion(a.id, commentId);
  await run("UPDATE accounts SET comments_done=? WHERE id=?", JSON.stringify(done.slice(-1000)), a.id);
}
/* ---------------- The Team page: AI employees (see team.ts) ---------------- */
/** Every comment waiting for a reply that can be answered from here. */
async function waitingComments(wsId: string): Promise<Waiting[]> {
  const out: Waiting[] = [];
  for (const a of await all<AccountRow>("SELECT * FROM accounts WHERE workspace_id=? AND comments IS NOT NULL AND demo=0", wsId)) {
    if (!platform(a.platform)?.adapter?.reply) continue;
    const list = unreplied(JSON.parse(a.comments!), a.comments_done);
    if (!list.length) continue;
    const titles = await videoTitles(a.brand_id);
    for (const x of list) out.push({ account: a, comment: x, title: x.postId ? titles.get(x.postId) ?? null : null });
  }
  return out;
}
/** Every 15 minutes on Cloudflare: replies for new comments, where the owner let the helper work by itself. */
export async function commentHelperRun(max = 3) {
  if (!textAiReady()) return;
  for (const w of await all<{ workspace_id: string }>("SELECT n.workspace_id FROM team_notes n JOIN workspaces w ON w.id=n.workspace_id WHERE n.role='comments_auto' AND n.notes='1' AND w.ai_enabled=1")) await writeReplies(w.workspace_id, await waitingComments(w.workspace_id), max);
}
app.get("/api/team", async (c) => {
  const [n, notes, drafts, waiting, hints] = await Promise.all([teamCounts(ws(c)), notesOf(ws(c)), teamDrafts(ws(c)), waitingComments(ws(c)), suggestions(ws(c))]);
  const replies = waiting.map((w) => hints.get(w.account.id + "|" + w.comment.id));
  return c.json({ ai: textAiReady(), twilio: twilioConfigured(), gmail: gmailOn(), n: { ...n, comments: waiting.length, replies: replies.filter(Boolean).length, left: replies.filter((x) => x === "").length }, notes, platforms: WRITER_PLATFORMS,
    drafts: drafts.map((d) => ({ id: d.id, brandId: d.brand_id, text: d.text, platform: JSON.parse(d.platforms)[0], at: d.scheduled_at })) });
});
app.put("/api/team/notes", async (c) => {
  const b = z.object({ role: z.enum(["researcher", "content", "comments", "comments_auto", "brand"]), key: z.string().max(60).default(""), notes: z.string().trim().max(1500) }).parse(await c.req.json());
  if (b.role === "brand") await brandOf(c, b.key);
  await saveNote(ws(c), b.role, b.role === "brand" ? b.key : "", b.notes);
  return c.json({ ok: true });
});
const needAi = async (c: Context<Env>) => { await aiOn(c); if (!textAiReady()) throw new HttpError(503, "The AI isn't connected right now."); };
app.post("/api/team/content", async (c) => {
  await needAi(c);
  const b = z.object({ brandId: z.string(), topic: z.string().trim().max(500).default(""), count: z.number().int().min(1).max(5), platform: z.enum(WRITER_PLATFORMS as [string, ...string[]]) }).parse(await c.req.json());
  const brand = await brandOf(c, b.brandId), notes = await notesOf(ws(c)), about = notes["brand:" + b.brandId] ?? "";
  if (about.length < 20) throw new HttpError(400, `Tell the writer what ${brand.name} is about first, in a sentence or two.`);
  const ids = await writePosts(ws(c), { ...b, brand: brand.name, about, rules: notes.content });
  if (!ids.length) throw new HttpError(502, "The writer didn't come back with anything good enough to keep. Try again, or give it a clearer topic.");
  return c.json({ written: ids.length, asked: b.count });
});
app.post("/api/team/replies", async (c) => {
  await needAi(c);
  const b = z.object({ accountId: z.string().optional(), commentId: z.string().optional() }).parse(await c.req.json()), waiting = await waitingComments(ws(c));
  if (b.commentId) {
    const w = waiting.find((x) => x.account.id === b.accountId && x.comment.id === b.commentId);
    if (!w) throw new HttpError(404, "That comment isn't waiting any more.");
    const notes = await notesOf(ws(c)), text = await writeReply(ws(c), w, notes["brand:" + w.account.brand_id] ?? "", notes.comments);
    return c.json({ written: text ? 1 : 0, left: text ? 0 : 1, more: false });
  }
  return c.json(await writeReplies(ws(c), waiting, 8));
});
app.post("/api/accounts/:id/comments/:cid/reply", async (c) => {
  const a = await accountOf(c, c.req.param("id"));
  const { text } = z.object({ text: z.string().trim().min(1, "Write a reply first.").max(10000) }).parse(await c.req.json());
  const adapter = platform(a.platform)?.adapter;
  if (!adapter?.reply || !a.secret_enc || a.demo) throw new HttpError(400, "Replying isn't available for this account.");
  await adapter.reply(a.handle, decrypt(a.secret_enc), c.req.param("cid"), text);
  await markDone(a, c.req.param("cid"));
  await logActivity(ws(c), `Replied to a comment on ${a.handle}`);
  return c.json({ ok: true });
});
app.post("/api/accounts/:id/comments/:cid/done", async (c) => {
  await markDone(await accountOf(c, c.req.param("id")), c.req.param("cid"));
  return c.json({ ok: true });
});

/* Comments people left on a channel's videos (kept fresh every 5 minutes by the scheduler). */
app.get("/api/accounts/:id/comments", async (c) => {
  const a = await get<AccountRow>("SELECT * FROM accounts WHERE id=? AND workspace_id=?", c.req.param("id"), ws(c));
  if (!a) throw new HttpError(404, "Account not found.");
  const list: RemoteComment[] = a.comments ? JSON.parse(a.comments) : [];
  const titles = await videoTitles(a.brand_id);
  return c.json({
    channel: a.handle, seenAt: a.comments_seen_at, loaded: a.comments !== null,
    inbox: inboxOf(a),
    comments: list.map((x) => ({ ...x, postTitle: x.postId ? titles.get(x.postId) ?? null : null, isNew: !a.comments_seen_at || x.at > a.comments_seen_at })),
  });
});
app.post("/api/accounts/:id/comments/seen", async (c) => {
  const r = await run("UPDATE accounts SET comments_seen_at=? WHERE id=? AND workspace_id=?", now(), c.req.param("id"), ws(c));
  if (!r.changes) throw new HttpError(404, "Account not found.");
  return c.json({ ok: true });
});
app.delete("/api/accounts/:id", async (c) => {
  const a = await get<{ id: string; brand_id: string; platform: string }>("SELECT id, brand_id, platform FROM accounts WHERE id=? AND workspace_id=?", c.req.param("id"), ws(c));
  if (!a) throw new HttpError(404, "Account not found.");
  // Videos brought in from this channel leave the calendar with it.
  const imported = "SELECT id FROM posts WHERE brand_id=? AND source=?";
  await tx([
    [`DELETE FROM post_targets WHERE post_id IN (${imported})`, a.brand_id, a.platform],
    [`DELETE FROM reviews WHERE post_id IN (${imported})`, a.brand_id, a.platform],
    ["DELETE FROM posts WHERE brand_id=? AND source=?", a.brand_id, a.platform],["DELETE FROM follower_snapshots WHERE account_id=?", a.id], ["UPDATE post_targets SET account_id=NULL WHERE account_id=?", a.id], ["DELETE FROM accounts WHERE id=?", a.id]]);
  return c.json({ ok: true });
});

/* ---------------- YouTube sign-in ---------------- */
const siteUrl = (c: Context) => BASE_URL || new URL(c.req.url).origin;
const ytRedirect = (c: Context) => siteUrl(c) + "/api/oauth/youtube/callback";
app.get("/api/oauth/youtube/start", async (c) => {
  if (!youtubeConfigured()) return c.redirect("/app?error=" + encodeURIComponent("YouTube isn't switched on yet: add the Google keys first.") + "#connections");
  // brand=new: LiveHQ creates the client (brand) from the channel you pick.
  const target = c.req.query("brand") === "new" ? "new" : (await brandOf(c, c.req.query("brand") ?? "")).id;
  const state = newToken();
  setCookie(c, "lhq_yt", state + "." + target, { httpOnly: true, sameSite: "Lax", secure: PROD, path: "/api/oauth/", maxAge: 600 });
  return c.redirect(authUrl(state, ytRedirect(c)));
});
app.get("/api/oauth/youtube/callback", async (c) => {
  const back = (q: string) => c.redirect("/app?" + q + "#connections");
  const [state, brandId] = (getCookie(c, "lhq_yt") ?? "").split(".");
  deleteCookie(c, "lhq_yt", { path: "/api/oauth/" });
  if (c.req.query("error")) return back("error=" + encodeURIComponent("YouTube wasn't connected: you cancelled on Google's page."));
  if (!state || state !== c.req.query("state") || !brandId) return back("error=" + encodeURIComponent("That sign-in link expired. Try connecting YouTube again."));
  try {
    const ch = await finishAuth(c.req.query("code") ?? "", ytRedirect(c));
    const secret = encrypt(JSON.stringify({ refreshToken: ch.refreshToken, channelId: ch.channelId }));
    // Is this channel already connected anywhere in the workspace?
    const existing = await all<{ id: string; brand_id: string; secret_enc: string | null }>("SELECT id, brand_id, secret_enc FROM accounts WHERE workspace_id=? AND platform='yt' AND demo=0", ws(c));
    const channelOf = (a: { secret_enc: string | null }) => { try { return a.secret_enc ? parseSecret(decrypt(a.secret_enc)).channelId : null; } catch { return null; } };
    let b: { id: string; name: string };
    if (brandId === "new") {
      const there = existing.find((a) => channelOf(a) === ch.channelId);
      if (there) b = await brandOf(c, there.brand_id);
      else {
        const n = (await get<{ n: number }>("SELECT COUNT(*) AS n FROM brands WHERE workspace_id=?", ws(c)))!.n;
        b = { id: newId("br"), name: ch.title };
        await run("INSERT INTO brands (id, workspace_id, name, color, created_at) VALUES (?,?,?,?,?)", b.id, ws(c), b.name, COLORS[n % COLORS.length], now());
        await logActivity(ws(c), `Added brand ${b.name}`);
      }
    } else b = await brandOf(c, brandId);
    const same = existing.find((a) => a.brand_id === b.id && channelOf(a) === ch.channelId);
    const profile = JSON.stringify(ch.profile);
    if (same) await run("UPDATE accounts SET handle=?, secret_enc=?, profile=?, status='ok', last_error=NULL WHERE id=?", ch.title, secret, profile, same.id);
    else await run("INSERT INTO accounts (id, workspace_id, brand_id, platform, handle, secret_enc, profile, created_at) VALUES (?,?,?,?,?,?,?,?)", newId("ac"), ws(c), b.id, "yt", ch.title, secret, profile, now());
    await logActivity(ws(c), `Connected YouTube channel ${ch.title} to ${b.name}`);
    const acct = await get<AccountRow>("SELECT * FROM accounts WHERE brand_id=? AND platform='yt' AND handle=? ORDER BY created_at DESC LIMIT 1", b.id, ch.title);
    if (acct) await refreshChannels([acct]);
    return back("connected=" + encodeURIComponent("YouTube: " + ch.title) + "&brand=" + encodeURIComponent(b.id) + (brandId === "new" ? "" : "&only=1"));
  } catch (e) {
    return back("error=" + encodeURIComponent(e instanceof Error ? e.message : "YouTube connection failed."));
  }
});

/* ---------------- Sign in to the other networks ---------------- */
const oaRedirect = (c: Context, provider: string) => siteUrl(c) + "/api/oauth/cb/" + provider;

/** The setup guide for a network: what to create on its developer site, and the address to paste there. */
app.get("/api/setup/:pid", async (c) => {
  const info = platform(c.req.param("pid"));
  if (!info?.setup || !GUIDES[info.setup]) throw new HttpError(404, "No guide for that network.");
  const g = GUIDES[info.setup], pr = providerFor(info.id);
  const redirect = info.id === "yt" ? ytRedirect(c) : pr ? oaRedirect(c, pr.id) : null;
  const fill = (t: string) => t.replaceAll("{REDIRECT}", redirect ?? "").replaceAll("{SITE}", siteUrl(c));
  const ready = info.id === "yt" ? youtubeConfigured() : pr ? providerReady(pr) : false;
  return c.json({ platform: info.id, name: info.name, ready, redirect, ...g, steps: g.steps.map(fill), after: g.after ? fill(g.after) : null });
});

app.get("/api/oauth/start/:pid", async (c) => {
  const pid = c.req.param("pid"), brand = await brandOf(c, c.req.query("brand") ?? "");
  if (pid === "yt") return c.redirect("/api/oauth/youtube/start?brand=" + encodeURIComponent(brand.id));
  const info = platform(pid), pr = providerFor(pid);
  if (!info || !pr) return c.redirect("/app?error=" + encodeURIComponent("That network can't be connected yet.") + "#connections");
  if (!providerReady(pr)) return c.redirect("/app?error=" + encodeURIComponent(`${info.name} isn't switched on yet. Follow its setup guide first.`) + "#connections");
  const state = newToken();
  setCookie(c, "lhq_oa", [state, pid, brand.id].join("."), { httpOnly: true, sameSite: "Lax", secure: PROD, path: "/api/oauth/", maxAge: 900 });
  return c.redirect(pr.authUrl(state, oaRedirect(c, pr.id)));
});

/** Saves one account a sign-in found, on this client. Connecting it again just refreshes it. */
async function connectFound(c: Context<Env>, brandId: string, f: Found) {
  let there = await get<AccountRow>("SELECT * FROM accounts WHERE workspace_id=? AND platform=? AND external_id=?", ws(c), f.platform, f.externalId);
  // TikTok gives the same person a new id for every TikTok app, also when going from Sandbox to Production: then the username tells it's them
  if (!there && f.platform === "tt" && f.profile.handle)
    there = (await all<AccountRow>("SELECT * FROM accounts WHERE workspace_id=? AND platform='tt' AND demo=0 AND profile IS NOT NULL", ws(c))).find((a) => JSON.parse(a.profile!).handle === f.profile.handle);
  const secret = encrypt(JSON.stringify(f.secret)), profile = JSON.stringify(f.profile);
  let id = there?.id;
  if (id) await run("UPDATE accounts SET brand_id=?, handle=?, secret_enc=?, profile=?, external_id=?, status='ok', last_error=NULL WHERE id=?", brandId, f.title, secret, profile, f.externalId, id);
  else {
    id = newId("ac");
    await run("INSERT INTO accounts (id, workspace_id, brand_id, platform, handle, secret_enc, profile, external_id, created_at) VALUES (?,?,?,?,?,?,?,?,?)", id, ws(c), brandId, f.platform, f.title, secret, profile, f.externalId, now());
  }
  const b = await brandOf(c, brandId);
  await logActivity(ws(c), `Connected ${platform(f.platform)?.name} ${f.title} to ${b.name}`);
  const acct = await get<AccountRow>("SELECT * FROM accounts WHERE id=?", id);
  if (acct) await refreshChannels([acct]).catch(() => {});
}

app.get("/api/oauth/cb/:provider", async (c) => {
  const back = (q: string) => c.redirect("/app?" + q + "#connections");
  const pr = providerById(c.req.param("provider"));
  const [state, pid, brandId] = (getCookie(c, "lhq_oa") ?? "").split(".");
  deleteCookie(c, "lhq_oa", { path: "/api/oauth/" });
  const name = platform(pid ?? "")?.name ?? pr?.name ?? "The network";
  if (c.req.query("error")) return back("error=" + encodeURIComponent(`${name} wasn't connected: ${c.req.query("error_description") || "you cancelled on its page."}`));
  if (!pr || !state || state !== c.req.query("state") || !pid || !brandId || !pr.platforms.includes(pid)) return back("error=" + encodeURIComponent("That sign-in link expired. Try connecting again."));
  try {
    await brandOf(c, brandId);
    const found = (await pr.finish(c.req.query("code") ?? "", oaRedirect(c, pr.id), pid)).filter((f) => f.platform === pid);
    if (!found.length) throw new Error(`${name}: no account was found to connect.`);
    if (found.length === 1) {
      await connectFound(c, brandId, found[0]);
      return back("connected=" + encodeURIComponent(`${name}: ${found[0].title}`) + "&brand=" + encodeURIComponent(brandId) + "&only=1");
    }
    // Several (e.g. Facebook Pages): let you pick which belong to this client.
    const token = newToken();
    await run("DELETE FROM oauth_pending WHERE expires_at < ?", now());
    await run("INSERT INTO oauth_pending (token_hash, workspace_id, brand_id, platform, data_enc, expires_at) VALUES (?,?,?,?,?,?)",
      sha256(token), ws(c), brandId, pid, encrypt(JSON.stringify(found)), new Date(Date.now() + 15 * 60_000).toISOString());
    return back("pick=" + encodeURIComponent(token) + "&brand=" + encodeURIComponent(brandId) + "&only=1");
  } catch (e) {
    return back("error=" + encodeURIComponent(e instanceof Error ? e.message : `${name} connection failed.`));
  }
});

const pendingOf = async (c: Context<Env>, token: string) => {
  const p = await get<{ brand_id: string; platform: string; data_enc: string }>("SELECT brand_id, platform, data_enc FROM oauth_pending WHERE token_hash=? AND workspace_id=? AND expires_at > ?", sha256(token), ws(c), now());
  if (!p) throw new HttpError(404, "That sign-in expired. Connect again.");
  return { ...p, found: JSON.parse(decrypt(p.data_enc)) as Found[] };
};
app.get("/api/oauth/pending/:token", async (c) => {
  const p = await pendingOf(c, c.req.param("token"));
  const taken = new Map((await all<{ external_id: string; name: string }>("SELECT a.external_id, b.name FROM accounts a JOIN brands b ON b.id=a.brand_id WHERE a.workspace_id=? AND a.platform=?", ws(c), p.platform)).map((r) => [r.external_id, r.name]));
  return c.json({ brandId: p.brand_id, brand: (await brandOf(c, p.brand_id)).name, platform: p.platform,
    options: p.found.map((f) => ({ id: f.externalId, title: f.title, avatar: f.profile.avatar ?? null, handle: f.profile.handle ?? null, connectedTo: taken.get(f.externalId) ?? null })) });
});
app.post("/api/oauth/pending/:token", async (c) => {
  const { ids } = z.object({ ids: z.array(z.string()).min(1, "Pick at least one.").max(50) }).parse(await c.req.json());
  const p = await pendingOf(c, c.req.param("token"));
  const chosen = p.found.filter((f) => ids.includes(f.externalId));
  for (const f of chosen) await connectFound(c, p.brand_id, f);
  await run("DELETE FROM oauth_pending WHERE token_hash=?", sha256(c.req.param("token")));
  return c.json({ connected: chosen.map((f) => f.title) });
});

/* What TikTok allows for this brand's TikTok account right now (shown on the post before a Direct Post). */
app.get("/api/brands/:id/tiktok", async (c) => {
  await brandOf(c, c.req.param("id"));
  const a = await get<AccountRow>("SELECT * FROM accounts WHERE brand_id=? AND platform='tt' AND status='ok' AND demo=0 ORDER BY created_at LIMIT 1", c.req.param("id"));
  if (!a?.secret_enc) throw new HttpError(400, "Connect a TikTok account for this brand first (Connections page).");
  try { return c.json(await tiktokCreatorInfo(decrypt(a.secret_enc))); }
  catch (e) { throw new HttpError(400, e instanceof Error ? e.message : "TikTok didn't answer. Try again."); }
});

/* ---------------- Posts ---------------- */
const STATUSES = ["draft", "approval", "changes", "scheduled"] as const;
interface Media { image?: { id: string; url: string; mime: string }; clip?: { id: string; url: string; mime: string; size: number }; youtube?: { videoId?: string; title?: string; uploadUrl?: string; size?: number; thumbnail?: string }; remote?: { id: string; title?: string; thumbnail?: string | null; url?: string }; tiktok?: TtSettings }
const mediaOf = (p: PostRow): Media => { try { return p.media ? JSON.parse(p.media) : {}; } catch { return {}; } };
async function postJson(p: PostRow, known?: TargetRow[]) {
  const targets = known ?? await all<TargetRow>("SELECT platform, status, url, error, likes, reposts, replies, quotes FROM post_targets WHERE post_id=?", p.id);
  const media = mediaOf({ ...p, media: localMedia(p.media) });
  const yt = media.youtube ? { videoId: media.youtube.videoId ?? null, title: media.youtube.title ?? "", uploading: !!media.youtube.uploadUrl && !media.youtube.videoId, ...(media.youtube.thumbnail ? { thumbnail: media.youtube.thumbnail } : {}) } : null;
  return { id: p.id, brandId: p.brand_id, text: p.text, platforms: JSON.parse(p.platforms), scheduledAt: p.scheduled_at, status: p.status, note: p.note, demo: !!p.demo, publishedAt: p.published_at, targets, youtube: yt, image: media.image ? { url: media.image.url } : null, clip: media.clip ? { url: media.clip.url, size: media.clip.size } : null, remote: media.remote ?? null, source: p.source ?? null, tiktok: media.tiktok ?? null };
}
const postOf = async (c: Context<Env>, id: string) => {
  const p = await get<PostRow>("SELECT * FROM posts WHERE id=? AND workspace_id=?", id, ws(c));
  if (!p) throw new HttpError(404, "Post not found.");
  return p;
};
/** Posts brought in from YouTube Studio are changed there, not here. */
const editableOf = async (c: Context<Env>, id: string) => {
  const p = await postOf(c, id);
  if (p.source) throw new HttpError(409, `This post comes from ${platform(p.source)?.name ?? "the network"}. Change it there; LiveHQ picks up the changes.`);
  return p;
};
const PostBody = z.object({
  brandId: z.string(), text: z.string().trim().min(1, "Write something first").max(63206),
  platforms: z.array(z.enum(PLATFORM_IDS as [string, ...string[]])).min(1, "Pick at least one platform"),
  scheduledAt: z.string().datetime({ offset: true }), status: z.enum(STATUSES).default("scheduled"),
  youtubeTitle: z.string().trim().max(100).optional(),
  tiktok: z.object({
    mode: z.enum(["inbox", "direct"]), privacy: z.enum(["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "SELF_ONLY"]).optional(),
    comment: z.boolean().default(false), duet: z.boolean().default(false), stitch: z.boolean().default(false),
    disclose: z.boolean().default(false), yourBrand: z.boolean().default(false), branded: z.boolean().default(false),
  }).optional(),
});
/** TikTok's rules for a Direct Post, checked before it can be scheduled. */
function checkTiktok(platforms: string[], status: string, t?: TtSettings) {
  if (!t || t.mode !== "direct" || !platforms.includes("tt") || status !== "scheduled") return;
  if (!t.privacy) throw new HttpError(400, "Choose who can see this TikTok post.");
  if (t.disclose && !t.yourBrand && !t.branded) throw new HttpError(400, "You turned on content disclosure: choose Your brand, Branded content, or both.");
  if (t.branded && t.privacy === "SELF_ONLY") throw new HttpError(400, "Branded content can't be private on TikTok. Choose who can see it.");
}
const shorten = (s: string) => (s.length > 40 ? s.slice(0, 39) + "…" : s);

app.get("/api/posts", async (c) => {
  const from = c.req.query("from") ?? new Date(0).toISOString(), to = c.req.query("to") ?? "9999";
  const brand = c.req.query("brand");
  const rows = await all<PostRow>(`SELECT * FROM posts WHERE workspace_id=? AND scheduled_at >= ? AND scheduled_at < ? ${brand ? "AND brand_id=?" : ""} ORDER BY scheduled_at`, ...(brand ? [ws(c), from, to, brand] : [ws(c), from, to]));
  // Every post's results in one query (Cloudflare's free plan allows about 50 database calls per request)
  const all_t = rows.length ? await all<TargetRow & { post_id: string }>(`SELECT post_id, platform, status, url, error, likes, reposts, replies, quotes FROM post_targets WHERE post_id IN (${rows.map(() => "?").join(",")})`, ...rows.map((r) => r.id)) : [];
  const byPost = new Map<string, TargetRow[]>();
  for (const { post_id, ...t } of all_t) { if (!byPost.has(post_id)) byPost.set(post_id, []); byPost.get(post_id)!.push(t as TargetRow); }
  return c.json(await Promise.all(rows.map((r) => postJson(r, byPost.get(r.id) ?? []))));
});
app.post("/api/posts", async (c) => {
  const b = PostBody.parse(await c.req.json());
  await brandOf(c, b.brandId);
  checkTiktok(b.platforms, b.status, b.tiktok);
  const id = newId("po"), t = now();
  const m: Media = {};
  if (b.youtubeTitle !== undefined) m.youtube = { title: b.youtubeTitle };
  if (b.tiktok) m.tiktok = b.tiktok;
  await run("INSERT INTO posts (id, workspace_id, brand_id, text, platforms, scheduled_at, status, media, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
    id, ws(c), b.brandId, b.text, JSON.stringify(b.platforms), new Date(b.scheduledAt).toISOString(), b.status,
    Object.keys(m).length ? JSON.stringify(m) : null, t, t);
  return c.json(await postJson(await postOf(c, id)));
});
app.patch("/api/posts/:id", async (c) => {
  const p = await editableOf(c, c.req.param("id"));
  if (["published", "publishing", "partial"].includes(p.status)) throw new HttpError(409, "This post has already gone out. Duplicate it to post again.");
  const b = PostBody.partial().parse(await c.req.json());
  if (b.brandId) await brandOf(c, b.brandId);
  checkTiktok(b.platforms ?? JSON.parse(p.platforms), b.status ?? p.status, b.tiktok ?? mediaOf(p).tiktok);
  if (b.youtubeTitle !== undefined || b.tiktok) {
    const m = mediaOf(p);
    if (b.youtubeTitle !== undefined) m.youtube = { ...m.youtube, title: b.youtubeTitle };
    if (b.tiktok) m.tiktok = b.tiktok;
    await run("UPDATE posts SET media=? WHERE id=?", JSON.stringify(m), p.id);
  }
  await run("UPDATE posts SET brand_id=?, text=?, platforms=?, scheduled_at=?, status=?, note=CASE WHEN ?='changes' THEN note ELSE '' END, updated_at=? WHERE id=?",
    b.brandId ?? p.brand_id, b.text ?? p.text, b.platforms ? JSON.stringify(b.platforms) : p.platforms,
    b.scheduledAt ? new Date(b.scheduledAt).toISOString() : p.scheduled_at, b.status ?? (p.status === "failed" ? "scheduled" : p.status), b.status ?? p.status, now(), p.id);
  return c.json(await postJson(await postOf(c, p.id)));
});
app.delete("/api/posts/:id", async (c) => {
  const p = await editableOf(c, c.req.param("id"));
  await tx([["DELETE FROM post_targets WHERE post_id=?", p.id], ["DELETE FROM reviews WHERE post_id=?", p.id], ["DELETE FROM posts WHERE id=?", p.id]]);
  return c.json({ ok: true });
});
app.post("/api/posts/:id/publish-now", async (c) => {
  const p = await editableOf(c, c.req.param("id"));
  if (p.demo) throw new HttpError(400, "Sample posts can't be published. Create your own post.");
  if (!["scheduled", "draft", "failed", "partial", "approval", "changes"].includes(p.status)) throw new HttpError(409, "This post is already published.");
  await run("UPDATE posts SET status='scheduled' WHERE id=?", p.id);
  await publishPost({ ...p, status: "scheduled" });
  return c.json(await postJson(await postOf(c, p.id)));
});

/** The post again, after asking TikTok whether its video has finished processing. The post's screen asks every few seconds. */
app.get("/api/posts/:id/tiktok-status", async (c) => {
  const p = await postOf(c, c.req.param("id"));
  try { await checkTiktokPost(p); } catch (e) { throw new HttpError(502, e instanceof Error ? e.message : "TikTok didn't answer. Try again."); }
  return c.json(await postJson(await postOf(c, p.id)));
});

/* ---------------- YouTube video upload ---------------- */
// The browser sends the video in pieces; each piece is passed straight on to YouTube.
// The video is uploaded as private and only made public when the post publishes.
async function ytAccountFor(p: PostRow) {
  const a = await get<AccountRow>("SELECT * FROM accounts WHERE brand_id=? AND platform='yt' AND status='ok' AND demo=0 ORDER BY created_at LIMIT 1", p.brand_id);
  if (!a?.secret_enc) throw new HttpError(400, "Connect a YouTube channel for this brand first (Connections page).");
  return a;
}
app.post("/api/posts/:id/youtube/upload", async (c) => {
  const p = await editableOf(c, c.req.param("id"));
  if (["published", "publishing", "partial"].includes(p.status)) throw new HttpError(409, "This post has already gone out.");
  const b = z.object({ size: z.number().int().positive().max(256 * 1024 ** 3), type: z.string().max(100).default("video/*"), title: z.string().max(100).optional() }).parse(await c.req.json());
  const a = await ytAccountFor(p);
  const m = mediaOf(p);
  const title = videoTitle(b.title ?? m.youtube?.title, p.text);
  let uploadUrl: string;
  try { uploadUrl = await startUpload(parseSecret(decrypt(a.secret_enc!)), { title, description: p.text, size: b.size, type: b.type }); }
  catch (e) { throw new HttpError(400, e instanceof Error ? e.message : "YouTube didn't accept the upload."); }
  m.youtube = { title, uploadUrl, size: b.size };
  await run("UPDATE posts SET media=?, updated_at=? WHERE id=?", JSON.stringify(m), now(), p.id);
  return c.json({ ok: true });
});
app.put("/api/posts/:id/youtube/chunk", async (c) => {
  const p = await postOf(c, c.req.param("id"));
  const m = mediaOf(p);
  if (!m.youtube?.uploadUrl || !m.youtube.size) throw new HttpError(409, "Start the upload again.");
  const offset = Number(c.req.header("x-offset"));
  if (!Number.isInteger(offset) || offset < 0) throw new HttpError(400, "Bad upload position.");
  const bytes = await c.req.arrayBuffer();
  let r: { received: number; videoId?: string };
  try { r = await sendChunk(m.youtube.uploadUrl, bytes, offset, m.youtube.size); }
  catch (e) { throw new HttpError(400, e instanceof Error ? e.message : "YouTube upload failed."); }
  if (r.videoId) {
    m.youtube = { title: m.youtube.title, videoId: r.videoId };
    await run("UPDATE posts SET media=?, updated_at=? WHERE id=?", JSON.stringify(m), now(), p.id);
    await logActivity(ws(c), `Uploaded a video to YouTube for "${shorten(p.text)}" (private until it publishes)`);
  }
  return c.json(r);
});

/* ---------------- Photos on posts ---------------- */
const IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const MAX_IMAGE = 8 * 1024 * 1024;
app.put("/api/posts/:id/image", async (c) => {
  const p = await editableOf(c, c.req.param("id"));
  if (["published", "publishing", "partial"].includes(p.status)) throw new HttpError(409, "This post has already gone out.");
  const mime = (c.req.header("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!IMAGE_TYPES[mime]) throw new HttpError(400, "Use a JPG, PNG or WebP photo.");
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  if (!bytes.length) throw new HttpError(400, "That photo is empty.");
  if (bytes.length > MAX_IMAGE) throw new HttpError(400, "That photo is too big. Use one under 8 MB.");
  const m = mediaOf(p), id = newId("im");
  await tx([
    ...(m.image ? [["DELETE FROM media_files WHERE id=? AND workspace_id=?", m.image.id, ws(c)] as Stmt] : []),
    ["INSERT INTO media_files (id, workspace_id, mime, data, created_at) VALUES (?,?,?,?,?)", id, ws(c), mime, bytes, now()],
  ]);
  m.image = { id, mime, url: `${siteUrl(c)}/m/${id}.${IMAGE_TYPES[mime]}` };
  await run("UPDATE posts SET media=?, updated_at=? WHERE id=?", JSON.stringify(m), now(), p.id);
  return c.json({ ok: true, url: m.image.url });
});
app.delete("/api/posts/:id/image", async (c) => {
  const p = await editableOf(c, c.req.param("id"));
  const m = mediaOf(p);
  if (m.image) {
    await run("DELETE FROM media_files WHERE id=? AND workspace_id=?", m.image.id, ws(c));
    delete m.image;
    await run("UPDATE posts SET media=?, updated_at=? WHERE id=?", JSON.stringify(m), now(), p.id);
  }
  return c.json({ ok: true });
});
// Public: Facebook and Instagram download the photo from here when the post goes out. The id is random and unguessable.
// A short video for TikTok (and later Reels). Kept small: it's stored in the database.
const CLIP_TYPES: Record<string, string> = { "video/mp4": "mp4", "video/quicktime": "mov" };
const MAX_CLIP = 8 * 1024 * 1024;
app.put("/api/posts/:id/clip", async (c) => {
  const p = await editableOf(c, c.req.param("id"));
  if (["published", "publishing", "partial"].includes(p.status)) throw new HttpError(409, "This post has already gone out.");
  const mime = (c.req.header("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!CLIP_TYPES[mime]) throw new HttpError(400, "Use an MP4 or MOV video.");
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  if (!bytes.length) throw new HttpError(400, "That video is empty.");
  if (bytes.length > MAX_CLIP) throw new HttpError(400, "That video is too big. Use one under 8 MB (a short, compressed clip).");
  const m = mediaOf(p), id = newId("vd");
  await tx([
    ...(m.clip ? [["DELETE FROM media_files WHERE id=? AND workspace_id=?", m.clip.id, ws(c)] as Stmt] : []),
    ["INSERT INTO media_files (id, workspace_id, mime, data, created_at) VALUES (?,?,?,?,?)", id, ws(c), mime, bytes, now()],
  ]);
  m.clip = { id, mime, size: bytes.length, url: `${siteUrl(c)}/m/${id}.${CLIP_TYPES[mime]}` };
  await run("UPDATE posts SET media=?, updated_at=? WHERE id=?", JSON.stringify(m), now(), p.id);
  return c.json({ ok: true, url: m.clip.url });
});
app.delete("/api/posts/:id/clip", async (c) => {
  const p = await editableOf(c, c.req.param("id"));
  const m = mediaOf(p);
  if (m.clip) {
    await run("DELETE FROM media_files WHERE id=? AND workspace_id=?", m.clip.id, ws(c));
    delete m.clip;
    await run("UPDATE posts SET media=?, updated_at=? WHERE id=?", JSON.stringify(m), now(), p.id);
  }
  return c.json({ ok: true });
});
app.get("/m/:file", async (c) => {
  const id = c.req.param("file").replace(/\.[a-z0-9]+$/, "");
  const f = await get<{ mime: string; data: ArrayBuffer | Uint8Array }>("SELECT mime, data FROM media_files WHERE id=?", id);
  if (!f) return c.text("Not found", 404);
  const data = f.data instanceof Uint8Array ? f.data : new Uint8Array(f.data);
  const headers: Record<string, string> = { "Content-Type": f.mime, "Cache-Control": "public, max-age=31536000, immutable", "Accept-Ranges": "bytes" };
  // Videos on iPhones play only when the file can be fetched in pieces (Range requests)
  const range = /^bytes=(\d*)-(\d*)$/.exec(c.req.header("range") ?? "");
  if (range && (range[1] || range[2])) {
    const size = data.length;
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start >= size || start > end) return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
    return new Response(data.subarray(start, end + 1) as BodyInit, { status: 206, headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) } });
  }
  return new Response(data as BodyInit, { headers });
});

/* ---------------- Approvals ---------------- */
const reviewUrl = (c: Context, token: string) => (BASE_URL || new URL(c.req.url).origin) + "/review/" + token;
app.post("/api/posts/:id/request-approval", async (c) => {
  const p = await editableOf(c, c.req.param("id"));
  if (["published", "publishing", "partial"].includes(p.status)) throw new HttpError(409, "This post has already gone out.");
  const token = newToken();
  await tx([
    ["DELETE FROM reviews WHERE post_id=?", p.id],
    ["INSERT INTO reviews (token_hash, post_id, created_at, expires_at) VALUES (?,?,?,?)", sha256(token), p.id, now(), new Date(Date.now() + 30 * 864e5).toISOString()],
    ["UPDATE posts SET status='approval', note='', updated_at=? WHERE id=?", now(), p.id],
  ]);
  await logActivity(ws(c), `Sent "${shorten(p.text)}" for client approval`);
  return c.json({ url: reviewUrl(c, token) });
});
app.post("/api/posts/:id/approve", async (c) => {
  const p = await editableOf(c, c.req.param("id"));
  await run("UPDATE posts SET status='scheduled', note='', updated_at=? WHERE id=?", now(), p.id);
  await run("DELETE FROM reviews WHERE post_id=?", p.id);
  await logActivity(ws(c), `${c.get("user").name} approved "${shorten(p.text)}"`);
  return c.json(await postJson(await postOf(c, p.id)));
});
async function reviewPost(token: string) {
  const r = await get<PostRow & { brand_name: string; brand_color: string }>(
    "SELECT p.*, b.name AS brand_name, b.color AS brand_color FROM reviews r JOIN posts p ON p.id=r.post_id JOIN brands b ON b.id=p.brand_id WHERE r.token_hash=? AND r.expires_at > ?", sha256(token), now());
  if (!r) throw new HttpError(404, "This review link has expired or was replaced by a newer one.");
  return r;
}
app.get("/api/review/:token", async (c) => {
  const p = await reviewPost(c.req.param("token"));
  const m = mediaOf(p);
  return c.json({ brand: p.brand_name, color: p.brand_color, text: p.text, platforms: JSON.parse(p.platforms), scheduledAt: p.scheduled_at, status: p.status, note: p.note, image: m.image?.url ?? null, clip: m.clip?.url ?? null });
});
app.post("/api/review/:token", async (c) => {
  const p = await reviewPost(c.req.param("token"));
  const b = z.object({ action: z.enum(["approve", "changes"]), comment: z.string().trim().max(2000).default("") }).parse(await c.req.json());
  throttle("review:" + p.id);
  if (b.action === "changes" && !b.comment) throw new HttpError(400, "Tell the team what to change.");
  if (p.status !== "approval" && p.status !== "changes") throw new HttpError(409, "This post was already handled.");
  await run("UPDATE posts SET status=?, note=?, updated_at=? WHERE id=?", b.action === "approve" ? "scheduled" : "changes", b.action === "approve" ? "" : b.comment, now(), p.id);
  await logActivity(p.workspace_id, b.action === "approve" ? `Client approved "${shorten(p.text)}"${b.comment ? ": " + b.comment : ""}` : `Client asked for changes on "${shorten(p.text)}": ${b.comment}`);
  return c.json({ ok: true });
});

/* ---------------- AI (optional) ---------------- */
async function aiOn(c: Context<Env>) {
  const w = (await get<{ ai_enabled: number }>("SELECT ai_enabled FROM workspaces WHERE id=?", ws(c)))!;
  if (!w.ai_enabled) throw new HttpError(403, "AI features are turned off for this workspace. Turn them on in Settings.");
}
app.post("/api/ai/drafts", async (c) => {
  await aiOn(c);
  const b = z.object({ source: z.string().trim().min(10, "Paste a bit more source content").max(20000), platforms: z.array(z.enum(PLATFORM_IDS as [string, ...string[]])).min(1).max(9), tone: z.enum(["Friendly", "Professional", "Playful"]).default("Friendly"), brandId: z.string() }).parse(await c.req.json());
  const brand = await brandOf(c, b.brandId);
  return c.json(await draftPosts({ source: b.source, platforms: b.platforms, tone: b.tone, brand: brand.name }));
});
app.post("/api/ai/variant", async (c) => {
  await aiOn(c);
  const b = z.object({ source: z.string().min(1).max(20000), platform: z.enum(PLATFORM_IDS as [string, ...string[]]), tone: z.enum(["Friendly", "Professional", "Playful"]), variant: z.number().int().min(0).max(50), brandId: z.string() }).parse(await c.req.json());
  const brand = await brandOf(c, b.brandId);
  if (claudeConfigured()) {
    const r = await draftPosts({ source: b.source + `\n\n(Write a different angle than usual: variation ${b.variant}.)`, platforms: [b.platform], tone: b.tone, brand: brand.name });
    return c.json({ text: r.drafts[0].text, engine: r.engine });
  }
  return c.json({ text: basicDraft(b.source, b.platform, b.tone, b.variant), engine: "basic" });
});

/* ---------------- Fridgee: photo to stock list, meal ideas ---------------- */
// Both need a Claude key on the server.
// They're open to the public, so each visitor gets a few a day and there's a cap for everyone
// together; the HQ Live account (logged in) has no daily limit.
const FRIDGEE_PER_VISITOR = 10, FRIDGEE_PER_DAY = 300;
async function fridgeAi(c: Context<Env>) {
  if (!claudeConfigured()) throw new HttpError(503, "Fridgee's AI isn't switched on yet. Check back soon; you can add food by hand in the meantime.");
  const t = getCookie(c, "lhq");
  const owner = t ? await get<{ id: string }>("SELECT u.id FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at > ?", sha256(t), now()) : undefined;
  const ip = (c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for") ?? "local").split(",")[0].trim();
  throttle("fridgee:" + ip);
  if (owner) return;
  const day = now().slice(0, 10), who = "ip:" + sha256(ip).slice(0, 24);
  const used = async (w: string) => (await get<{ n: number }>("SELECT n FROM fridgee_usage WHERE day=? AND who=?", day, w))?.n ?? 0;
  if (await used("*") >= FRIDGEE_PER_DAY) throw new HttpError(429, "Fridgee's AI is very busy today. Try again tomorrow; the meal ideas from the recipe list still work.");
  if (await used(who) >= FRIDGEE_PER_VISITOR) throw new HttpError(429, `That's your ${FRIDGEE_PER_VISITOR} free AI uses for today. They reset tomorrow.`);
  for (const w of [who, "*"]) await run("INSERT INTO fridgee_usage (day, who, n) VALUES (?,?,1) ON CONFLICT(day, who) DO UPDATE SET n=n+1", day, w);
  await run("DELETE FROM fridgee_usage WHERE day < ?", new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10));
}
app.post("/api/fridgee/scan", async (c) => {
  const b = z.object({ image: z.string().max(7_000_000) }).parse(await c.req.json());
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(b.image);
  if (!m) throw new HttpError(400, "Send a JPEG, PNG or WebP photo.");
  await fridgeAi(c);
  try { return c.json({ items: await fridgeScan({ mediaType: m[1] as "image/jpeg", data: m[2] }) }); }
  catch (e) { throw new HttpError(502, e instanceof Error ? e.message : "Couldn't read the photo."); }
});
app.post("/api/fridgee/meals", async (c) => {
  const b = z.object({ items: z.array(z.object({ name: z.string().trim().min(1).max(60), days: z.number().int().min(-999).max(9999).nullable() })).min(1).max(80) }).parse(await c.req.json());
  await fridgeAi(c);
  try { return c.json({ meals: await fridgeMeals(b.items) }); }
  catch (e) { throw new HttpError(502, e instanceof Error ? e.message : "Couldn't get meal ideas."); }
});

/* ---------------- Stockly: the shared product catalogue (public) ---------------- */
const STOCKLY_COLS = "id, name, brand, size, category, barcode, image, source, uses";
const visitorIp = (c: Context<Env>) => (c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for") ?? "local").split(",")[0].trim();
// Adding to the shared catalogue: 60 a day per visitor, so nobody can flood it.
async function catalogueQuota(c: Context<Env>) {
  const day = now().slice(0, 10), who = "cat:" + sha256(visitorIp(c)).slice(0, 24);
  const n = (await get<{ n: number }>("SELECT n FROM fridgee_usage WHERE day=? AND who=?", day, who))?.n ?? 0;
  if (n >= 60) throw new HttpError(429, "That's a lot of new products for one day. Try again tomorrow.");
  await run("INSERT INTO fridgee_usage (day, who, n) VALUES (?,?,1) ON CONFLICT(day, who) DO UPDATE SET n=n+1", day, who);
}
async function saveProduct(p: Product): Promise<Product & { id: string }> {
  const key = productKey(p);
  const old = await get<Product & { id: string }>(`SELECT ${STOCKLY_COLS} FROM stockly_products WHERE key=?` , key)
    ?? (p.barcode ? await get<Product & { id: string }>(`SELECT ${STOCKLY_COLS} FROM stockly_products WHERE barcode=?`, p.barcode) : undefined);
  if (old) {
    // Fill in what the saved one is missing (a photo, a barcode); never overwrite what's there.
    await run("UPDATE stockly_products SET uses=uses+1, image=CASE WHEN image='' THEN ? ELSE image END, barcode=CASE WHEN barcode='' THEN ? ELSE barcode END WHERE id=?", p.image, p.barcode, old.id);
    return { ...old, image: old.image || p.image, barcode: p.barcode || old.barcode, uses: (old.uses ?? 0) + 1 };
  }
  const id = newId("sp");
  await run("INSERT INTO stockly_products (id, key, name, brand, size, category, barcode, image, source, uses, created_at) VALUES (?,?,?,?,?,?,?,?,?,1,?)", id, key, p.name, p.brand, p.size, p.category, p.barcode, p.image, p.source, now());
  return { ...p, id, uses: 1 };
}
const clean = (max: number) => z.string().trim().max(max).refine((v) => !/https?:|www\.|[<>{}]/i.test(v), "Just the product name, please (no links).");
app.route("/api/stockly/home", home);
app.route("/api/slotza/public", szPublic);
app.route("/api/slotza", slotza);
app.route("/api/ringza", ringza);
app.route("/api/ringza-admin", ringzaAdmin);
app.route("/hooks/ringza", hooks);

// Speech models for Capture (public/apps/capture): passes through a fixed list of public Hugging Face files,
// so the page downloads everything from this site (the decoder is over the 25 MB limit for a static file).
const CAPTURE_MODELS = new Set(["Xenova/whisper-tiny", "Xenova/whisper-base"]);
const CAPTURE_FILES = /^(config|generation_config|preprocessor_config|tokenizer|tokenizer_config)\.json$|^onnx\/(encoder_model|decoder_model_merged)_quantized\.onnx$/;
app.get("/models/:org/:name/resolve/main/*", async (c) => {
  const model = `${c.req.param("org")}/${c.req.param("name")}`, file = c.req.path.split("/resolve/main/")[1] ?? "";
  if (!CAPTURE_MODELS.has(model) || !CAPTURE_FILES.test(file)) return c.text("Not found", 404);
  const r = await fetch(`https://huggingface.co/${model}/resolve/main/${file}`, { cf: { cacheEverything: true, cacheTtl: 2592000 } } as RequestInit).catch(() => null);
  if (!r || !r.ok || !r.body) return c.text("That model file isn't available right now.", 502);
  const h: Record<string, string> = { "content-type": file.endsWith(".json") ? "application/json" : "application/octet-stream", "cache-control": "public, max-age=604800" };
  const len = r.headers.get("content-length");
  if (len) h["content-length"] = len;
  return new Response(r.body, { headers: h });
});
app.get("/api/stockly/categories", (c) => c.json({ categories: CATEGORIES }));
// Typed search (spelling mistakes allowed) over the shared catalogue. ?online=1 also asks Open Food Facts.
app.get("/api/stockly/products", async (c) => {
  const q = (c.req.query("q") ?? "").trim().slice(0, 60);
  if (q.length < 2) return c.json({ products: [] });
  const rows = await all<Product & { id: string }>(`SELECT ${STOCKLY_COLS} FROM stockly_products ORDER BY uses DESC LIMIT 3000`);
  const local = rows.map((p) => ({ p, s: matchScore(q, p) })).filter((x) => x.s >= 0.62).sort((a, b) => b.s - a.s || (b.p.uses ?? 0) - (a.p.uses ?? 0)).slice(0, 8).map((x) => x.p);
  let online: Product[] = [];
  if (c.req.query("online") === "1") {
    throttle("off:" + visitorIp(c));
    try { online = (await offSearch(q)).filter((o) => !local.some((l) => (o.barcode && l.barcode === o.barcode) || productKey(l) === productKey(o))); }
    catch (e) { return c.json({ products: local, error: e instanceof Error ? e.message : "Online search failed." }); }
  }
  return c.json({ products: [...local, ...online] });
});
app.get("/api/stockly/barcode/:code", async (c) => {
  const code = c.req.param("code").replace(/\D/g, "");
  if (code.length < 6 || code.length > 14) throw new HttpError(400, "That doesn't look like a barcode.");
  const known = await get<Product & { id: string }>(`SELECT ${STOCKLY_COLS} FROM stockly_products WHERE barcode=?`, code);
  if (known) return c.json({ product: known });
  throttle("off:" + visitorIp(c));
  let found: Product | null;
  try { found = await offBarcode(code); } catch (e) { throw new HttpError(502, e instanceof Error ? e.message : "Lookup failed."); }
  if (!found) throw new HttpError(404, "We don't know this barcode yet. Add the product once and everyone after you gets it.");
  return c.json({ product: await saveProduct(found) });
});
// Add a product to the shared catalogue (or count another use of one that's there).
app.post("/api/stockly/products", async (c) => {
  const b = z.object({
    name: clean(60).pipe(z.string().min(2, "Give the product a name.")), brand: clean(40).default(""), size: clean(20).default(""),
    category: z.enum(CATEGORIES), barcode: z.string().regex(/^\d{6,14}$/).or(z.literal("")).default(""),
    image: z.string().regex(OFF_IMAGE).or(z.literal("")).default(""),
  }).parse(await c.req.json());
  const exists = await get<{ id: string }>("SELECT id FROM stockly_products WHERE key=?", productKey(b));
  if (!exists) await catalogueQuota(c);
  return c.json({ product: await saveProduct({ ...b, source: "user" }) });
});

/* ---------------- Games (breakdown of a game from its link) ---------------- */
// A pasted link waits in a queue ('queued'). A scheduled Claude task, using an API key from
// Settings → Claude access, claims it ('working'), researches the game and posts the breakdown ('done').
const GAME_COLS = "id, url, note, status, title, error, created_at, finished_at";
// A claim the task never finished (it stopped part-way) goes back in the queue after 3 hours.
const requeueStale = (w: string) => run("UPDATE game_reports SET status='queued' WHERE workspace_id=? AND status='working' AND finished_at < ?", w, new Date(Date.now() - 3 * 3600_000).toISOString());
/* ---------------- TikTok LIVE games (public/tiktok/, cloud connection through Euler Stream) ---------------- */
interface TikTokLiveRow { username: string; euler_key_enc: string | null; euler_account: number | null; updated_at: string }
app.get("/api/tiktok/settings", async (c) => {
  const r = await get<TikTokLiveRow>("SELECT username, euler_key_enc, euler_account, updated_at FROM tiktok_live WHERE workspace_id=?", ws(c));
  return c.json({ username: r?.username ?? "", hasKey: !!r?.euler_key_enc, keyHint: r?.euler_key_enc ? "…" + decrypt(r.euler_key_enc).slice(-4) : "", updatedAt: r?.updated_at ?? null });
});
app.put("/api/tiktok/settings", async (c) => {
  const b = z.object({ username: z.string().max(100), eulerKey: z.string().trim().max(300).optional() }).parse(await c.req.json());
  const username = cleanTikTokUser(b.username);
  if (!username) throw new HttpError(400, "That doesn't look like a TikTok username. Use the name after the @, e.g. thesportsgame.");
  const taken = await get<{ workspace_id: string }>("SELECT workspace_id FROM tiktok_live WHERE username=? AND workspace_id<>?", username, ws(c));
  if (taken) throw new HttpError(409, "Another workspace already uses that TikTok username.");
  const old = await get<TikTokLiveRow>("SELECT username, euler_key_enc, euler_account, updated_at FROM tiktok_live WHERE workspace_id=?", ws(c));
  let keyEnc = old?.euler_key_enc ?? null, account = old?.euler_account ?? null;
  if (b.eulerKey) {
    try { account = (await eulerAccount(b.eulerKey)).id; } catch (e) { throw new HttpError(400, `Euler Stream didn't accept that key: ${(e as Error).message}`); }
    keyEnc = encrypt(b.eulerKey);
  }
  await run("INSERT INTO tiktok_live (workspace_id, username, euler_key_enc, euler_account, updated_at) VALUES (?,?,?,?,?) ON CONFLICT(workspace_id) DO UPDATE SET username=excluded.username, euler_key_enc=excluded.euler_key_enc, euler_account=excluded.euler_account, updated_at=excluded.updated_at", ws(c), username, keyEnc, account, now());
  await logActivity(ws(c), b.eulerKey ? `Saved the TikTok LIVE games connection for @${username} (new Euler Stream key)` : `Set the TikTok LIVE games username to @${username}`);
  return c.json({ ok: true, username, hasKey: !!keyEnc });
});
// Public: a game page (in TikTok LIVE Studio or OBS, not logged in) asks for a short-lived token for the saved username only.
app.get("/api/tiktok/token", async (c) => {
  c.header("Cache-Control", "no-store");
  const user = cleanTikTokUser(c.req.query("user") ?? "");
  let r = user ? await get<TikTokLiveRow>("SELECT username, euler_key_enc, euler_account, updated_at FROM tiktok_live WHERE username=?", user) : undefined;
  if (user && !r) {
    // A streamer on a trial or paid plan: connect with the owner's Euler Stream key while their access lasts.
    // Games and overlays are separate products. The free trial (or an invite pass) covers both while it lasts;
    // after that the games follow expires_at and the overlays follow overlays_until (the Overlays plan).
    const s = await get<{ expires_at: string; games: string | null; plan: string; overlays_until: string | null }>("SELECT expires_at, games, plan, overlays_until FROM tiktok_streamers WHERE username=?", user);
    const game = c.req.query("game") ?? "";
    if (s && game.startsWith("overlay-")) {
      // Overlays: the Basic version is free for any creator who signed up once; Advanced themes are unlocked by a theme key.
    } else if (s) {
      if (s.expires_at < now()) return c.json({ error: "your access has ended: WhatsApp +27 67 407 2899 to keep playing" }, 402);
      if (s.games && !s.games.split(",").includes(game)) return c.json({ error: "your pass doesn't include this game: WhatsApp +27 67 407 2899" }, 403);
    }
    // A paid Advanced theme key (from us or Gumroad) also switches on live events, signup or not.
    const key = (c.req.query("key") ?? "").trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 40);
    const paid = !s && game.startsWith("overlay-") && key ? await get<{ revoked: number }>("SELECT revoked FROM overlay_keys WHERE code=? AND revoked=0", key) : undefined;
    if (s || paid) r = await get<TikTokLiveRow>("SELECT username, euler_key_enc, euler_account, updated_at FROM tiktok_live WHERE euler_key_enc IS NOT NULL ORDER BY updated_at LIMIT 1");
  }
  if (!user || !r) return c.json({ error: "username not set up in HQ" }, 404);
  if (!r.euler_key_enc || !r.euler_account) return c.json({ error: "no Euler Stream key in HQ" }, 409);
  if (!tokenAllowed(user)) return c.json({ error: "too many tries, waiting" }, 429);
  try { return c.json({ token: await eulerToken(decrypt(r.euler_key_enc), r.euler_account, user), user }); }
  catch (e) { return c.json({ error: "Euler Stream: " + (e as Error).message }, 502); }
});

// Self-serve 7-day free trial of the TikTok LIVE games for any streamer (from /tiktok-games). One trial per username.
const Trial = z.object({ username: z.string().trim().min(2).max(60), name: z.string().trim().min(1, "Please add your name.").max(100), email: z.string().trim().toLowerCase().email("Please check your email address."), website: z.string().max(200).optional(), invite: z.string().max(20).optional() });
// Invite links (/tiktok-games?invite=CODE): the 7-day pass starts on the first click, not when the link is made.
const SEED_INVITES: string[] = []; // the first ten single-use links were replaced by one shared link
const TT_GAME_IDS = ["zombie-party", "snow-day", "bomb-run", "goal-rush", "last-stand"];
const gameId = (s?: string | null) => (s && TT_GAME_IDS.includes(s) ? s : null);
const inviteCode = (s: string) => /^[a-f0-9]{8}$/.test(s) ? s : "";
interface InviteRow { code: string; label: string; opened_at: string | null; expires_at: string | null; username: string | null; clicks: number; created_at: string; game: string | null; max_uses: number | null }
async function openInvite(code: string): Promise<InviteRow | undefined> {
  let r = await get<InviteRow>("SELECT code, label, opened_at, expires_at, username, clicks, created_at, game, max_uses FROM tiktok_invites WHERE code=?", code);
  if (!r && SEED_INVITES.includes(code)) {
    const owner = await get<{ id: string }>("SELECT id FROM workspaces ORDER BY created_at LIMIT 1");
    if (!owner) return undefined;
    await run("INSERT OR IGNORE INTO tiktok_invites (code, workspace_id, label, created_at) VALUES (?,?,?,?)", code, owner.id, `Creator ${SEED_INVITES.indexOf(code) + 1}`, now());
    r = await get<InviteRow>("SELECT code, label, opened_at, expires_at, username, clicks, created_at, game, max_uses FROM tiktok_invites WHERE code=?", code);
  }
  return r;
}
app.post("/api/tiktok/invite/open", async (c) => {
  const code = inviteCode(String((await c.req.json().catch(() => ({}))).code ?? ""));
  const r = code ? await openInvite(code) : undefined;
  if (!r) return c.json({ error: "This invite link isn't valid." }, 404);
  const t = now();
  if (r.max_uses) { // shared link: count the click; each creator's pass starts when they enter their username
    await run("UPDATE tiktok_invites SET opened_at=COALESCE(opened_at, ?), clicks=clicks+1, last_click=? WHERE code=?", t, t, code);
    const used = (await get<{ n: number }>("SELECT COUNT(*) AS n FROM tiktok_streamers WHERE invite=?", code))?.n ?? 0;
    return c.json({ shared: true, label: r.label, game: r.game, full: used >= r.max_uses });
  }
  if (!r.opened_at) {
    r.opened_at = t; r.expires_at = new Date(Date.now() + 7 * 86_400_000).toISOString();
    await run("UPDATE tiktok_invites SET opened_at=?, expires_at=?, clicks=clicks+1, last_click=? WHERE code=?", r.opened_at, r.expires_at, t, code);
    const owner = await get<{ id: string }>("SELECT workspace_id AS id FROM tiktok_invites WHERE code=?", code);
    if (owner) await logActivity(owner.id, `TikTok games invite opened: ${r.label || code}`);
  } else await run("UPDATE tiktok_invites SET clicks=clicks+1, last_click=? WHERE code=?", t, code);
  return c.json({ label: r.label, opened: r.opened_at, expires: r.expires_at, user: r.username, game: r.game, ended: (r.expires_at ?? "") < t });
});
app.post("/api/tiktok/trial", async (c) => {
  const b = Trial.parse(await c.req.json());
  if (b.website) return c.json({ ok: true });
  throttle("trial:" + (c.req.header("x-forwarded-for") ?? "local"));
  const user = cleanTikTokUser(b.username);
  if (!user) throw new HttpError(400, "Please check your TikTok username.");
  const inv = b.invite ? await openInvite(inviteCode(b.invite)) : undefined;
  if (inv?.max_uses) { // shared link: a 7-day pass per creator, from now, for up to max_uses creators
    const had0 = await get<{ expires_at: string; games: string | null; invite: string | null }>("SELECT expires_at, games, invite FROM tiktok_streamers WHERE username=?", user);
    if (!had0) {
      const used = (await get<{ n: number }>("SELECT COUNT(*) AS n FROM tiktok_streamers WHERE invite=?", inv.code))?.n ?? 0;
      if (used >= inv.max_uses) throw new HttpError(409, "This invite is full. WhatsApp us on +27 67 407 2899 and we'll set you up.");
      const expires = new Date(Date.now() + 7 * 86_400_000).toISOString();
      await run("INSERT INTO tiktok_streamers (username, name, email, plan, expires_at, created_at, games, invite) VALUES (?,?,?,?,?,?,?,?)", user, b.name, b.email, "invite", expires, now(), inv.game, inv.code);
      const owner = await get<{ id: string }>("SELECT workspace_id AS id FROM tiktok_invites WHERE code=?", inv.code);
      if (owner) {
        await run("INSERT INTO leads (id, workspace_id, name, business, email, phone, services, message, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
          newId("ld"), owner.id, b.name, "@" + user, b.email, "", "TikTok games trial", `Started a 7-day pass from the invite "${inv.label || inv.code}" for @${user}.`, now());
        await logActivity(owner.id, `TikTok games invite used: @${user} (${inv.label || inv.code})`);
        const to = alertsTo(await ownerEmail(owner.id));
        if (alertsOn() && to) later(c, sendMail(to, `New TikTok games creator: @${user}`, `<p>${esc(b.name)} (${esc(b.email)}) started a 7-day pass for <b>@${esc(user)}</b> from the invite "${esc(inv.label || inv.code)}".</p>`, `${b.name} (${b.email}) started a 7-day pass for @${user}.`, b.email).catch(() => {}));
      }
      return c.json({ ok: true, user, expires, ended: false, games: inv.game ? [inv.game] : null });
    }
    return c.json({ ok: true, user, expires: had0.expires_at, ended: had0.expires_at < now(), games: had0.games ? had0.games.split(",") : null });
  }
  if (b.invite && (!inv || !inv.expires_at)) throw new HttpError(400, "This invite link isn't valid. Open the link you were sent again.");
  if (inv && inv.username && inv.username !== user) throw new HttpError(409, `This invite is already used by @${inv.username}.`);
  if (!inv) {
    const active = await get<{ n: number }>("SELECT COUNT(*) AS n FROM tiktok_streamers WHERE expires_at > ?", now());
    if ((active?.n ?? 0) >= 60) throw new HttpError(429, "Trials are full right now. WhatsApp us on +27 67 407 2899 and we'll set you up.");
  }
  const had = await get<{ expires_at: string; games: string | null }>("SELECT expires_at, games FROM tiktok_streamers WHERE username=?", user);
  let expires = had?.expires_at ?? (inv ? inv.expires_at! : new Date(Date.now() + 7 * 86_400_000).toISOString());
  if (inv && inv.expires_at! > expires) expires = inv.expires_at!;
  if (!had) await run("INSERT INTO tiktok_streamers (username, name, email, plan, expires_at, created_at, games) VALUES (?,?,?,?,?,?,?)", user, b.name, b.email, inv ? "invite" : "trial", expires, now(), inv?.game ?? null);
  else if (expires !== had.expires_at) await run("UPDATE tiktok_streamers SET expires_at=? WHERE username=?", expires, user);
  if (inv && !inv.username) await run("UPDATE tiktok_invites SET username=? WHERE code=?", user, inv.code);
  const owner = await get<{ id: string }>("SELECT id FROM workspaces ORDER BY created_at LIMIT 1");
  if (owner && !had) {
    await run("INSERT INTO leads (id, workspace_id, name, business, email, phone, services, message, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
      newId("ld"), owner.id, b.name, "@" + user, b.email, "", "TikTok games trial", `Started a 7-day free ${inv ? "invite (" + (inv.label || inv.code) + ")" : "trial"} of the TikTok LIVE games for @${user}.`, now());
    await logActivity(owner.id, `TikTok games trial started: @${user} (${b.name})`);
    const to = alertsTo(await ownerEmail(owner.id));
    if (alertsOn() && to) later(c, sendMail(to, `New TikTok games trial: @${user}`, `<p>${esc(b.name)} (${esc(b.email)}) started a 7-day free trial for <b>@${esc(user)}</b>.</p>`, `${b.name} (${b.email}) started a 7-day free trial for @${user}.`, b.email).catch(() => {}));
  }
  const games = had ? had.games : inv?.game ?? null;
  return c.json({ ok: true, user, expires, ended: expires < now(), games: games ? games.split(",") : null });
});

// Heartbeat from a game that's connected to a LIVE (public/tiktok/shared/tiktok-cloud.js), about once a minute.
// The counters are the session's running totals. Only for usernames HQ knows (the owner's, trials and plans).
const Beat = z.object({ user: z.string().max(60), game: z.string().max(40), sid: z.string().regex(/^[A-Za-z0-9_-]{8,40}$/), viewers: z.number().int().min(0).max(10_000_000).default(0),
  likes: z.number().int().min(0).default(0), comments: z.number().int().min(0).default(0), gifts: z.number().int().min(0).default(0), diamonds: z.number().int().min(0).default(0),
  follows: z.number().int().min(0).default(0), shares: z.number().int().min(0).default(0), players: z.number().int().min(0).default(0) });
app.post("/api/tiktok/beat", async (c) => {
  const b = Beat.parse(await c.req.json());
  const user = cleanTikTokUser(b.user), game = b.game.replace(/[^a-z0-9-]/g, "").slice(0, 40) || "game";
  if (!user) return c.json({ ok: false }, 400);
  const known = (await get("SELECT 1 FROM tiktok_streamers WHERE username=?", user)) || (await get("SELECT 1 FROM tiktok_live WHERE username=?", user));
  if (!known) return c.json({ ok: false }, 404);
  const t = now(), old = await get<{ last_at: string; username: string }>("SELECT last_at, username FROM tiktok_streams WHERE id=?", b.sid);
  if (old && (old.username !== user || Date.now() - Date.parse(old.last_at) < 20_000)) return c.json({ ok: true });
  const cap = (n: number) => Math.min(n, 1_000_000_000);
  if (!old) await run("INSERT INTO tiktok_streams (id, username, game, started_at, last_at, peak_viewers, likes, comments, gifts, diamonds, follows, shares, players) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
    b.sid, user, game, t, t, b.viewers, cap(b.likes), cap(b.comments), cap(b.gifts), cap(b.diamonds), cap(b.follows), cap(b.shares), cap(b.players));
  else await run("UPDATE tiktok_streams SET last_at=?, peak_viewers=MAX(peak_viewers, ?), likes=MAX(likes, ?), comments=MAX(comments, ?), gifts=MAX(gifts, ?), diamonds=MAX(diamonds, ?), follows=MAX(follows, ?), shares=MAX(shares, ?), players=MAX(players, ?) WHERE id=?",
    t, b.viewers, cap(b.likes), cap(b.comments), cap(b.gifts), cap(b.diamonds), cap(b.follows), cap(b.shares), cap(b.players), b.sid);
  return c.json({ ok: true });
});

// Feedback from creators on the games page. Only from creators HQ knows (trials, invites, plans).
const Feedback = z.object({ username: z.string().max(60), invite: z.string().max(20).optional(), game: z.string().max(40).optional(), rating: z.number().int().min(1).max(5),
  liked: z.string().trim().max(2000).default(""), improve: z.string().trim().max(2000).default(""), would_pay: z.string().trim().max(200).default(""), website: z.string().max(200).optional() });
app.post("/api/tiktok/feedback", async (c) => {
  const b = Feedback.parse(await c.req.json());
  if (b.website) return c.json({ ok: true });
  throttle("fb:" + (c.req.header("x-forwarded-for") ?? "local"));
  const user = cleanTikTokUser(b.username);
  if (!user || !(await get("SELECT 1 FROM tiktok_streamers WHERE username=?", user))) throw new HttpError(404, "Start your pass first, then tell us what you think.");
  await run("INSERT INTO tiktok_feedback (id, invite, username, game, rating, liked, improve, would_pay, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
    newId("fb"), b.invite ? inviteCode(b.invite) || null : null, user, gameId(b.game) ?? "", b.rating, b.liked, b.improve, b.would_pay, now());
  const owner = await get<{ id: string }>("SELECT id FROM workspaces ORDER BY created_at LIMIT 1");
  if (owner) {
    await logActivity(owner.id, `Game feedback from @${user}: ${b.rating}/5`);
    const to = alertsTo(await ownerEmail(owner.id));
    if (alertsOn() && to) later(c, sendMail(to, `Game feedback from @${user}: ${b.rating}/5`,
      `<p><b>@${esc(user)}</b> rated ${esc(gameId(b.game) ?? "the games")} <b>${b.rating}/5</b>.</p><p><b>Liked:</b> ${esc(b.liked)}</p><p><b>Improve:</b> ${esc(b.improve)}</p><p><b>Would pay:</b> ${esc(b.would_pay)}</p>`,
      `@${user} rated ${b.rating}/5\nLiked: ${b.liked}\nImprove: ${b.improve}\nWould pay: ${b.would_pay}`).catch(() => {}));
  }
  return c.json({ ok: true });
});

/* Creators page (owner only): invite links, who opened them, each creator's pass and their LIVE stats. */
app.get("/api/tiktok/creators", async (c) => {
  const invites = await all<InviteRow>("SELECT code, label, opened_at, expires_at, username, clicks, created_at, game, max_uses FROM tiktok_invites WHERE workspace_id=? ORDER BY created_at", ws(c));
  const streamers = await all<{ username: string; name: string; email: string; plan: string; expires_at: string; created_at: string; games: string | null; invite: string | null; overlays_until: string | null }>("SELECT username, name, email, plan, expires_at, created_at, games, invite, overlays_until FROM tiktok_streamers ORDER BY created_at DESC");
  const feedback = await all("SELECT username, game, rating, liked, improve, would_pay, created_at FROM tiktok_feedback ORDER BY created_at DESC LIMIT 100");
  // A LIVE counts once a game has been connected for at least 2 minutes.
  const stats = await all<Record<string, number | string>>(`SELECT username, COUNT(*) AS streams, SUM((julianday(last_at) - julianday(started_at)) * 1440) AS minutes, MAX(last_at) AS last_live,
    MAX(peak_viewers) AS peak_viewers, SUM(likes) AS likes, SUM(comments) AS comments, SUM(gifts) AS gifts, SUM(diamonds) AS diamonds, SUM(follows) AS follows, SUM(shares) AS shares, SUM(players) AS players,
    GROUP_CONCAT(DISTINCT game) AS games FROM tiktok_streams WHERE (julianday(last_at) - julianday(started_at)) * 1440 >= 2 GROUP BY username`);
  const recent = await all("SELECT username, game, started_at, last_at, peak_viewers, likes, gifts, diamonds FROM tiktok_streams WHERE (julianday(last_at) - julianday(started_at)) * 1440 >= 2 ORDER BY started_at DESC LIMIT 30");
  return c.json({ invites, streamers, stats, recent, feedback, seedBase: "/tiktok-games?invite=" });
});
app.post("/api/tiktok/invites", async (c) => {
  const b = z.object({ label: z.string().trim().min(1, "Add the creator's name.").max(80), game: z.string().max(40).optional(), max_uses: z.number().int().min(1).max(500).optional() }).parse(await c.req.json());
  const code = Array.from(crypto.getRandomValues(new Uint8Array(4)), (x) => x.toString(16).padStart(2, "0")).join("");
  await run("INSERT INTO tiktok_invites (code, workspace_id, label, created_at, game, max_uses) VALUES (?,?,?,?,?,?)", code, ws(c), b.label, now(), gameId(b.game), b.max_uses && b.max_uses > 1 ? b.max_uses : null);
  return c.json({ code });
});
app.patch("/api/tiktok/invites/:code", async (c) => {
  const b = z.object({ label: z.string().trim().max(80).optional(), game: z.string().max(40).nullable().optional() }).parse(await c.req.json());
  const code = inviteCode(c.req.param("code"));
  if (code && SEED_INVITES.includes(code)) await openInviteRowOnly(code, ws(c));
  const old = await get<InviteRow>("SELECT code, label, game FROM tiktok_invites WHERE code=? AND workspace_id=?", code, ws(c));
  if (!old) throw new HttpError(404, "Invite not found.");
  const r = await run("UPDATE tiktok_invites SET label=?, game=? WHERE code=? AND workspace_id=?", b.label ?? old.label, b.game === undefined ? old.game : gameId(b.game), code, ws(c));
  if (!r.changes) throw new HttpError(404, "Invite not found.");
  return c.json({ ok: true });
});
app.delete("/api/tiktok/invites/:code", async (c) => {
  const r = await run("DELETE FROM tiktok_invites WHERE code=? AND workspace_id=? AND opened_at IS NULL", inviteCode(c.req.param("code")), ws(c));
  if (!r.changes) throw new HttpError(409, "Only invite links nobody has opened yet can be removed.");
  return c.json({ ok: true });
});
// Makes a seed invite's row (without opening it) so it can be named before it's sent.
async function openInviteRowOnly(code: string, workspace: string) {
  await run("INSERT OR IGNORE INTO tiktok_invites (code, workspace_id, label, created_at) VALUES (?,?,?,?)", code, workspace, `Creator ${SEED_INVITES.indexOf(code) + 1}`, now());
}
app.post("/api/tiktok/seed-invites", async (c) => {
  for (const code of SEED_INVITES) await openInviteRowOnly(code, ws(c));
  return c.json({ ok: true });
});
// Give a creator more days (after they pay, or as a favour): from today or from their current end date, whichever is later.
app.post("/api/tiktok/streamers/:user/extend", async (c) => {
  const b = z.object({ days: z.number().int().min(1).max(366) }).parse(await c.req.json());
  const user = cleanTikTokUser(c.req.param("user"));
  const r = await get<{ expires_at: string }>("SELECT expires_at FROM tiktok_streamers WHERE username=?", user);
  if (!r) throw new HttpError(404, "Creator not found.");
  const from = Math.max(Date.now(), Date.parse(r.expires_at));
  const expires = new Date(from + b.days * 86_400_000).toISOString();
  await run("UPDATE tiktok_streamers SET expires_at=?, plan=? WHERE username=?", expires, "paid", user);
  await logActivity(ws(c), `TikTok games: @${user} extended by ${b.days} days`);
  return c.json({ expires });
});

// Overlays plan: add days to a creator's overlay access (creates the creator if they never took the trial).
app.post("/api/tiktok/streamers/:user/overlays", async (c) => {
  const b = z.object({ days: z.number().int().min(1).max(366) }).parse(await c.req.json());
  const user = cleanTikTokUser(c.req.param("user"));
  if (!user) throw new HttpError(400, "TikTok username needed.");
  const r = await get<{ overlays_until: string | null }>("SELECT overlays_until FROM tiktok_streamers WHERE username=?", user);
  const from = Math.max(Date.now(), r?.overlays_until ? Date.parse(r.overlays_until) : 0);
  const until = new Date(from + b.days * 86_400_000).toISOString();
  if (r) await run("UPDATE tiktok_streamers SET overlays_until=? WHERE username=?", until, user);
  else await run("INSERT INTO tiktok_streamers (username, name, email, plan, expires_at, created_at, overlays_until) VALUES (?,?,?,?,?,?,?)", user, "", "", "overlays", now(), now(), until);
  await logActivity(ws(c), `TikTok overlays: @${user} extended by ${b.days} days`);
  return c.json({ overlays_until: until });
});

// Advanced overlay themes: one key per purchase (pay once, keep it). The overlay sends ?key= and gets the theme's look back.
const OVERLAY_THEMES: Record<string, { name: string; style: string; holiday?: string }> = {
  hq: { name: "HQ Live", style: "hq" }, neon: { name: "Neon Night", style: "neon" }, "match-day": { name: "Match Day", style: "sporty" },
  arcade: { name: "Arcade", style: "retro" }, "candy-pop": { name: "Candy Pop", style: "cartoon" }, clean: { name: "Clean", style: "minimal" },
  midnight: { name: "Midnight", style: "dark" }, daylight: { name: "Daylight", style: "light" },
  christmas: { name: "Christmas Cheer", style: "hq", holiday: "christmas" }, heritage: { name: "Heritage Day", style: "sporty", holiday: "heritage" },
  halloween: { name: "Halloween", style: "dark", holiday: "halloween" },
  "frontline-mp": { name: "Frontline: Multiplayer", style: "tactical" }, "frontline-ranked": { name: "Frontline: Ranked", style: "ranked" }, "frontline-dropzone": { name: "Frontline: Drop Zone", style: "zone" },
};
// A Gumroad license key looks like 8 hex groups of 8: XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX.
const GUMROAD_KEY = /^[A-F0-9]{8}-[A-F0-9]{8}-[A-F0-9]{8}-[A-F0-9]{8}$/;
const GUMROAD_RECHECK_MS = 7 * 24 * 3600 * 1000;   // look again weekly, so refunds and chargebacks switch the theme off
async function gumroadVerify(productId: string, key: string): Promise<{ ok: boolean; email?: string }> {
  const r = await fetch("https://api.gumroad.com/v2/licenses/verify", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ product_id: productId, license_key: key, increment_uses_count: "false" }).toString(),
  });
  const j = await r.json().catch(() => ({})) as { success?: boolean; purchase?: { email?: string; refunded?: boolean; disputed?: boolean; chargebacked?: boolean } };
  const p = j.purchase;
  return { ok: !!j.success && !!p && !p.refunded && !p.disputed && !p.chargebacked, email: p?.email };
}
// Checks a Gumroad key against our Gumroad products for this theme (or every theme) and remembers the answer.
async function gumroadKey(code: string, theme: string): Promise<{ theme: string; revoked: number } | undefined> {
  const prods = await all<{ product_id: string; theme: string }>("SELECT product_id, theme FROM gumroad_products" + (theme ? " WHERE theme=? OR theme='*'" : "") + " ORDER BY theme='*' LIMIT 20", ...(theme ? [theme] : []));
  for (const p of prods) {
    let v; try { v = await gumroadVerify(p.product_id, code); } catch { continue; }
    if (!v.ok) continue;
    const t = p.theme === "*" ? (theme || "*") : p.theme;
    await run("INSERT INTO overlay_keys (code, theme, buyer, created_at) VALUES (?,?,?,?) ON CONFLICT(code) DO UPDATE SET theme=excluded.theme, revoked=0, created_at=excluded.created_at", code, p.theme === "*" ? "*" : t, "gumroad:" + p.product_id + (v.email ? " " + v.email : ""), now());
    return { theme: p.theme === "*" ? "*" : t, revoked: 0 };
  }
  return undefined;
}
app.get("/api/overlays/key", async (c) => {
  c.header("Cache-Control", "no-store");
  const code = (c.req.query("k") ?? "").trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 40);
  const theme = (c.req.query("theme") ?? "").trim();
  if (!code || !tokenAllowed("key:" + code.slice(0, 6))) return c.json({ ok: false }, 400);
  let r = await get<{ theme: string; revoked: number; buyer: string; created_at: string }>("SELECT theme, revoked, buyer, created_at FROM overlay_keys WHERE code=?", code);
  if (GUMROAD_KEY.test(code) && (!r || (r.buyer.startsWith("gumroad:") && Date.now() - Date.parse(r.created_at) > GUMROAD_RECHECK_MS))) {
    const g = await gumroadKey(code, theme);
    if (g) r = { ...g, buyer: "gumroad:", created_at: now() };
    else if (r) { await run("UPDATE overlay_keys SET revoked=1 WHERE code=?", code); r.revoked = 1; }
  }
  if (!r || r.revoked) return c.json({ ok: false });
  // "*" = a bundle key: unlocks whichever theme the overlay asks for
  const unlocked = r.theme === "*" ? (OVERLAY_THEMES[theme] ? theme : "") : r.theme;
  if (!unlocked || (theme && unlocked !== theme)) return c.json({ ok: false });
  const t = OVERLAY_THEMES[unlocked];
  return c.json({ ok: true, theme: unlocked, name: t?.name ?? unlocked, style: t?.style ?? "hq", holiday: t?.holiday ?? "" });
});
// Public: where each theme can be bought by card (Gumroad). The hub shows a "Pay by card" button when there is one.
app.get("/api/overlays/store", async (c) => {
  c.header("Cache-Control", "public, max-age=300");
  const rows = await all<{ theme: string; url: string }>("SELECT theme, url FROM gumroad_products WHERE url<>''");
  return c.json({ card: Object.fromEntries(rows.map((r) => [r.theme, r.url])) });
});
// Signed-in: link a Gumroad product to a theme ("*" for an all-themes bundle).
app.get("/api/overlays/gumroad", async (c) => c.json({ products: await all("SELECT product_id, theme, url, created_at FROM gumroad_products ORDER BY created_at"), themes: Object.keys(OVERLAY_THEMES) }));
app.post("/api/overlays/gumroad", async (c) => {
  const b = z.object({ product_id: z.string().trim().min(4).max(80), theme: z.string().trim(), url: z.string().trim().max(300).default("") }).parse(await c.req.json());
  if (b.theme !== "*" && !OVERLAY_THEMES[b.theme]) throw new HttpError(400, "Unknown theme.");
  if (b.url && !/^https:\/\/[a-z0-9.-]*gumroad\.com\//i.test(b.url)) throw new HttpError(400, "Use the product's gumroad.com link.");
  await run("INSERT INTO gumroad_products (product_id, theme, url, created_at) VALUES (?,?,?,?) ON CONFLICT(product_id) DO UPDATE SET theme=excluded.theme, url=excluded.url", b.product_id, b.theme, b.url, now());
  await logActivity(ws(c), `Gumroad product linked to ${b.theme === "*" ? "all themes" : OVERLAY_THEMES[b.theme].name}`);
  return c.json({ ok: true });
});
app.delete("/api/overlays/gumroad/:id", async (c) => { await run("DELETE FROM gumroad_products WHERE product_id=?", c.req.param("id")); return c.json({ ok: true }); });
app.get("/api/overlays/keys", async (c) => c.json({ keys: await all("SELECT code, theme, buyer, created_at, revoked FROM overlay_keys ORDER BY created_at DESC LIMIT 500"), themes: OVERLAY_THEMES }));
app.post("/api/overlays/keys", async (c) => {
  const b = z.object({ theme: z.string(), buyer: z.string().max(120).default("") }).parse(await c.req.json());
  if (!OVERLAY_THEMES[b.theme]) throw new HttpError(400, "Unknown theme.");
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", rnd = crypto.getRandomValues(new Uint8Array(8));
  const code = "HQ-" + Array.from(rnd, (x) => abc[x % abc.length]).join("").replace(/(.{4})/, "$1-");
  await run("INSERT INTO overlay_keys (code, theme, buyer, created_at) VALUES (?,?,?,?)", code, b.theme, b.buyer.trim(), now());
  await logActivity(ws(c), `Overlay theme key for ${OVERLAY_THEMES[b.theme].name}${b.buyer ? " (" + b.buyer.trim() + ")" : ""}`);
  return c.json({ code, theme: b.theme });
});
app.post("/api/overlays/keys/:code/revoke", async (c) => {
  await run("UPDATE overlay_keys SET revoked=1 WHERE code=?", c.req.param("code"));
  return c.json({ ok: true });
});

app.get("/api/games", async (c) => {
  await requeueStale(ws(c));
  return c.json(await all(`SELECT ${GAME_COLS} FROM game_reports WHERE workspace_id=? ORDER BY created_at DESC LIMIT 100`, ws(c)));
});
// For the scheduled Claude task: how to write a breakdown, and the links waiting.
app.get("/api/games/guide", (c) => c.json({ guide: BREAKDOWN_GUIDE }));
app.get("/api/games/queue", async (c) => {
  await requeueStale(ws(c));
  const q = await all<{ id: string; url: string; note: string }>("SELECT id, url, note FROM game_reports WHERE workspace_id=? AND status='queued' ORDER BY created_at LIMIT 10", ws(c));
  return c.json(q.map((g) => ({ ...g, helperLinks: helperUrls(g.url) })));
});
app.get("/api/games/:id", async (c) => {
  const g = await get<{ report: string; prompt: string; roblox: string | null }>(`SELECT ${GAME_COLS}, report, prompt, roblox FROM game_reports WHERE id=? AND workspace_id=?`, c.req.param("id"), ws(c));
  if (!g) throw new HttpError(404, "Game breakdown not found.");
  return c.json({ ...g, roblox: robloxPromptOf(g.report, g.prompt), place: g.roblox ? JSON.parse(g.roblox) : null });
});
app.post("/api/games", async (c) => {
  const b = z.object({ url: z.string().trim().min(4, "Paste a link to a game").max(500), note: z.string().trim().max(300).default("") }).parse(await c.req.json());
  const url = parseGameUrl(b.url);
  if (!url) throw new HttpError(400, "That doesn't look like a link. Paste the game's page, e.g. from the App Store, Google Play, Steam or itch.io.");
  if (((await get<{ n: number }>("SELECT COUNT(*) AS n FROM game_reports WHERE workspace_id=? AND status IN ('queued','working')", ws(c)))?.n ?? 0) >= 20)
    throw new HttpError(429, "20 games are already waiting. Let Claude catch up first.");
  const id = newId("gm");
  await run("INSERT INTO game_reports (id, workspace_id, url, note, status, created_at) VALUES (?,?,?,?,'queued',?)", id, ws(c), url, b.note, now());
  return c.json({ id, url, status: "queued" });
});
// Claude takes a queued link, so two runs never work on the same one.
app.post("/api/games/:id/claim", async (c) => {
  const r = await run("UPDATE game_reports SET status='working', error=NULL, finished_at=? WHERE id=? AND workspace_id=? AND status='queued'", now(), c.req.param("id"), ws(c));
  if (!r.changes) throw new HttpError(409, "That link isn't waiting in the queue.");
  return c.json({ ok: true });
});
// Claude sends the finished breakdown (Markdown), or an error if it couldn't research the game.
app.post("/api/games/:id/result", async (c) => {
  const b = z.object({ report: z.string().trim().min(200, "The breakdown is too short").max(200_000).optional(), error: z.string().trim().max(500).optional() })
    .refine((x) => x.report || x.error, "Send report or error").parse(await c.req.json());
  const g = await get<{ url: string }>("SELECT url FROM game_reports WHERE id=? AND workspace_id=?", c.req.param("id"), ws(c));
  if (!g) throw new HttpError(404, "Game breakdown not found.");
  if (b.report) {
    const title = titleOf(b.report, g.url);
    await run("UPDATE game_reports SET status='done', title=?, report=?, prompt=?, error=NULL, finished_at=? WHERE id=?", title, b.report, buildPromptOf(b.report), now(), c.req.param("id"));
    await logActivity(ws(c), `Game breakdown ready: ${title}`);
  } else {
    await run("UPDATE game_reports SET status='failed', error=?, finished_at=? WHERE id=?", b.error!, now(), c.req.param("id"));
  }
  return c.json({ ok: true });
});
// The Roblox project this game is built in: paste its Roblox link once, and Push opens it in Studio.
app.put("/api/games/:id/roblox", async (c) => {
  const b = z.object({ link: z.string().trim().max(500) }).parse(await c.req.json());
  if (!(await get("SELECT 1 FROM game_reports WHERE id=? AND workspace_id=?", c.req.param("id"), ws(c)))) throw new HttpError(404, "Game breakdown not found.");
  if (!b.link) {
    await run("UPDATE game_reports SET roblox=NULL WHERE id=?", c.req.param("id"));
    return c.json({ place: null });
  }
  const p = parseRobloxLink(b.link);
  if (!p) throw new HttpError(400, "Paste your game's Roblox link, e.g. https://www.roblox.com/games/123456789/My-Game");
  if (!p.placeId) {
    try { p.placeId = await rootPlaceOf(p.universeId); } catch (e) { throw new HttpError(400, e instanceof Error ? e.message : "Couldn't look that experience up on Roblox."); }
  } else if (!p.universeId) {
    try { p.universeId = await universeOf(p.placeId); } catch (e) { throw new HttpError(400, e instanceof Error ? e.message : "Couldn't look that place up on Roblox."); }
  }
  await run("UPDATE game_reports SET roblox=? WHERE id=?", JSON.stringify(p), c.req.param("id"));
  return c.json({ place: p });
});
// A starter place file for a game with no Roblox project yet. Opening it starts the project in Studio.
app.get("/api/games/:id/starter.rbxlx", async (c) => {
  const g = await get<{ title: string; url: string; report: string; prompt: string }>("SELECT title, url, report, prompt FROM game_reports WHERE id=? AND workspace_id=? AND status='done'", c.req.param("id"), ws(c));
  if (!g) throw new HttpError(404, "Game breakdown not found.");
  const title = g.title || "Game";
  c.header("Content-Disposition", `attachment; filename="${placeFileName(title)}"`);
  c.header("Content-Type", "application/xml; charset=utf-8");
  return c.body(starterPlace(title, robloxPromptOf(g.report, g.prompt)));
});
app.post("/api/games/:id/retry", async (c) => {
  await run("UPDATE game_reports SET status='queued', error=NULL WHERE id=? AND workspace_id=? AND status='failed'", c.req.param("id"), ws(c));
  return c.json({ ok: true });
});
app.delete("/api/games/:id", async (c) => {
  await run("DELETE FROM game_reports WHERE id=? AND workspace_id=?", c.req.param("id"), ws(c));
  return c.json({ ok: true });
});

/* ---------------- Analytics ---------------- */
const tz = (c: Context) => Math.max(-840, Math.min(840, Number(c.req.query("tz") ?? 0) || 0));
app.get("/api/analytics", async (c) => {
  const days = [7, 30, 90].includes(Number(c.req.query("days"))) ? Number(c.req.query("days")) : 30;
  const brand = c.req.query("brand") || null;
  if (brand) await brandOf(c, brand);
  const a = await analytics(ws(c), brand, days, tz(c));
  const basic = basicInsights(a);
  const w = (await get<{ ai_enabled: number }>("SELECT ai_enabled FROM workspaces WHERE id=?", ws(c)))!;
  const smart = w.ai_enabled && c.req.query("explain") === "1" && a.kpis.posts.value > 0
    ? await explainAnalytics({ days: a.days, kpis: a.kpis, platforms: a.platforms, weekend: a.weekend, top: a.top.map((t) => ({ text: t.text, engagement: t.engagement, platforms: t.platforms })) })
    : null;
  return c.json({ ...a, explanation: smart ?? { ...basic, engine: "basic" } });
});
app.get("/api/best-times", async (c) => c.json(await bestTimes(ws(c), c.req.query("brand") || null, tz(c))));

/* ---------------- Activity & sample data ---------------- */
app.get("/api/activity", async (c) => c.json(await all("SELECT at, message FROM activity WHERE workspace_id=? ORDER BY id DESC LIMIT 30", ws(c))));
app.post("/api/demo", async (c) => {
  if (await get("SELECT 1 FROM brands WHERE workspace_id=? AND demo=1", ws(c))) throw new HttpError(409, "Sample data is already loaded.");
  await seedDemo(ws(c));
  return c.json({ ok: true });
});
app.delete("/api/demo", async (c) => { await clearDemo(ws(c)); return c.json({ ok: true }); });

/* ---------------- Pages ---------------- */
// Google Search Console: set GOOGLE_SITE_VERIFICATION in Cloudflare to the file name Google gives you (google1234abcd.html).
// Also accepts it without ".html", with quotes, or the file's whole text ("google-site-verification: google1234abcd.html").
const googleFile = () => {
  const m = /google[A-Za-z0-9_-]+/.exec((process.env.GOOGLE_SITE_VERIFICATION ?? "").replace(/google-site-verification:\s*/i, ""));
  return m ? m[0].replace(/_?html$/i, "") + ".html" : "";
};

// What the website's setup switches look like (the file name is public: Google reads it from the website)
app.get("/api/site-setup", (c) => c.json({ googleFile: googleFile() || null, googleRaw: (process.env.GOOGLE_SITE_VERIFICATION ?? "").length, tiktokUpload: process.env.TIKTOK_UPLOAD === "1", tiktokUploadRaw: process.env.TIKTOK_UPLOAD ?? null, resend: alertsOn() }));
app.all("/api/*", () => { throw new HttpError(404, "Not found."); });
app.get("/review/:token", serveFile("./public/review.html"));
// LiveHQ itself lives at /app; the agency website is the home page.
// The backend only loads for someone logged in; everyone else gets the login page first.
const appPage = serveFile("./public/app.html"), appJs = serveFile("./public/app.js");
app.get("/app", async (c, next) => {
  if (!(await sessionUser(c))) return c.redirect("/login" + (new URL(c.req.url).search ? "?next=" + encodeURIComponent("/app" + new URL(c.req.url).search) : ""));
  c.header("Cache-Control", "no-store");
  setCookie(c, "lhq_dev", "1", { sameSite: "Lax", secure: PROD, path: "/", maxAge: 400 * 86400 });
  return appPage(c, next);
});
app.get("/app.js", async (c, next) => ((await sessionUser(c)) ? appJs(c, next) : c.text("Please log in.", 401)));
app.get("/app/", (c) => c.redirect("/app"));
app.get("/login", async (c, next) => ((await sessionUser(c)) ? c.redirect("/app") : serveFile("./public/login.html")(c, next)));
app.get("/app.html", (c) => c.redirect("/app"));

export { googleFile, PROD };
