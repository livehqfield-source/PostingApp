import { Hono, type Context } from "hono";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { z } from "zod";
import { all, get, logActivity, newId, now, run, tx, type AccountRow, type PostRow, type TargetRow } from "./db.js";
import { hashPassword, verifyPassword, newToken, sha256, encrypt } from "./security.js";
import { PLATFORMS, PLATFORM_IDS, platform } from "./platforms/index.js";
import { claudeConfigured, draftPosts, explainAnalytics, basicDraft } from "./ai.js";
import { analytics, basicInsights, bestTimes } from "./analytics.js";
import { publishPost, startScheduler } from "./scheduler.js";
import { seedDemo, clearDemo } from "./demo.js";

type User = { id: string; workspace_id: string; email: string; name: string };
type Env = { Variables: { user: User } };
export const app = new Hono<Env>();
const PROD = process.env.NODE_ENV === "production";
const BASE_URL = (process.env.PUBLIC_URL ?? "").replace(/\/$/, "");
const SESSION_DAYS = 30;
const COLORS = ["#b5651d", "#1d4ed8", "#0f766e", "#c2410c", "#be185d", "#4d7c0f", "#334155"];

class HttpError extends Error { constructor(public status: 400 | 401 | 403 | 404 | 409 | 429, msg: string) { super(msg); } }
app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.message }, err.status);
  if (err instanceof z.ZodError) return c.json({ error: err.issues.map((i) => (i.path.length ? i.path.join(".") + ": " : "") + i.message).join("; ") }, 400);
  console.error(err);
  return c.json({ error: "Something went wrong on our side." }, 500);
});

app.use("*", async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "same-origin");
  c.header("X-Frame-Options", "DENY");
});

// CSRF guard: state-changing API calls must be JSON, which a cross-site form can't send.
app.use("/api/*", async (c, next) => {
  if (c.req.method !== "GET" && c.req.method !== "HEAD" && !(c.req.header("content-type") ?? "").includes("application/json"))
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
function startSession(c: Context, userId: string) {
  const token = newToken();
  run("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)", sha256(token), userId, new Date(Date.now() + SESSION_DAYS * 864e5).toISOString());
  setCookie(c, "lhq", token, { httpOnly: true, sameSite: "Lax", secure: PROD, path: "/", maxAge: SESSION_DAYS * 86400 });
}
const Signup = z.object({ name: z.string().trim().min(1).max(80), email: z.string().trim().toLowerCase().email(), password: z.string().min(8, "Password must be at least 8 characters").max(200), workspace: z.string().trim().max(80).optional() });
app.post("/api/auth/signup", async (c) => {
  const b = Signup.parse(await c.req.json());
  throttle("signup:" + (c.req.header("x-forwarded-for") ?? "local"));
  if (get("SELECT 1 FROM users WHERE email=?", b.email)) throw new HttpError(409, "An account with that email already exists. Log in instead.");
  const ws = newId("ws"), uid = newId("us"), t = now();
  tx(() => {
    run("INSERT INTO workspaces (id, name, created_at) VALUES (?,?,?)", ws, b.workspace || b.name + "'s workspace", t);
    run("INSERT INTO users (id, workspace_id, email, name, pw_hash, created_at) VALUES (?,?,?,?,?,?)", uid, ws, b.email, b.name, hashPassword(b.password), t);
  });
  startSession(c, uid);
  return c.json({ ok: true });
});
app.post("/api/auth/login", async (c) => {
  const b = z.object({ email: z.string().trim().toLowerCase(), password: z.string() }).parse(await c.req.json());
  throttle("login:" + b.email);
  const u = get<{ id: string; pw_hash: string }>("SELECT id, pw_hash FROM users WHERE email=?", b.email);
  if (!u || !verifyPassword(b.password, u.pw_hash)) throw new HttpError(401, "Wrong email or password.");
  attempts.delete("login:" + b.email);
  startSession(c, u.id);
  return c.json({ ok: true });
});
app.post("/api/auth/logout", async (c) => {
  const t = getCookie(c, "lhq");
  if (t) run("DELETE FROM sessions WHERE token_hash=?", sha256(t));
  deleteCookie(c, "lhq", { path: "/" });
  return c.json({ ok: true });
});

// Everything below /api except auth, health and review links needs a session.
app.use("/api/*", async (c, next) => {
  const p = c.req.path;
  if (p.startsWith("/api/auth/") || p.startsWith("/api/review/") || p === "/api/health") return next();
  const t = getCookie(c, "lhq");
  const u = t ? get<User>("SELECT u.id, u.workspace_id, u.email, u.name FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at > ?", sha256(t), now()) : undefined;
  if (!u) throw new HttpError(401, "Please log in.");
  c.set("user", u);
  await next();
});
const ws = (c: Context<Env>) => c.get("user").workspace_id;

app.get("/api/health", (c) => c.json({ ok: true }));
app.get("/api/me", (c) => {
  const u = c.get("user");
  const w = get<{ name: string; ai_enabled: number }>("SELECT name, ai_enabled FROM workspaces WHERE id=?", u.workspace_id)!;
  return c.json({
    user: { name: u.name, email: u.email },
    workspace: { name: w.name, aiEnabled: !!w.ai_enabled },
    ai: { claude: claudeConfigured() },
    platforms: PLATFORMS.map(({ adapter, ...p }) => p),
  });
});
app.patch("/api/settings", async (c) => {
  const b = z.object({ aiEnabled: z.boolean().optional(), workspaceName: z.string().trim().min(1).max(80).optional() }).parse(await c.req.json());
  if (b.aiEnabled !== undefined) run("UPDATE workspaces SET ai_enabled=? WHERE id=?", b.aiEnabled ? 1 : 0, ws(c));
  if (b.workspaceName) run("UPDATE workspaces SET name=? WHERE id=?", b.workspaceName, ws(c));
  return c.json({ ok: true });
});

/* ---------------- Brands ---------------- */
const brandOf = (c: Context<Env>, id: string) => {
  const b = get<{ id: string; name: string }>("SELECT id, name FROM brands WHERE id=? AND workspace_id=?", id, ws(c));
  if (!b) throw new HttpError(404, "Brand not found.");
  return b;
};
app.get("/api/brands", (c) => c.json(all("SELECT id, name, color, demo FROM brands WHERE workspace_id=? ORDER BY demo, created_at", ws(c))));
app.post("/api/brands", async (c) => {
  const b = z.object({ name: z.string().trim().min(1).max(80), color: z.string().regex(/^#[0-9a-f]{6}$/i).optional() }).parse(await c.req.json());
  const n = get<{ n: number }>("SELECT COUNT(*) AS n FROM brands WHERE workspace_id=?", ws(c))!.n;
  const id = newId("br");
  run("INSERT INTO brands (id, workspace_id, name, color, created_at) VALUES (?,?,?,?,?)", id, ws(c), b.name, b.color ?? COLORS[n % COLORS.length], now());
  logActivity(ws(c), `Added brand ${b.name}`);
  return c.json({ id });
});
app.patch("/api/brands/:id", async (c) => {
  brandOf(c, c.req.param("id"));
  const b = z.object({ name: z.string().trim().min(1).max(80).optional(), color: z.string().regex(/^#[0-9a-f]{6}$/i).optional() }).parse(await c.req.json());
  if (b.name) run("UPDATE brands SET name=? WHERE id=?", b.name, c.req.param("id"));
  if (b.color) run("UPDATE brands SET color=? WHERE id=?", b.color, c.req.param("id"));
  return c.json({ ok: true });
});
app.delete("/api/brands/:id", (c) => {
  const b = brandOf(c, c.req.param("id"));
  run("DELETE FROM brands WHERE id=?", b.id);
  logActivity(ws(c), `Deleted brand ${b.name}`);
  return c.json({ ok: true });
});

/* ---------------- Social accounts ---------------- */
app.get("/api/accounts", (c) => c.json(all("SELECT id, brand_id, platform, handle, status, last_error, demo, created_at FROM accounts WHERE workspace_id=? ORDER BY created_at", ws(c))));
app.post("/api/accounts", async (c) => {
  const b = z.object({ brandId: z.string(), platform: z.enum(PLATFORM_IDS as [string, ...string[]]), handle: z.string().trim().min(1).max(200), secret: z.string().min(1).max(500) }).parse(await c.req.json());
  brandOf(c, b.brandId);
  const info = platform(b.platform)!;
  if (!info.adapter) throw new HttpError(400, `${info.name} can't be connected yet. ${info.note}`);
  let handle: string;
  try { ({ handle } = await info.adapter.connect(b.handle, b.secret)); }
  catch { throw new HttpError(400, `${info.name} didn't accept those details. Check the handle and use an app password, not your main password.`); }
  const id = newId("ac");
  run("INSERT INTO accounts (id, workspace_id, brand_id, platform, handle, secret_enc, created_at) VALUES (?,?,?,?,?,?,?)", id, ws(c), b.brandId, b.platform, handle, encrypt(b.secret), now());
  logActivity(ws(c), `Connected ${info.name} account @${handle}`);
  return c.json({ id, handle });
});
app.delete("/api/accounts/:id", (c) => {
  const r = run("DELETE FROM accounts WHERE id=? AND workspace_id=?", c.req.param("id"), ws(c));
  if (!r.changes) throw new HttpError(404, "Account not found.");
  return c.json({ ok: true });
});

/* ---------------- Posts ---------------- */
const STATUSES = ["draft", "approval", "changes", "scheduled"] as const;
function postJson(p: PostRow) {
  const targets = all<TargetRow>("SELECT platform, status, url, error, likes, reposts, replies, quotes FROM post_targets WHERE post_id=?", p.id);
  return { id: p.id, brandId: p.brand_id, text: p.text, platforms: JSON.parse(p.platforms), scheduledAt: p.scheduled_at, status: p.status, note: p.note, demo: !!p.demo, publishedAt: p.published_at, targets };
}
const postOf = (c: Context<Env>, id: string) => {
  const p = get<PostRow>("SELECT * FROM posts WHERE id=? AND workspace_id=?", id, ws(c));
  if (!p) throw new HttpError(404, "Post not found.");
  return p;
};
const PostBody = z.object({
  brandId: z.string(), text: z.string().trim().min(1, "Write something first").max(63206),
  platforms: z.array(z.enum(PLATFORM_IDS as [string, ...string[]])).min(1, "Pick at least one platform"),
  scheduledAt: z.string().datetime({ offset: true }), status: z.enum(STATUSES).default("scheduled"),
});
const shorten = (s: string) => (s.length > 40 ? s.slice(0, 39) + "…" : s);

app.get("/api/posts", (c) => {
  const from = c.req.query("from") ?? new Date(0).toISOString(), to = c.req.query("to") ?? "9999";
  const brand = c.req.query("brand");
  const rows = all<PostRow>(`SELECT * FROM posts WHERE workspace_id=? AND scheduled_at >= ? AND scheduled_at < ? ${brand ? "AND brand_id=?" : ""} ORDER BY scheduled_at`, ...(brand ? [ws(c), from, to, brand] : [ws(c), from, to]));
  return c.json(rows.map(postJson));
});
app.post("/api/posts", async (c) => {
  const b = PostBody.parse(await c.req.json());
  brandOf(c, b.brandId);
  const id = newId("po"), t = now();
  run("INSERT INTO posts (id, workspace_id, brand_id, text, platforms, scheduled_at, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
    id, ws(c), b.brandId, b.text, JSON.stringify(b.platforms), new Date(b.scheduledAt).toISOString(), b.status, t, t);
  return c.json(postJson(postOf(c, id)));
});
app.patch("/api/posts/:id", async (c) => {
  const p = postOf(c, c.req.param("id"));
  if (["published", "publishing", "partial"].includes(p.status)) throw new HttpError(409, "This post has already gone out. Duplicate it to post again.");
  const b = PostBody.partial().parse(await c.req.json());
  if (b.brandId) brandOf(c, b.brandId);
  run("UPDATE posts SET brand_id=?, text=?, platforms=?, scheduled_at=?, status=?, note=CASE WHEN ?='changes' THEN note ELSE '' END, updated_at=? WHERE id=?",
    b.brandId ?? p.brand_id, b.text ?? p.text, b.platforms ? JSON.stringify(b.platforms) : p.platforms,
    b.scheduledAt ? new Date(b.scheduledAt).toISOString() : p.scheduled_at, b.status ?? (p.status === "failed" ? "scheduled" : p.status), b.status ?? p.status, now(), p.id);
  return c.json(postJson(postOf(c, p.id)));
});
app.delete("/api/posts/:id", (c) => {
  const p = postOf(c, c.req.param("id"));
  run("DELETE FROM posts WHERE id=?", p.id);
  return c.json({ ok: true });
});
app.post("/api/posts/:id/publish-now", async (c) => {
  const p = postOf(c, c.req.param("id"));
  if (p.demo) throw new HttpError(400, "Sample posts can't be published. Create your own post.");
  if (!["scheduled", "draft", "failed", "partial", "approval", "changes"].includes(p.status)) throw new HttpError(409, "This post is already published.");
  run("UPDATE posts SET status='scheduled' WHERE id=?", p.id);
  await publishPost({ ...p, status: "scheduled" });
  return c.json(postJson(postOf(c, p.id)));
});

/* ---------------- Approvals ---------------- */
const reviewUrl = (c: Context, token: string) => (BASE_URL || new URL(c.req.url).origin) + "/review/" + token;
app.post("/api/posts/:id/request-approval", (c) => {
  const p = postOf(c, c.req.param("id"));
  if (["published", "publishing", "partial"].includes(p.status)) throw new HttpError(409, "This post has already gone out.");
  const token = newToken();
  tx(() => {
    run("DELETE FROM reviews WHERE post_id=?", p.id);
    run("INSERT INTO reviews (token_hash, post_id, created_at, expires_at) VALUES (?,?,?,?)", sha256(token), p.id, now(), new Date(Date.now() + 30 * 864e5).toISOString());
    run("UPDATE posts SET status='approval', note='', updated_at=? WHERE id=?", now(), p.id);
  });
  logActivity(ws(c), `Sent "${shorten(p.text)}" for client approval`);
  return c.json({ url: reviewUrl(c, token) });
});
app.post("/api/posts/:id/approve", (c) => {
  const p = postOf(c, c.req.param("id"));
  run("UPDATE posts SET status='scheduled', note='', updated_at=? WHERE id=?", now(), p.id);
  run("DELETE FROM reviews WHERE post_id=?", p.id);
  logActivity(ws(c), `${c.get("user").name} approved "${shorten(p.text)}"`);
  return c.json(postJson(postOf(c, p.id)));
});
function reviewPost(token: string) {
  const r = get<PostRow & { brand_name: string; brand_color: string }>(
    "SELECT p.*, b.name AS brand_name, b.color AS brand_color FROM reviews r JOIN posts p ON p.id=r.post_id JOIN brands b ON b.id=p.brand_id WHERE r.token_hash=? AND r.expires_at > ?", sha256(token), now());
  if (!r) throw new HttpError(404, "This review link has expired or was replaced by a newer one.");
  return r;
}
app.get("/api/review/:token", (c) => {
  const p = reviewPost(c.req.param("token"));
  return c.json({ brand: p.brand_name, color: p.brand_color, text: p.text, platforms: JSON.parse(p.platforms), scheduledAt: p.scheduled_at, status: p.status, note: p.note });
});
app.post("/api/review/:token", async (c) => {
  const p = reviewPost(c.req.param("token"));
  const b = z.object({ action: z.enum(["approve", "changes"]), comment: z.string().trim().max(2000).default("") }).parse(await c.req.json());
  throttle("review:" + p.id);
  if (b.action === "changes" && !b.comment) throw new HttpError(400, "Tell the team what to change.");
  if (p.status !== "approval" && p.status !== "changes") throw new HttpError(409, "This post was already handled.");
  run("UPDATE posts SET status=?, note=?, updated_at=? WHERE id=?", b.action === "approve" ? "scheduled" : "changes", b.action === "approve" ? "" : b.comment, now(), p.id);
  logActivity(p.workspace_id, b.action === "approve" ? `Client approved "${shorten(p.text)}"${b.comment ? ": " + b.comment : ""}` : `Client asked for changes on "${shorten(p.text)}": ${b.comment}`);
  return c.json({ ok: true });
});

/* ---------------- AI (optional) ---------------- */
function aiOn(c: Context<Env>) {
  const w = get<{ ai_enabled: number }>("SELECT ai_enabled FROM workspaces WHERE id=?", ws(c))!;
  if (!w.ai_enabled) throw new HttpError(403, "AI features are turned off for this workspace. Turn them on in Settings.");
}
app.post("/api/ai/drafts", async (c) => {
  aiOn(c);
  const b = z.object({ source: z.string().trim().min(10, "Paste a bit more source content").max(20000), platforms: z.array(z.enum(PLATFORM_IDS as [string, ...string[]])).min(1).max(9), tone: z.enum(["Friendly", "Professional", "Playful"]).default("Friendly"), brandId: z.string() }).parse(await c.req.json());
  const brand = brandOf(c, b.brandId);
  return c.json(await draftPosts({ source: b.source, platforms: b.platforms, tone: b.tone, brand: brand.name }));
});
app.post("/api/ai/variant", async (c) => {
  aiOn(c);
  const b = z.object({ source: z.string().min(1).max(20000), platform: z.enum(PLATFORM_IDS as [string, ...string[]]), tone: z.enum(["Friendly", "Professional", "Playful"]), variant: z.number().int().min(0).max(50), brandId: z.string() }).parse(await c.req.json());
  const brand = brandOf(c, b.brandId);
  if (claudeConfigured()) {
    const r = await draftPosts({ source: b.source + `\n\n(Write a different angle than usual: variation ${b.variant}.)`, platforms: [b.platform], tone: b.tone, brand: brand.name });
    return c.json({ text: r.drafts[0].text, engine: r.engine });
  }
  return c.json({ text: basicDraft(b.source, b.platform, b.tone, b.variant), engine: "basic" });
});

/* ---------------- Analytics ---------------- */
const tz = (c: Context) => Math.max(-840, Math.min(840, Number(c.req.query("tz") ?? 0) || 0));
app.get("/api/analytics", async (c) => {
  const days = [7, 30, 90].includes(Number(c.req.query("days"))) ? Number(c.req.query("days")) : 30;
  const brand = c.req.query("brand") || null;
  if (brand) brandOf(c, brand);
  const a = analytics(ws(c), brand, days, tz(c));
  const basic = basicInsights(a);
  const w = get<{ ai_enabled: number }>("SELECT ai_enabled FROM workspaces WHERE id=?", ws(c))!;
  const smart = w.ai_enabled && c.req.query("explain") === "1" && a.kpis.posts.value > 0
    ? await explainAnalytics({ days: a.days, kpis: a.kpis, platforms: a.platforms, weekend: a.weekend, top: a.top.map((t) => ({ text: t.text, engagement: t.engagement, platforms: t.platforms })) })
    : null;
  return c.json({ ...a, explanation: smart ?? { ...basic, engine: "basic" } });
});
app.get("/api/best-times", (c) => c.json(bestTimes(ws(c), c.req.query("brand") || null, tz(c))));

/* ---------------- Activity & sample data ---------------- */
app.get("/api/activity", (c) => c.json(all("SELECT at, message FROM activity WHERE workspace_id=? ORDER BY id DESC LIMIT 30", ws(c))));
app.post("/api/demo", (c) => {
  if (get("SELECT 1 FROM brands WHERE workspace_id=? AND demo=1", ws(c))) throw new HttpError(409, "Sample data is already loaded.");
  seedDemo(ws(c));
  return c.json({ ok: true });
});
app.delete("/api/demo", (c) => { clearDemo(ws(c)); return c.json({ ok: true }); });

/* ---------------- Pages ---------------- */
app.all("/api/*", () => { throw new HttpError(404, "Not found."); });
app.get("/review/:token", serveStatic({ path: "./public/review.html" }));
app.use("/*", serveStatic({ root: "./public" }));
app.get("*", serveStatic({ path: "./public/index.html" }));

if (process.env.LIVEHQ_NO_LISTEN !== "1") {
  const port = Number(process.env.PORT ?? 3000);
  serve({ fetch: app.fetch, port }, () => console.log(`LiveHQ running on http://localhost:${port}`));
  startScheduler();
}
