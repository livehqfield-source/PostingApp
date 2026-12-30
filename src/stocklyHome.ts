// Stockly for households: logins, one shared inventory per household, stock changes with who and when,
// a shared shopping list and an activity log. Public: anyone can make a household and invite their family.
// Other phones see changes within seconds: every change bumps the household's version, and the app asks
// GET /api/stockly/home/state?v=<version> every few seconds (an unchanged household answers { same: true }).
import { Hono, type Context } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { z } from "zod";
import { all, get, newId, now, run, tx, type Stmt } from "./db.js";
import { hashPassword, verifyPassword, newToken, sha256 } from "./security.js";
import { CATEGORIES, OFF_IMAGE, offBarcode } from "./stockly.js";

export const LOCATIONS = ["Fridge", "Freezer", "Pantry", "Kitchen", "Bathroom", "Laundry", "Cleaning Cupboard"] as const;
export const UNITS = ["each", "bottle", "can", "tin", "pack", "box", "bag", "tub", "roll", "loaf", "kg", "g", "L", "ml"] as const;
const SESSION_DAYS = 120, MAX_MEMBERS = 12, MAX_ITEMS = 2000;

class StkError extends Error { constructor(public status: 400 | 401 | 403 | 404 | 409 | 429, msg: string, public extra?: object) { super(msg); } }
type Member = { id: string; name: string; email: string; household_id: string };
type Vars = { Variables: { me: Member } };
export const home = new Hono<Vars>();
home.onError((err, c) => {
  if (err instanceof StkError) return c.json({ error: err.message, ...err.extra }, err.status);
  if (err instanceof z.ZodError) return c.json({ error: err.issues.map((i) => i.message).join(" ") }, 400);
  if (err instanceof SyntaxError) return c.json({ error: "Send JSON." }, 400);
  console.error(err);
  return c.json({ error: "Something went wrong on our side. Try again." }, 500);
});

// One call for all of them: on Cloudflare every database call counts towards a limit of 50 per request,
// and the first request after a deploy also sets up the whole database.
export async function migrateHome(execMany: (sql: string) => Promise<unknown>) {
  await execMany([
    "CREATE TABLE IF NOT EXISTS stk_households (id TEXT PRIMARY KEY, name TEXT NOT NULL, invite_code TEXT NOT NULL UNIQUE, version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS stk_users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, pw_hash TEXT NOT NULL, household_id TEXT NOT NULL, created_at TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS stk_sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS stk_items (id TEXT PRIMARY KEY, household_id TEXT NOT NULL, name TEXT NOT NULL, brand TEXT NOT NULL DEFAULT '', variant TEXT NOT NULL DEFAULT '', size TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL DEFAULT 'each', category TEXT NOT NULL, barcode TEXT NOT NULL DEFAULT '', image TEXT NOT NULL DEFAULT '', location TEXT NOT NULL, qty REAL NOT NULL DEFAULT 0, min_qty REAL NOT NULL DEFAULT 1, pack_size INTEGER NOT NULL DEFAULT 1, exp TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT NOT NULL DEFAULT '')",
    "CREATE INDEX IF NOT EXISTS stk_items_household ON stk_items (household_id)",
    "CREATE TABLE IF NOT EXISTS stk_activity (id TEXT PRIMARY KEY, household_id TEXT NOT NULL, item_id TEXT NOT NULL DEFAULT '', item_name TEXT NOT NULL, user_name TEXT NOT NULL, action TEXT NOT NULL, delta REAL NOT NULL DEFAULT 0, qty_after REAL, at TEXT NOT NULL)",
    "CREATE INDEX IF NOT EXISTS stk_activity_household ON stk_activity (household_id, at)",
    "CREATE TABLE IF NOT EXISTS stk_shop (id TEXT PRIMARY KEY, household_id TEXT NOT NULL, item_id TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, qty REAL NOT NULL DEFAULT 1, auto INTEGER NOT NULL DEFAULT 0, added_by TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, bought_by TEXT NOT NULL DEFAULT '', bought_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)",
    "CREATE INDEX IF NOT EXISTS stk_shop_household ON stk_shop (household_id)",
    "CREATE TABLE IF NOT EXISTS stk_locations (household_id TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY (household_id, name))",
  ].join(";\n") + ";");
}

/* ---------- small helpers ---------- */
const ipOf = (c: Context) => (c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for") ?? "local").split(",")[0].trim();
const tries = new Map<string, { n: number; at: number }>();
function limit(key: string, max: number, minutes: number, msg: string) {
  const t = tries.get(key);
  if (t && Date.now() - t.at < minutes * 60_000) { if (t.n >= max) throw new StkError(429, msg); t.n++; }
  else { if (tries.size > 5000) tries.clear(); tries.set(key, { n: 1, at: Date.now() }); }
}
const inviteCode = () => Array.from({ length: 6 }, () => "ABCDEFGHJKMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 31)]).join("");
const text = (max: number) => z.string().trim().max(max).refine((v) => !/[<>]|https?:\/\//i.test(v), "Please use plain text (no links).");
const keyOf = (i: { brand: string; name: string; variant: string; size: string }) =>
  `${i.brand} ${i.name} ${i.variant} ${i.size}`.toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/(\d) (?=(ml|l|g|kg)\b)/g, "$1").trim();
const bump = (hid: string) => run("UPDATE stk_households SET version=version+1 WHERE id=?", hid);
async function log(me: Member, action: string, item: { id?: string; name: string } | null, delta = 0, after: number | null = null) {
  await run("INSERT INTO stk_activity (id, household_id, item_id, item_name, user_name, action, delta, qty_after, at) VALUES (?,?,?,?,?,?,?,?,?)",
    newId("sa"), me.household_id, item?.id ?? "", item?.name ?? "", me.name, action, delta, after, now());
}
type Item = { id: string; name: string; brand: string; variant: string; size: string; unit: string; category: string; barcode: string; image: string; location: string; qty: number; min_qty: number; pack_size: number; exp: string; notes: string; updated_at: string; updated_by: string };
const ITEM_COLS = "id, name, brand, variant, size, unit, category, barcode, image, location, qty, min_qty, pack_size, exp, notes, updated_at, updated_by";
const fullName = (i: { brand: string; name: string; variant: string; size: string }) => [i.brand, i.name, i.variant, i.size].filter(Boolean).join(" ");

/** Low stock goes on the shopping list by itself; restocked, it comes off again (only the ones it put there). */
async function syncShop(me: Member, item: Item) {
  // Decided by the database from the count as it is now, so two changes at once can't add it twice.
  await run(`INSERT INTO stk_shop (id, household_id, item_id, name, qty, auto, added_by, created_at)
    SELECT ?, household_id, id, ?, ?, 1, 'Stockly', ? FROM stk_items WHERE id=? AND household_id=? AND qty <= min_qty
    AND NOT EXISTS (SELECT 1 FROM stk_shop s WHERE s.household_id=stk_items.household_id AND s.item_id=stk_items.id AND s.done=0)`,
    newId("ss"), fullName(item), Math.max(1, item.pack_size), now(), item.id, me.household_id);
  await clearRestocked(me, item.id);
}
const clearRestocked = (me: Member, itemId: string) => run(`DELETE FROM stk_shop WHERE household_id=? AND item_id=? AND done=0 AND auto=1
  AND EXISTS (SELECT 1 FROM stk_items i WHERE i.id=stk_shop.item_id AND i.qty > i.min_qty)`, me.household_id, itemId);
/** Change a count in one step inside the database, so quick taps and two people at once all count. Returns the new count. */
async function addQty(me: Member, itemId: string, units: number): Promise<number | undefined> {
  return (await get<{ qty: number }>("UPDATE stk_items SET qty=MAX(0, ROUND(qty+?, 3)), updated_at=?, updated_by=? WHERE id=? AND household_id=? RETURNING qty", units, now(), me.name, itemId, me.household_id))?.qty;
}

/* ---------- accounts ---------- */
async function startSession(c: Context, userId: string) {
  const token = newToken();
  await run("INSERT INTO stk_sessions (token_hash, user_id, expires_at) VALUES (?,?,?)", sha256(token), userId, new Date(Date.now() + SESSION_DAYS * 864e5).toISOString());
  setCookie(c, "stk", token, { httpOnly: true, sameSite: "Lax", secure: new URL(c.req.url).protocol === "https:", path: "/api/stockly/home", maxAge: SESSION_DAYS * 86400 });
}
const Email = z.string().trim().toLowerCase().email("Enter a valid email address.").max(120);
const Password = z.string().min(8, "Use a password of at least 8 characters.").max(200);

home.post("/signup", async (c) => {
  limit("signup:" + ipOf(c), 6, 60, "Too many new accounts from here. Try again in an hour.");
  const b = z.object({
    name: text(40).pipe(z.string().min(1, "Enter your name.")), email: Email, password: Password,
    household: z.string().trim().max(60).optional(), invite: z.string().trim().toUpperCase().max(12).optional(),
  }).parse(await c.req.json());
  if (await get("SELECT 1 FROM stk_users WHERE email=?", b.email)) throw new StkError(409, "There's already an account with that email. Log in instead.");
  let hid: string;
  if (b.invite) {
    const h = await get<{ id: string }>("SELECT id FROM stk_households WHERE invite_code=?", b.invite);
    if (!h) throw new StkError(404, "That invite code isn't right. Ask for it again (Home → Invite).");
    const n = (await get<{ n: number }>("SELECT COUNT(*) AS n FROM stk_users WHERE household_id=?", h.id))!.n;
    if (n >= MAX_MEMBERS) throw new StkError(403, "That household is full.");
    hid = h.id;
  } else {
    hid = newId("sh");
    await run("INSERT INTO stk_households (id, name, invite_code, created_at) VALUES (?,?,?,?)", hid, (b.household || `${b.name}'s home`).replace(/[<>]/g, ""), inviteCode(), now());
  }
  const uid = newId("su");
  await run("INSERT INTO stk_users (id, email, name, pw_hash, household_id, created_at) VALUES (?,?,?,?,?,?)", uid, b.email, b.name, hashPassword(b.password), hid, now());
  await log({ id: uid, name: b.name, email: b.email, household_id: hid }, b.invite ? "joined the household" : "created the household", null);
  await bump(hid);
  await startSession(c, uid);
  return c.json({ ok: true });
});
home.post("/login", async (c) => {
  limit("login:" + ipOf(c), 10, 15, "Too many tries. Wait 15 minutes and try again.");
  const b = z.object({ email: Email, password: z.string().max(200) }).parse(await c.req.json());
  const u = await get<{ id: string; pw_hash: string }>("SELECT id, pw_hash FROM stk_users WHERE email=?", b.email);
  if (!u || !verifyPassword(b.password, u.pw_hash)) throw new StkError(401, "Wrong email or password.");
  await startSession(c, u.id);
  return c.json({ ok: true });
});
home.post("/logout", async (c) => {
  const t = getCookie(c, "stk");
  if (t) await run("DELETE FROM stk_sessions WHERE token_hash=?", sha256(t));
  deleteCookie(c, "stk", { path: "/api/stockly/home" });
  return c.json({ ok: true });
});

// Everything else needs a login.
home.use("*", async (c, next) => {
  const t = getCookie(c, "stk");
  const me = t ? await get<Member>("SELECT u.id, u.name, u.email, u.household_id FROM stk_sessions s JOIN stk_users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at > ?", sha256(t), now()) : undefined;
  if (!me) throw new StkError(401, "Please log in.");
  c.set("me", me);
  await next();
});

/* ---------- the whole household, for the app (and "has anything changed?") ---------- */
home.get("/state", async (c) => {
  const me = c.get("me");
  const h = (await get<{ id: string; name: string; invite_code: string; version: number }>("SELECT id, name, invite_code, version FROM stk_households WHERE id=?", me.household_id))!;
  if (c.req.query("v") === String(h.version)) return c.json({ same: true, version: h.version });
  const [items, shop, activity, members, locs] = await Promise.all([
    all<Item>(`SELECT ${ITEM_COLS} FROM stk_items WHERE household_id=? ORDER BY name`, h.id),
    all("SELECT id, item_id, name, qty, auto, added_by, done, bought_by, bought_at, created_at FROM stk_shop WHERE household_id=? ORDER BY done, created_at", h.id),
    all("SELECT id, item_id, item_name, user_name, action, delta, qty_after, at FROM stk_activity WHERE household_id=? ORDER BY at DESC LIMIT 150", h.id),
    all<{ name: string }>("SELECT name FROM stk_users WHERE household_id=? ORDER BY created_at", h.id),
    all<{ name: string }>("SELECT name FROM stk_locations WHERE household_id=? ORDER BY name", h.id),
  ]);
  return c.json({
    version: h.version, me: { name: me.name, email: me.email },
    household: { name: h.name, invite: h.invite_code, members: members.map((m) => m.name) },
    locations: [...LOCATIONS, ...locs.map((l) => l.name)], categories: CATEGORIES, units: UNITS, canAddPhotos: offAccount() !== null,
    items, shop, activity,
  });
});

/* ---------- products ---------- */
const ItemIn = z.object({
  name: text(60).pipe(z.string().min(1, "Give the product a name.")), brand: text(40).default(""), variant: text(40).default(""), size: text(20).default(""),
  unit: z.enum(UNITS).default("each"), category: z.enum(CATEGORIES).default("Other"),
  barcode: z.string().regex(/^\d{6,14}$/, "A barcode is 6 to 14 digits.").or(z.literal("")).default(""),
  image: z.string().regex(OFF_IMAGE, "Photos come from Open Food Facts only.").or(z.literal("")).default(""),
  location: text(40).pipe(z.string().min(1)), qty: z.number().min(0).max(100000).default(1), min_qty: z.number().min(0).max(10000).default(1),
  pack_size: z.number().int().min(1).max(500).default(1), exp: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal("")).default(""), notes: text(200).default(""),
});
async function checkLocation(hid: string, loc: string) {
  if ((LOCATIONS as readonly string[]).includes(loc)) return;
  if (!(await get("SELECT 1 FROM stk_locations WHERE household_id=? AND name=?", hid, loc))) throw new StkError(400, `Add the location "${loc}" first.`);
}
home.post("/items", async (c) => {
  const me = c.get("me");
  const body = await c.req.json();
  const b = ItemIn.parse(body), force = body?.force === true;
  await checkLocation(me.household_id, b.location);
  if ((await get<{ n: number }>("SELECT COUNT(*) AS n FROM stk_items WHERE household_id=?", me.household_id))!.n >= MAX_ITEMS) throw new StkError(403, "That's the most products a household can have.");
  if (!force) {
    // Same barcode, or the same brand + name + variant + size: probably already there.
    const rows = await all<Item>(`SELECT ${ITEM_COLS} FROM stk_items WHERE household_id=?`, me.household_id);
    const dup = rows.find((r) => (b.barcode && r.barcode === b.barcode) || keyOf(r) === keyOf(b));
    if (dup) throw new StkError(409, `You already have ${fullName(dup)} (${dup.location}).`, { duplicate: dup });
  }
  const id = newId("si"), t = now();
  await run(`INSERT INTO stk_items (id, household_id, name, brand, variant, size, unit, category, barcode, image, location, qty, min_qty, pack_size, exp, notes, created_at, updated_at, updated_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, me.household_id, b.name, b.brand, b.variant, b.size, b.unit, b.category, b.barcode, b.image, b.location, b.qty, b.min_qty, b.pack_size, b.exp, b.notes, t, t, me.name);
  const item = (await get<Item>(`SELECT ${ITEM_COLS} FROM stk_items WHERE id=?`, id))!;
  await log(me, "added", { id, name: fullName(item) }, b.qty, b.qty);
  await syncShop(me, item);
  await bump(me.household_id);
  return c.json({ item });
});
async function mine(me: Member, id: string) {
  const it = await get<Item>(`SELECT ${ITEM_COLS} FROM stk_items WHERE id=? AND household_id=?`, id, me.household_id);
  if (!it) throw new StkError(404, "That product isn't in your household any more.");
  return it;
}
home.patch("/items/:id", async (c) => {
  const me = c.get("me"), old = await mine(me, c.req.param("id"));
  const body = await c.req.json();
  // Only what was sent: the defaults for a new product must not overwrite the rest (partial() still fills them in).
  const b = Object.fromEntries(Object.entries(ItemIn.partial().parse(body)).filter(([k, v]) => k in body && v !== undefined)) as Partial<z.infer<typeof ItemIn>>;
  if (!Object.keys(b).length) return c.json({ item: old });
  if (b.location) await checkLocation(me.household_id, b.location);
  // The column names come from ItemIn, never from the request.
  await run(`UPDATE stk_items SET ${Object.keys(b).map((k) => k + "=?").join(", ")}, updated_at=?, updated_by=? WHERE id=?`, ...Object.values(b), now(), me.name, old.id);
  const item = (await get<Item>(`SELECT ${ITEM_COLS} FROM stk_items WHERE id=?`, old.id))!;
  await log(me, b.qty !== undefined && b.qty !== old.qty ? "corrected the count of" : "edited", { id: item.id, name: fullName(item) }, item.qty - old.qty, item.qty);
  await syncShop(me, item);
  await bump(me.household_id);
  return c.json({ item });
});
// Stock up or down. "packs" counts whole packs: a 6-pack is 6 units, never counted twice.
home.post("/items/:id/adjust", async (c) => {
  const me = c.get("me"), it = await mine(me, c.req.param("id"));
  const b = z.object({ delta: z.number().min(-10000).max(10000).refine((d) => d !== 0), packs: z.boolean().default(false), reason: z.enum(["used", "bought", "correction", "binned"]).optional() }).parse(await c.req.json());
  const units = b.packs ? b.delta * it.pack_size : b.delta;
  const qty = await addQty(me, it.id, units);
  if (qty === undefined) throw new StkError(404, "That product isn't in your household any more.");
  const changed = qty > 0 ? units : -Math.min(it.qty, -units); // using more than there was only counts what was there
  const action = b.reason === "binned" ? "threw away" : b.reason === "bought" || (units > 0 && !b.reason) ? "added stock of" : b.reason === "correction" ? "corrected the count of" : "used";
  await log(me, action, { id: it.id, name: fullName(it) }, changed, qty);
  const item = { ...it, qty };
  await syncShop(me, item);
  await bump(me.household_id);
  return c.json({ item });
});
home.delete("/items/:id", async (c) => {
  const me = c.get("me"), it = await mine(me, c.req.param("id"));
  await run("DELETE FROM stk_items WHERE id=?", it.id);
  await run("DELETE FROM stk_shop WHERE item_id=? AND done=0 AND auto=1", it.id);
  await log(me, "removed", { id: it.id, name: fullName(it) });
  await bump(me.household_id);
  return c.json({ ok: true });
});

/* ---------- shopping list ---------- */
home.post("/shop", async (c) => {
  const me = c.get("me");
  const b = z.object({ name: text(200).pipe(z.string().min(1, "What do you need?")), qty: z.number().min(1).max(999).default(1), item_id: z.string().max(40).default("") }).parse(await c.req.json());
  let name = b.name;
  if (b.item_id) name = fullName(await mine(me, b.item_id));
  if ((await get<{ n: number }>("SELECT COUNT(*) AS n FROM stk_shop WHERE household_id=? AND done=0", me.household_id))!.n >= 300) throw new StkError(403, "The shopping list is full. Tick some things off first.");
  const id = newId("ss");
  await run("INSERT INTO stk_shop (id, household_id, item_id, name, qty, auto, added_by, created_at) VALUES (?,?,?,?,?,0,?,?)", id, me.household_id, b.item_id, name, b.qty, me.name, now());
  await log(me, "put on the shopping list", { id: b.item_id, name }, b.qty);
  await bump(me.household_id);
  return c.json({ id });
});
// Ticking an item as bought puts it back in stock (if it's one of the household's products).
home.post("/shop/:id/bought", async (c) => {
  const me = c.get("me");
  const s = await get<{ id: string; item_id: string; name: string; qty: number; done: number }>("SELECT id, item_id, name, qty, done FROM stk_shop WHERE id=? AND household_id=?", c.req.param("id"), me.household_id);
  if (!s) throw new StkError(404, "That's not on the list any more.");
  if (s.done) return c.json({ ok: true });
  const b = z.object({ qty: z.number().min(1).max(999).optional() }).parse(await c.req.json().catch(() => ({})));
  const qty = b.qty ?? s.qty;
  // Only the first tick counts, when two people tick it at the same moment.
  if (!(await run("UPDATE stk_shop SET done=1, qty=?, bought_by=?, bought_at=? WHERE id=? AND done=0", qty, me.name, now(), s.id)).changes) return c.json({ ok: true });
  const it = s.item_id ? await get<Item>(`SELECT ${ITEM_COLS} FROM stk_items WHERE id=? AND household_id=?`, s.item_id, me.household_id) : undefined;
  if (it) {
    const after = await addQty(me, it.id, qty);
    await log(me, "bought", { id: it.id, name: fullName(it) }, qty, after ?? null);
    await clearRestocked(me, it.id);
  } else await log(me, "bought", { name: s.name }, qty);
  await bump(me.household_id);
  return c.json({ ok: true });
});
// Not bought after all: back on the list, and what ticking it added comes out of stock again.
home.post("/shop/:id/undo", async (c) => {
  const me = c.get("me");
  const s = await get<{ item_id: string; name: string; qty: number }>("UPDATE stk_shop SET done=0, bought_by='', bought_at='' WHERE id=? AND household_id=? AND done=1 RETURNING item_id, name, qty", c.req.param("id"), me.household_id);
  if (s) {
    const after = s.item_id ? await addQty(me, s.item_id, -s.qty) : undefined;
    await log(me, "undid buying", { id: s.item_id, name: s.name }, after === undefined ? 0 : -s.qty, after ?? null);
    await bump(me.household_id);
  }
  return c.json({ ok: true });
});
home.delete("/shop/:id", async (c) => {
  const me = c.get("me");
  const r = await run("DELETE FROM stk_shop WHERE id=? AND household_id=?", c.req.param("id"), me.household_id);
  if (r.changes) await bump(me.household_id);
  return c.json({ ok: true });
});
home.post("/shop/clear", async (c) => {
  const me = c.get("me");
  await run("DELETE FROM stk_shop WHERE household_id=? AND done=1", me.household_id);
  await bump(me.household_id);
  return c.json({ ok: true });
});

/* ---------- locations, household ---------- */
home.post("/locations", async (c) => {
  const me = c.get("me");
  const b = z.object({ name: text(30).pipe(z.string().min(2, "Name the location.")) }).parse(await c.req.json());
  if ((await get<{ n: number }>("SELECT COUNT(*) AS n FROM stk_locations WHERE household_id=?", me.household_id))!.n >= 30) throw new StkError(403, "That's enough locations.");
  const taken = [...LOCATIONS, ...(await all<{ name: string }>("SELECT name FROM stk_locations WHERE household_id=?", me.household_id)).map((l) => l.name)];
  if (taken.some((l) => l.toLowerCase() === b.name.toLowerCase())) throw new StkError(409, `You already have a location called ${b.name}.`);
  await run("INSERT INTO stk_locations (household_id, name) VALUES (?,?) ON CONFLICT DO NOTHING", me.household_id, b.name);
  await bump(me.household_id);
  return c.json({ ok: true });
});
home.delete("/locations/:name", async (c) => {
  const me = c.get("me"), name = c.req.param("name");
  if ((await get<{ n: number }>("SELECT COUNT(*) AS n FROM stk_items WHERE household_id=? AND location=?", me.household_id, name))!.n)
    throw new StkError(409, "Move the products out of this location first.");
  await run("DELETE FROM stk_locations WHERE household_id=? AND name=?", me.household_id, name);
  await bump(me.household_id);
  return c.json({ ok: true });
});
home.patch("/household", async (c) => {
  const me = c.get("me");
  const b = z.object({ name: text(60).pipe(z.string().min(1)).optional(), newInvite: z.boolean().optional() }).parse(await c.req.json());
  if (b.name) await run("UPDATE stk_households SET name=? WHERE id=?", b.name, me.household_id);
  if (b.newInvite) await run("UPDATE stk_households SET invite_code=? WHERE id=?", inviteCode(), me.household_id);
  await bump(me.household_id);
  return c.json({ ok: true });
});

/** Statements that add many products at once (with their shopping-list entries, a log line and a version bump), for one batch. */
function insertMany(me: Member, items: z.infer<typeof ItemIn>[], what: string): Stmt[] {
  const t = now(), out: Stmt[] = [];
  for (const b of items) {
    const id = newId("si");
    out.push([`INSERT INTO stk_items (id, household_id, name, brand, variant, size, unit, category, barcode, image, location, qty, min_qty, pack_size, exp, notes, created_at, updated_at, updated_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, me.household_id, b.name, b.brand, b.variant, b.size, b.unit, b.category, b.barcode, b.image, b.location, b.qty, b.min_qty, b.pack_size, b.exp, b.notes, t, t, me.name]);
    if (b.qty <= b.min_qty) out.push(["INSERT INTO stk_shop (id, household_id, item_id, name, qty, auto, added_by, created_at) VALUES (?,?,?,?,?,1,?,?)", newId("ss"), me.household_id, id, fullName(b), Math.max(1, b.pack_size), "Stockly", t]);
  }
  out.push(["INSERT INTO stk_activity (id, household_id, item_id, item_name, user_name, action, delta, qty_after, at) VALUES (?,?,?,?,?,?,?,?,?)", newId("sa"), me.household_id, "", "", me.name, what, 0, null, t]);
  out.push(["UPDATE stk_households SET version=version+1 WHERE id=?", me.household_id]);
  return out;
}

/* ---------- add a missing product (name + front photo) to Open Food Facts, for everyone ----------
   Uses Stockly's own Open Food Facts account (OFF_USER / OFF_PASSWORD, set as secrets on the server).
   Logged-in households only, 20 a day each, so it can't be used to flood their database. */
const offAccount = () => (process.env.OFF_USER && process.env.OFF_PASSWORD ? { user_id: process.env.OFF_USER, password: process.env.OFF_PASSWORD } : null);
const OFF_SITE = "https://world.openfoodfacts.org", OFF_AGENT = "HQLive-Stockly/1.0 (https://hqlive.hq-live-639.workers.dev/apps/stockly/)";
home.post("/contribute", async (c) => {
  const me = c.get("me"), acct = offAccount();
  if (!acct) throw new StkError(403, "Adding photos isn't switched on yet.");
  const b = z.object({
    barcode: z.string().regex(/^\d{8,14}$/, "Scan the barcode first: Open Food Facts files products by barcode."),
    name: text(60).pipe(z.string().min(2, "Type the product name first.")), brand: text(40).default(""), size: text(20).default(""),
    photo: z.string().regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/, "Send the photo as a JPEG.").max(4_000_000, "That photo is too big."),
  }).parse(await c.req.json());
  limit("contrib:" + me.household_id, 20, 24 * 60, "That's 20 photos today, thanks! Try again tomorrow.");
  // 1. The product's name, brand and size (only fills in what Open Food Facts doesn't have).
  const known = await offBarcode(b.barcode).catch(() => null);
  const form = new URLSearchParams({ code: b.barcode, ...acct, countries: "South Africa", comment: "Added from Stockly by a household that has this product" });
  if (!known?.name) form.set("product_name", b.name);
  if (!known?.brand && b.brand) form.set("brands", b.brand);
  if (!known?.size && b.size) form.set("quantity", b.size);
  const r1 = await fetch(`${OFF_SITE}/cgi/product_jqm2.pl`, { method: "POST", headers: { "user-agent": OFF_AGENT }, body: form });
  const j1 = (await r1.json().catch(() => ({}))) as { status?: number; status_verbose?: string };
  if (!r1.ok || j1.status !== 1) throw new StkError(400, "Open Food Facts didn't accept the product: " + (j1.status_verbose || "try again later") + ".");
  // 2. The front photo.
  const bytes = Buffer.from(b.photo.split(",")[1], "base64");
  const up = new FormData();
  up.set("code", b.barcode); up.set("imagefield", "front_en"); up.set("user_id", acct.user_id); up.set("password", acct.password);
  up.set("imgupload_front_en", new Blob([bytes], { type: "image/jpeg" }), "front.jpg");
  const r2 = await fetch(`${OFF_SITE}/cgi/product_image_upload.pl`, { method: "POST", headers: { "user-agent": OFF_AGENT }, body: up });
  const j2 = (await r2.json().catch(() => ({}))) as { status?: string; error?: string };
  if (!r2.ok || !/ok/i.test(j2.status ?? "")) throw new StkError(400, "Open Food Facts didn't accept the photo: " + (j2.error || "try again later") + ".");
  // 3. Their address for the photo (it can take a moment to appear).
  const after = await offBarcode(b.barcode).catch(() => null);
  await log(me, "added a photo to Open Food Facts for", { name: [b.brand, b.name, b.size].filter(Boolean).join(" ") });
  await bump(me.household_id);
  return c.json({ image: after?.image ?? "", product: after });
});

/* ---------- realistic South African sample products, to try it out ---------- */
const d = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
export const SAMPLES: Array<Partial<z.infer<typeof ItemIn>> & { name: string; location: string; category: (typeof CATEGORIES)[number] }> = [
  { brand: "Clover", name: "Long Life Full Cream Milk", size: "1L", unit: "bottle", category: "Dairy", location: "Pantry", qty: 6, min_qty: 2, pack_size: 6 },
  { brand: "Clover", name: "Fresh Milk", variant: "Low Fat", size: "2L", unit: "bottle", category: "Dairy", location: "Fridge", qty: 1, min_qty: 1, exp: d(3) },
  { brand: "Lancewood", name: "Cheddar Cheese", size: "400g", unit: "pack", category: "Dairy", location: "Fridge", qty: 1, min_qty: 0, exp: d(20) },
  { brand: "Nulaid", name: "Large Eggs", size: "18 pack", unit: "box", category: "Dairy", location: "Fridge", qty: 1, min_qty: 1, exp: d(12) },
  { brand: "Rama", name: "Original Spread", size: "500g", unit: "tub", category: "Sauces & Spreads", location: "Fridge", qty: 1, min_qty: 0 },
  { brand: "Albany", name: "Superior White Bread", size: "700g", unit: "loaf", category: "Bakery", location: "Kitchen", qty: 1, min_qty: 0, exp: d(2) },
  { brand: "Ouma", name: "Buttermilk Rusks", size: "500g", unit: "box", category: "Bakery", location: "Pantry", qty: 2, min_qty: 1 },
  { brand: "Tastic", name: "Long Grain Parboiled Rice", size: "2kg", unit: "bag", category: "Pantry", location: "Pantry", qty: 1, min_qty: 0 },
  { brand: "White Star", name: "Super Maize Meal", size: "5kg", unit: "bag", category: "Pantry", location: "Pantry", qty: 1, min_qty: 1 },
  { brand: "Koo", name: "Baked Beans in Tomato Sauce", size: "410g", unit: "can", category: "Pantry", location: "Pantry", qty: 4, min_qty: 2 },
  { brand: "All Gold", name: "Tomato Sauce", size: "700ml", unit: "bottle", category: "Sauces & Spreads", location: "Pantry", qty: 1, min_qty: 0 },
  { brand: "Mrs Ball's", name: "Original Chutney", size: "470g", unit: "bottle", category: "Sauces & Spreads", location: "Pantry", qty: 1, min_qty: 0 },
  { brand: "Black Cat", name: "Smooth Peanut Butter", size: "400g", unit: "tub", category: "Sauces & Spreads", location: "Pantry", qty: 0, min_qty: 1 },
  { brand: "Joko", name: "Rooibos Tea", size: "80 bags", unit: "box", category: "Drinks", location: "Kitchen", qty: 1, min_qty: 0 },
  { brand: "Ricoffy", name: "Instant Coffee", size: "750g", unit: "tin", category: "Drinks", location: "Kitchen", qty: 1, min_qty: 0 },
  { brand: "Simba", name: "Chips", variant: "Mrs H.S. Ball's Chutney", size: "120g", unit: "bag", category: "Snacks", location: "Pantry", qty: 3, min_qty: 1 },
  { brand: "Enterprise", name: "Boerewors", size: "1kg", unit: "pack", category: "Meat & Fish", location: "Freezer", qty: 2, min_qty: 1, exp: d(60) },
  { brand: "Rainbow", name: "Chicken Pieces", size: "2kg", unit: "bag", category: "Frozen", location: "Freezer", qty: 1, min_qty: 0, exp: d(90) },
  { brand: "McCain", name: "Garden Peas", size: "1kg", unit: "bag", category: "Frozen", location: "Freezer", qty: 1, min_qty: 0 },
  { name: "Tomatoes", size: "1kg", unit: "bag", category: "Fruit & Veg", location: "Fridge", qty: 1, min_qty: 0, exp: d(1) },
  { name: "Onions", size: "2kg", unit: "bag", category: "Fruit & Veg", location: "Pantry", qty: 1, min_qty: 0 },
  { brand: "Sunlight", name: "Dishwashing Liquid", size: "750ml", unit: "bottle", category: "Cleaning", location: "Kitchen", qty: 1, min_qty: 0 },
  { brand: "Handy Andy", name: "Cream Cleaner", variant: "Lemon", size: "750ml", unit: "bottle", category: "Cleaning", location: "Cleaning Cupboard", qty: 1, min_qty: 0 },
  { brand: "Jik", name: "Bleach", size: "1.5L", unit: "bottle", category: "Cleaning", location: "Cleaning Cupboard", qty: 0, min_qty: 1 },
  { brand: "OMO", name: "Auto Washing Powder", size: "2kg", unit: "box", category: "Cleaning", location: "Laundry", qty: 1, min_qty: 0 },
  { brand: "Twinsaver", name: "Toilet Paper", variant: "2-ply", size: "9 rolls", unit: "roll", category: "Household", location: "Bathroom", qty: 18, min_qty: 6, pack_size: 9 },
  { brand: "Colgate", name: "Toothpaste", size: "100ml", unit: "each", category: "Personal Care", location: "Bathroom", qty: 2, min_qty: 1 },
  { brand: "Lifebuoy", name: "Bath Soap", size: "175g", unit: "each", category: "Personal Care", location: "Bathroom", qty: 3, min_qty: 2 },
];
home.post("/samples", async (c) => {
  const me = c.get("me");
  if ((await get<{ n: number }>("SELECT COUNT(*) AS n FROM stk_items WHERE household_id=?", me.household_id))!.n > 0) throw new StkError(409, "Sample products can only be added to an empty household.");
  // One batch (one database call): on Cloudflare a request may only make 50.
  await tx(insertMany(me, SAMPLES.map((x) => ItemIn.parse(x)), `added ${SAMPLES.length} sample products`));
  return c.json({ added: SAMPLES.length });
});
// Bring over what someone kept on their phone in the old (one-phone) Stockly.
home.post("/import", async (c) => {
  const me = c.get("me");
  const b = z.object({ items: z.array(z.unknown()).max(300) }).parse(await c.req.json());
  const rows = await all<Item>(`SELECT ${ITEM_COLS} FROM stk_items WHERE household_id=?`, me.household_id);
  const keys = new Set(rows.map(keyOf));
  const custom = new Set((await all<{ name: string }>("SELECT name FROM stk_locations WHERE household_id=?", me.household_id)).map((l) => l.name));
  const add: z.infer<typeof ItemIn>[] = [];
  for (const raw of b.items) {
    const r = ItemIn.safeParse(raw);
    if (!r.success || keys.has(keyOf(r.data))) continue;
    if (!(LOCATIONS as readonly string[]).includes(r.data.location) && !custom.has(r.data.location)) r.data.location = "Pantry";
    keys.add(keyOf(r.data)); add.push(r.data);
  }
  if (add.length) await tx(insertMany(me, add, `brought over ${add.length} products from their phone`));
  return c.json({ added: add.length });
});
