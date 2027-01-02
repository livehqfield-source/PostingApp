// Beta programme for HQ Live's products (public/beta): signup per product, a tester code, and feedback chats.
// Check-ins go out on separate days after signup (day 1, day 3, day 7), each with its own questions, so testers
// are never asked everything at once. Multi-chat keeps its own signup (src/multichat.ts), but its testers get
// the same check-ins and use the same feedback page with their MC- code.
//
// Access: Stockly, Ringza and Slotza are open to anyone who makes an account, so testers are in straight away.
// TikTok games and overlays cost money, so those testers wait until the owner presses "Let in" in the backend:
// games get 30 days of access, overlays an all-themes key (both can be taken back).
import { Hono, type Context } from "hono";
import { z } from "zod";
import { all, get, newId, run } from "./db.js";
import { newToken, clientIp } from "./security.js";

export const BETA_SCHEMA = [
  "CREATE TABLE IF NOT EXISTS beta_testers (id TEXT PRIMARY KEY, product TEXT NOT NULL, name TEXT NOT NULL, handle TEXT NOT NULL DEFAULT '', contact TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', code TEXT UNIQUE NOT NULL, status TEXT NOT NULL, grant_code TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS beta_checkins (tester_id TEXT NOT NULL, day INTEGER NOT NULL, channel TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL, PRIMARY KEY (tester_id, day))",
  // Who agreed to hear about launches after the beta, when, and the exact words they agreed to (proof of consent)
  "CREATE TABLE IF NOT EXISTS beta_consent (contact TEXT NOT NULL, product TEXT NOT NULL, agreed INTEGER NOT NULL, wording TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (contact, product))",
  "CREATE TABLE IF NOT EXISTS beta_feedback (id TEXT PRIMARY KEY, tester_id TEXT NOT NULL, product TEXT NOT NULL, day INTEGER NOT NULL, answers TEXT NOT NULL, created_at TEXT NOT NULL)",
].join(";\n") + ";";

/** Beta day: everyone who signs up gets in (no spot limit). */
export const BETA_DAY = "2027-01-04";
/** The beta week ends at the end of Sunday 10 January, South African time. Games and overlay access from the beta pages stops then. */
export const BETA_END = "2027-01-10T22:00:00.000Z";
export const betaOver = (at = Date.now()) => at >= Date.parse(BETA_END);
export const PRODUCTS: Record<string, { name: string; open: boolean; app: string }> = {
  stockly: { name: "Stockly", open: true, app: "/apps/stockly/" },
  ringza: { name: "Ringza", open: true, app: "/apps/ringza/" },
  slotza: { name: "Slotza", open: true, app: "/apps/slotza/" },
  games: { name: "TikTok LIVE games", open: false, app: "/hub/#games" },
  overlays: { name: "Overlays", open: false, app: "/hub/#overlays" },
};
/** Each check-in's day after signup and its two questions. */
export const CHECKINS: { day: number; title: string; q: [string, string] }[] = [
  { day: 1, title: "First impressions", q: ["What did you try first, and did it work?", "Was anything confusing or broken?"] },
  { day: 3, title: "Day 3", q: ["What did you expect to find that isn't there?", "What would make you use it every day?"] },
  { day: 7, title: "One week in", q: ["From 0 to 10, how likely are you to recommend it to a friend?", "If we could improve one thing first, what should it be?"] },
];

class BetaError extends Error { constructor(public status: 400 | 403 | 404 | 409 | 429, msg: string) { super(msg); } }
const onError = (err: Error, c: Context) => {
  if (err instanceof BetaError) return c.json({ error: err.message }, err.status);
  if (err instanceof z.ZodError) return c.json({ error: err.issues.map((i) => i.message).join(" ") }, 400);
  if (err instanceof SyntaxError) return c.json({ error: "Send JSON." }, 400);
  console.error(err);
  return c.json({ error: "Something went wrong on our side. Try again." }, 500);
};
const now = () => new Date().toISOString();
const tries = new Map<string, { n: number; at: number }>();
function limit(key: string, max: number, minutes: number, msg: string) {
  const t = tries.get(key);
  if (t && Date.now() - t.at < minutes * 60_000) { if (t.n >= max) throw new BetaError(429, msg); t.n++; }
  else { if (tries.size > 5000) tries.clear(); tries.set(key, { n: 1, at: Date.now() }); }
}
const plain = (max: number) => z.string().trim().max(max).refine((v) => !/[<>]/.test(v), "Please use plain text.");
const cleanCode = (s: string) => s.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 20);
const newCode = (p: string) => p + newToken().replace(/[^A-Za-z0-9]/g, "").slice(0, 8).toUpperCase();
const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());

/** The check-in that is due for someone who signed up at `created` (the latest one reached), or none. */
export function dueCheckin(created: string, at = Date.now()) {
  const days = (at - Date.parse(created)) / 864e5;
  return [...CHECKINS].reverse().find((c) => days >= c.day);
}

type Tester = { id: string; product: string; name: string; contact: string; code: string; created_at: string };
/** A tester from either programme, by their code (BT- here, MC- for Multi-chat). */
async function testerByCode(code: string): Promise<Tester | undefined> {
  const c = cleanCode(code);
  if (!c) return undefined;
  return (await get<Tester>("SELECT id, product, name, contact, code, created_at FROM beta_testers WHERE code=? AND status<>'revoked'", c))
    ?? (await get<Tester>("SELECT id, 'multichat' AS product, name, contact, code, created_at FROM mc_testers WHERE code=? AND revoked=0 AND waitlist=0", c));
}

/* ---------- Public ---------- */
export const betaPublic = new Hono();
betaPublic.onError(onError);

betaPublic.get("/spots", async (c) => {
  c.header("Cache-Control", "no-store");
  return c.json({ betaDay: BETA_DAY });
});

betaPublic.post("/join", async (c) => {
  const b = z.object({
    product: z.enum(Object.keys(PRODUCTS) as [string, ...string[]], { message: "Pick a product." }),
    name: plain(60).pipe(z.string().min(1, "Add your name.")),
    handle: plain(80).default(""),
    contact: plain(120).pipe(z.string().min(3, "Add a WhatsApp number or email so we can reach you.")),
    note: plain(400).default(""),
    website: z.string().max(0, "Leave that field empty.").default(""), // honeypot
  }).parse(await c.req.json());
  if (b.product === "games" && !b.handle.replace(/^@/, "")) throw new BetaError(400, "Add your TikTok username, so we can switch the games on for you.");
  limit("beta:" + clientIp(c), 6, 60, "You've signed up a few times already. WhatsApp +27 67 407 2899 if something went wrong.");
  const dupe = await get<{ code: string; status: string }>("SELECT code, status FROM beta_testers WHERE product=? AND lower(contact)=lower(?) AND status<>'revoked'", b.product, b.contact);
  const p = PRODUCTS[b.product];
  if (dupe) return c.json({ ok: true, again: true, status: dupe.status, code: dupe.code, app: p.app });
  const status = p.open ? "in" : "pending";
  const code = newCode("BT-");
  await run("INSERT INTO beta_testers (id, product, name, handle, contact, note, code, status, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
    newId("bt"), b.product, b.name, b.handle.replace(/^@/, ""), b.contact, b.note, code, status, now());
  return c.json({ ok: true, status, code, app: p.app });
});

/* ---------- Consent to hear from us after the beta ---------- */
/** The tick box's words, exactly as the pages show them. */
export const newsWording = (productName: string) => `Email me when ${productName} launches, and about other HQ Live products. Unsubscribe any time.`;
/** Save the tick box. A yes is never turned back into a no by a later sign-up without the tick. */
export async function recordConsent(contact: string, product: string, agreed: boolean, wording?: string) {
  const name = product === "multichat" ? "Multi-chat" : PRODUCTS[product]?.name ?? product;
  await run("INSERT INTO beta_consent (contact, product, agreed, wording, at) VALUES (?,?,?,?,?) ON CONFLICT(contact, product) DO UPDATE SET agreed=1, wording=excluded.wording, at=excluded.at WHERE excluded.agreed=1 AND beta_consent.agreed=0",
    contact.trim().toLowerCase(), product, agreed ? 1 : 0, wording ?? newsWording(name), now());
}

/* ---------- Beta pages (/beta/<product>/): an email is all it takes ---------- */
const OVERLAY_ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newOverlayKey = () => "HQ-" + Array.from(crypto.getRandomValues(new Uint8Array(8)), (x) => OVERLAY_ABC[x % OVERLAY_ABC.length]).join("").replace(/(.{4})/, "$1-");
/** Switch TikTok LIVE games on for a username until `until`. */
async function grantGames(user: string, name: string, email: string, until: string) {
  await run("INSERT INTO tiktok_streamers (username, name, email, plan, expires_at, created_at) VALUES (?,?,?,?,?,?) ON CONFLICT(username) DO UPDATE SET plan='beta', expires_at=MAX(tiktok_streamers.expires_at, excluded.expires_at), games=NULL",
    user, name, email, "beta", until, now());
}
type Row = { id: string; product: string; name: string; handle: string; contact: string; code: string; status: string; grant_code: string; created_at: string };
/** What a tester's beta page shows once they're in. */
async function accessView(code: string) {
  const c = cleanCode(code);
  const t = c ? await get<Row>("SELECT id, product, name, handle, contact, code, status, grant_code, created_at FROM beta_testers WHERE code=? AND status<>'revoked'", c) : undefined;
  if (t) return { product: t.product, code: t.code, app: PRODUCTS[t.product]?.app ?? "/beta/", status: t.status, grant: t.grant_code, needsTikTok: t.product === "games" && !t.handle, endsAt: BETA_END, over: betaOver() };
  const m = c ? await get<{ code: string }>("SELECT code FROM mc_testers WHERE code=? AND revoked=0 AND waitlist=0", c) : undefined;
  if (m) return { product: "multichat", code: m.code, app: "/plugins/multichat/", status: "in", grant: "", needsTikTok: false, endsAt: BETA_END, over: betaOver() };
  return undefined;
}
betaPublic.post("/access", async (c) => {
  const b = z.object({
    product: z.enum(["multichat", ...Object.keys(PRODUCTS)] as [string, ...string[]], { message: "Pick a product." }),
    email: z.string().trim().toLowerCase().max(120).refine(isEmail, "Enter your email address."),
    news: z.boolean().default(false),
    website: z.string().max(0, "Leave that field empty.").default(""), // honeypot
  }).parse(await c.req.json());
  if (betaOver()) throw new BetaError(403, "The beta week has ended. Thanks for your interest: WhatsApp +27 67 407 2899 and we'll tell you when it opens.");
  limit("access:" + clientIp(c), 10, 60, "You've signed up a few times already. WhatsApp +27 67 407 2899 if something went wrong.");
  const name = b.email.split("@")[0].slice(0, 60);
  if (b.product === "multichat") {
    const d = await get<{ id: string; code: string | null }>("SELECT id, code FROM mc_testers WHERE lower(contact)=? AND revoked=0", b.email);
    let code = d?.code ?? "";
    if (d && !code) { code = newCode("MC-"); await run("UPDATE mc_testers SET code=?, waitlist=0 WHERE id=?", code, d.id); }
    if (!d) { code = newCode("MC-"); await run("INSERT INTO mc_testers (id, name, handle, platforms, contact, note, code, waitlist, created_at) VALUES (?,?,?,?,?,?,?,0,?)", newId("mct"), name, "", "", b.email, "beta page", code, now()); }
    await recordConsent(b.email, "multichat", b.news);
    return c.json({ ok: true, again: !!d, ...(await accessView(code))! });
  }
  const d = await get<Row>("SELECT id, product, name, handle, contact, code, status, grant_code, created_at FROM beta_testers WHERE product=? AND lower(contact)=? AND status<>'revoked'", b.product, b.email);
  let code = d?.code ?? "";
  if (!d) {
    code = newCode("BT-");
    await run("INSERT INTO beta_testers (id, product, name, handle, contact, note, code, status, created_at) VALUES (?,?,?,?,?,?,?,?,?)", newId("bt"), b.product, name, "", b.email, "beta page", code, "in", now());
  } else if (d.status !== "in") {
    await run("UPDATE beta_testers SET status='in', created_at=? WHERE id=?", now(), d.id);
  }
  await recordConsent(b.email, b.product, b.news);
  // Overlays: an all-themes key straight away, taken back when the week ends
  if (b.product === "overlays" && !d?.grant_code) {
    const key = newOverlayKey();
    await run("INSERT INTO overlay_keys (code, theme, buyer, created_at) VALUES (?,?,?,?)", key, "*", "beta week: " + b.email, now());
    await run("UPDATE beta_testers SET grant_code=? WHERE code=?", key, code);
  }
  return c.json({ ok: true, again: !!d, ...(await accessView(code))! });
});
betaPublic.get("/access/:code", async (c) => {
  c.header("Cache-Control", "no-store");
  const v = await accessView(c.req.param("code"));
  if (!v) throw new BetaError(404, "We couldn't find that beta access. Enter your email again.");
  return c.json(v);
});
/** Games: the TikTok username the games switch on for, until the week ends. */
betaPublic.post("/access/:code/tiktok", async (c) => {
  const b = z.object({ handle: plain(40).pipe(z.string().regex(/^@?[A-Za-z0-9._]{2,24}$/, "That doesn't look like a TikTok username.")) }).parse(await c.req.json());
  const t = await get<Row>("SELECT id, product, name, handle, contact, code, status, grant_code, created_at FROM beta_testers WHERE code=? AND status='in' AND product='games'", cleanCode(c.req.param("code")));
  if (!t) throw new BetaError(404, "We couldn't find that beta access. Enter your email again.");
  if (t.handle) throw new BetaError(409, "The games are already switched on for @" + t.handle + ". WhatsApp us to change it.");
  if (betaOver()) throw new BetaError(403, "The beta week has ended.");
  const user = b.handle.replace(/^@/, "").toLowerCase();
  const taken = await get("SELECT 1 FROM tiktok_streamers WHERE username=? AND plan<>'beta' AND expires_at > ?", user, now());
  if (!taken) await grantGames(user, t.name, t.contact, BETA_END);
  await run("UPDATE beta_testers SET handle=?, grant_code=? WHERE id=?", user, "@" + user + " until " + BETA_END.slice(0, 10), t.id);
  return c.json({ ok: true, ...(await accessView(t.code))! });
});
/** After the beta week: overlay keys handed out by the beta pages stop working. */
export async function betaExpire() {
  if (betaOver()) await run("UPDATE overlay_keys SET revoked=1 WHERE buyer LIKE 'beta week: %' AND revoked=0");
}

/** The feedback chat: who you are, which check-in is due, and what you've answered. */
betaPublic.get("/feedback/:code", async (c) => {
  c.header("Cache-Control", "no-store");
  const t = await testerByCode(c.req.param("code"));
  if (!t) throw new BetaError(404, "We couldn't find that tester code. Check the link, or WhatsApp us on 067 407 2899.");
  const answered = (await all<{ day: number }>("SELECT day FROM beta_feedback WHERE tester_id=?", t.id)).map((r) => r.day);
  const due = dueCheckin(t.created_at);
  const name = t.product === "multichat" ? "Multi-chat" : PRODUCTS[t.product]?.name ?? t.product;
  return c.json({ name: t.name.split(" ")[0], product: name, checkins: CHECKINS, answered, due: due?.day ?? null, signedUp: t.created_at });
});

betaPublic.post("/feedback/:code", async (c) => {
  const t = await testerByCode(c.req.param("code"));
  if (!t) throw new BetaError(404, "We couldn't find that tester code.");
  limit("fb:" + t.id, 10, 60, "That's a lot of feedback at once. Thank you! Try again in a while.");
  const b = z.object({
    day: z.number().int().refine((d) => CHECKINS.some((x) => x.day === d), "Unknown check-in."),
    answers: z.array(plain(1500)).length(2),
    extra: plain(1500).default(""),
  }).parse(await c.req.json());
  if (!b.answers.some((a) => a.length)) throw new BetaError(400, "Write at least one answer.");
  await run("INSERT INTO beta_feedback (id, tester_id, product, day, answers, created_at) VALUES (?,?,?,?,?,?)",
    newId("bf"), t.id, t.product, b.day, JSON.stringify({ a: b.answers, extra: b.extra }), now());
  await run("INSERT INTO beta_checkins (tester_id, day, channel, done, at) VALUES (?,?,?,1,?) ON CONFLICT(tester_id, day) DO UPDATE SET done=1", t.id, b.day, "answered", now());
  return c.json({ ok: true });
});

/* ---------- Scheduled: work out whose check-ins are due ---------- */
/** Marks due check-ins. Email contacts get the link by email when `mail` can send; everyone else shows in the
 *  backend's "Check-ins to send" list with a WhatsApp link. At most `max` emails a run (Cloudflare's call limit). */
export async function betaCheckins(mail: ((to: string, subject: string, html: string, text: string) => Promise<void>) | null, base: string, max = 3) {
  const since = new Date(Date.now() - 10 * 864e5).toISOString();
  const testers = await all<Tester>(
    "SELECT id, product, name, contact, code, created_at FROM beta_testers WHERE status='in' AND created_at > ? UNION ALL SELECT id, 'multichat', name, contact, code, created_at FROM mc_testers WHERE revoked=0 AND waitlist=0 AND code IS NOT NULL AND created_at > ?", since, since);
  let sent = 0;
  for (const t of testers) {
    const due = dueCheckin(t.created_at);
    if (!due || Date.now() - Date.parse(t.created_at) > (due.day + 2) * 864e5) continue; // only in the 2 days after it falls due
    if (await get("SELECT 1 FROM beta_checkins WHERE tester_id=? AND day=?", t.id, due.day)) continue;
    let channel = "whatsapp";
    if (mail && isEmail(t.contact) && sent < max) {
      const link = `${base}/beta/feedback/?c=${encodeURIComponent(t.code)}`;
      const product = t.product === "multichat" ? "Multi-chat" : PRODUCTS[t.product]?.name ?? t.product;
      try {
        sent++;
        await mail(t.contact, `${product} beta: ${due.title.toLowerCase()}, two quick questions`,
          `<p>Hi ${t.name.split(" ")[0].replace(/[<>&]/g, "")},</p><p>Thanks for testing ${product}. Two quick questions, about a minute: <a href="${link}">answer here</a>.</p><p>HQ Live</p>`,
          `Hi ${t.name.split(" ")[0]},\n\nThanks for testing ${product}. Two quick questions, about a minute: ${link}\n\nHQ Live`);
        channel = "email";
      } catch (e) { console.error("beta check-in email failed", e); }
    }
    await run("INSERT INTO beta_checkins (tester_id, day, channel, done, at) VALUES (?,?,?,?,?) ON CONFLICT(tester_id, day) DO NOTHING", t.id, due.day, channel, channel === "email" ? 1 : 0, now());
  }
}

/* ---------- Owner (needs the backend login) ---------- */
export const betaOwner = new Hono();
betaOwner.onError(onError);
betaOwner.get("/", async (c) => {
  const testers = await all("SELECT id, product, name, handle, contact, note, code, status, grant_code, created_at, (SELECT COUNT(*) FROM beta_feedback f WHERE f.tester_id=beta_testers.id) AS feedback, COALESCE((SELECT agreed FROM beta_consent k WHERE k.contact=lower(beta_testers.contact) AND k.product=beta_testers.product), 0) AS news FROM beta_testers ORDER BY created_at DESC");
  const checkins = await all(
    "SELECT k.tester_id, k.day, k.at, COALESCE(t.name, m.name) AS name, COALESCE(t.contact, m.contact) AS contact, COALESCE(t.code, m.code) AS code, COALESCE(t.product, 'multichat') AS product FROM beta_checkins k LEFT JOIN beta_testers t ON t.id=k.tester_id LEFT JOIN mc_testers m ON m.id=k.tester_id WHERE k.done=0 AND k.channel='whatsapp' ORDER BY k.at");
  const feedback = await all(
    "SELECT f.id, f.product, f.day, f.answers, f.created_at, COALESCE(t.name, m.name) AS name FROM beta_feedback f LEFT JOIN beta_testers t ON t.id=f.tester_id LEFT JOIN mc_testers m ON m.id=f.tester_id ORDER BY f.created_at DESC LIMIT 60");
  const last = await meta("beta_sheet_last");
  const sheet = { url: await meta("beta_sheet_url"), token: await sheetToken(), last: last ? JSON.parse(last) : null };
  return c.json({ betaDay: BETA_DAY, products: PRODUCTS, checkinDays: CHECKINS, testers, checkins, feedback, sheet });
});
/** The owner's way in to a beta page while logged in to the backend: no email, and not added to the
 *  tester list or the Google Sheet. Overlays get a lasting all-themes key; Multi-chat a lasting code. */
async function ownerOnce(key: string, make: () => Promise<string>) {
  let v = await meta(key);
  if (!v) { v = await make(); await setMeta(key, v); }
  return v;
}
betaOwner.get("/preview/:product", async (c) => {
  c.header("Cache-Control", "no-store");
  const product = c.req.param("product");
  const base = { product, code: "OWNER", status: "in", owner: true, needsTikTok: false, endsAt: BETA_END, over: betaOver() };
  if (product === "multichat") return c.json({ ...base, code: await ownerOnce("mc_owner_code", async () => newCode("MC-")), app: "/plugins/multichat/", grant: "" });
  const p = PRODUCTS[product];
  if (!p) throw new BetaError(404, "No such beta.");
  let grant = "";
  if (product === "overlays") grant = await ownerOnce("beta_owner_overlay_key", async () => {
    const k = newOverlayKey();
    await run("INSERT INTO overlay_keys (code, theme, buyer, created_at) VALUES (?,?,?,?)", k, "*", "owner preview", now());
    return k;
  });
  if (product === "games") grant = await meta("beta_owner_games");
  return c.json({ ...base, app: p.app, grant, needsTikTok: product === "games" && !grant });
});
/** Games for the owner: switch them on for their TikTok username until the beta week ends. */
betaOwner.post("/preview/games/tiktok", async (c) => {
  const b = z.object({ handle: plain(40).pipe(z.string().regex(/^@?[A-Za-z0-9._]{2,24}$/, "That doesn't look like a TikTok username.")) }).parse(await c.req.json());
  const user = b.handle.replace(/^@/, "").toLowerCase();
  const taken = await get("SELECT 1 FROM tiktok_streamers WHERE username=? AND plan<>'beta' AND expires_at > ?", user, now());
  if (!taken) await grantGames(user, "Owner", "", BETA_END);
  const grant = "@" + user + " until " + BETA_END.slice(0, 10);
  await setMeta("beta_owner_games", grant);
  return c.json({ product: "games", code: "OWNER", status: "in", owner: true, app: PRODUCTS.games.app, grant, needsTikTok: false, endsAt: BETA_END, over: betaOver() });
});

/** Every tester's email (or WhatsApp), with who agreed to hear about launches: a header row, then one row per tester. */
async function testerRows(): Promise<string[][]> {
  const rows = await all<Record<string, string | number | null>>(
    "SELECT t.contact, t.product, t.name, t.status, t.created_at, k.agreed, k.at AS agreed_at FROM beta_testers t LEFT JOIN beta_consent k ON k.contact=lower(t.contact) AND k.product=t.product " +
    "UNION ALL SELECT m.contact, 'multichat', m.name, CASE WHEN m.revoked=1 THEN 'revoked' WHEN m.waitlist=1 THEN 'waitlist' ELSE 'in' END, m.created_at, k.agreed, k.at FROM mc_testers m LEFT JOIN beta_consent k ON k.contact=lower(m.contact) AND k.product='multichat' " +
    "ORDER BY 5 DESC");
  const name = (p: string) => (p === "multichat" ? "Multi-chat" : PRODUCTS[p]?.name ?? p);
  // A leading = + - @ would run as a formula in Excel or Sheets: keep it as text
  const safe = (v: unknown) => { const s = String(v ?? ""); return /^[=+\-@\t\r]/.test(s) ? "'" + s : s; };
  return [["Email or contact", "Product", "Name", "Agreed to launch news", "Agreed at", "Status", "Signed up"]]
    .concat(rows.map((r) => [r.contact, name(String(r.product)), r.name, r.agreed ? "yes" : "no", r.agreed ? r.agreed_at : "", r.status, String(r.created_at ?? "").slice(0, 10)].map(safe)));
}
betaOwner.get("/export.csv", async (c) => {
  const cell = (s: string) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lines = (await testerRows()).map((r) => r.map(cell).join(","));
  c.header("Content-Type", "text/csv; charset=utf-8");
  c.header("Content-Disposition", `attachment; filename="hq-live-beta-testers-${now().slice(0, 10)}.csv"`);
  c.header("Cache-Control", "no-store");
  return c.body("\ufeff" + lines.join("\r\n") + "\r\n");
});

/* ---------- Google Sheet copy: an Apps Script in the owner's own sheet; we send it the whole list ---------- */
const meta = async (k: string) => (await get<{ value: string }>("SELECT value FROM meta WHERE key=?", k))?.value ?? "";
const setMeta = (k: string, v: string) => run("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", k, v);
const SHEET_URL = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}\/exec$/;
/** The secret the owner's script checks, so only this site can write to the sheet. */
async function sheetToken() {
  let t = await meta("beta_sheet_token");
  if (!t) { t = newToken().replace(/[^A-Za-z0-9]/g, "").slice(0, 32); await setMeta("beta_sheet_token", t); }
  return t;
}
/** Send the list to the owner's Google Sheet. Skips when nothing changed since the last good send, unless forced. */
export async function betaSheetSync(force = false): Promise<{ ok: boolean; skipped?: boolean; error?: string; rows?: number }> {
  const url = await meta("beta_sheet_url");
  if (!url) return { ok: false, error: "No Google Sheet connected." };
  const rows = await testerRows();
  const sum = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(rows)));
  const hash = Array.from(new Uint8Array(sum), (x) => x.toString(16).padStart(2, "0")).join("");
  if (!force && hash === (await meta("beta_sheet_hash"))) return { ok: true, skipped: true };
  let res: { ok: boolean; error?: string; rows?: number };
  try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "text/plain" }, body: JSON.stringify({ token: await sheetToken(), rows }), redirect: "follow", signal: AbortSignal.timeout(15000) });
    const text = (await r.text()).trim();
    res = r.ok && text === "ok" ? { ok: true, rows: rows.length - 1 } : { ok: false, error: text === "no" ? "The sheet's script has a different secret code. Copy the script again." : `Google answered ${r.status}. Check the script is deployed as a web app for Anyone.` };
  } catch (e) { res = { ok: false, error: "Couldn't reach the Google Sheet: " + (e as Error).message }; }
  await setMeta("beta_sheet_last", JSON.stringify({ at: now(), ...res }));
  if (res.ok) await setMeta("beta_sheet_hash", hash);
  return res;
}
betaOwner.post("/sheet", async (c) => {
  const b = z.object({ url: z.string().trim().max(300) }).parse(await c.req.json());
  if (b.url && !SHEET_URL.test(b.url)) throw new BetaError(400, "Paste the web app link from Apps Script: it starts with https://script.google.com/macros/s/ and ends with /exec.");
  await setMeta("beta_sheet_url", b.url);
  await setMeta("beta_sheet_hash", "");
  return c.json(b.url ? await betaSheetSync(true) : { ok: true });
});
betaOwner.post("/sheet/sync", async (c) => c.json(await betaSheetSync(true)));

betaOwner.post("/checkins/:id/:day/done", async (c) => {
  await run("UPDATE beta_checkins SET done=1 WHERE tester_id=? AND day=?", c.req.param("id"), Number(c.req.param("day")));
  return c.json({ ok: true });
});
betaOwner.post("/:id/revoke", async (c) => {
  const t = await get<{ product: string; handle: string; grant_code: string }>("SELECT product, handle, grant_code FROM beta_testers WHERE id=?", c.req.param("id"));
  if (!t) throw new BetaError(404, "Tester not found.");
  if (t.product === "overlays" && t.grant_code) await run("UPDATE overlay_keys SET revoked=1 WHERE code=?", t.grant_code);
  if (t.product === "games" && t.handle) await run("UPDATE tiktok_streamers SET expires_at=? WHERE username=? AND plan='beta'", now(), t.handle.toLowerCase());
  await run("UPDATE beta_testers SET status='revoked' WHERE id=?", c.req.param("id"));
  return c.json({ ok: true });
});
/** Let a tester in. Games: 30 days on their TikTok username. Overlays: an all-themes key to send them. */
betaOwner.post("/:id/accept", async (c) => {
  const t = await get<{ product: string; name: string; handle: string; contact: string; grant_code: string }>("SELECT product, name, handle, contact, grant_code FROM beta_testers WHERE id=?", c.req.param("id"));
  if (!t) throw new BetaError(404, "Tester not found.");
  let grant = t.grant_code;
  if (t.product === "games") {
    const user = t.handle.replace(/^@/, "").toLowerCase();
    if (!user) throw new BetaError(400, "This tester didn't give a TikTok username. Ask them for it first.");
    const until = new Date(Date.now() + 30 * 864e5).toISOString();
    await grantGames(user, t.name, isEmail(t.contact) ? t.contact : "", until);
    grant = "@" + user + " until " + until.slice(0, 10);
  } else if (t.product === "overlays" && !grant) {
    grant = newOverlayKey();
    await run("INSERT INTO overlay_keys (code, theme, buyer, created_at) VALUES (?,?,?,?)", grant, "*", "beta: " + t.name, now());
  } else if (t.product === "overlays") {
    await run("UPDATE overlay_keys SET revoked=0 WHERE code=?", grant);
  }
  await run("UPDATE beta_testers SET status='in', grant_code=?, created_at=CASE WHEN status='in' THEN created_at ELSE ? END WHERE id=?", grant, now(), c.req.param("id"));
  return c.json({ ok: true, grant });
});
