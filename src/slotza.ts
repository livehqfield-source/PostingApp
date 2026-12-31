// Slotza: online bookings for small businesses. A business sets its hours, services and time off; customers book
// themselves on the business's booking page (/apps/slotza/?b=<slug>); the owner sees the calendar and adds phone or
// walk-in bookings. Linked to Ringza (src/ringza.ts), Slotza is the one calendar for both: Ringza offers Slotza's free
// times and books into it, and online bookings get a text from the Ringza number.
//
// /api/slotza/*         the owner's app (own logins, cookie "sz")
// /api/slotza/public/*  the booking page (no login)
import { Hono, type Context } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { z } from "zod";
import { all, get, newId, run } from "./db.js";
import { hashPassword, verifyPassword, newToken, sha256 } from "./security.js";
import { DEFAULT_PROFILE, DAY_KEYS, freeSlots, fmtSlot, saNow, type Booked, type Profile } from "./ringzaEngine.js";

const SESSION_DAYS = 120;
export const SLOTZA_SCHEMA = [
  "CREATE TABLE IF NOT EXISTS sz_businesses (id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, phone TEXT NOT NULL DEFAULT '', profile TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS sz_users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, pw_hash TEXT NOT NULL, business_id TEXT NOT NULL, created_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS sz_sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS sz_bookings (id TEXT PRIMARY KEY, business_id TEXT NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', service TEXT NOT NULL, start TEXT NOT NULL, minutes INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'booked', source TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', manage_hash TEXT, created_at TEXT NOT NULL)",
  "CREATE INDEX IF NOT EXISTS sz_bookings_business ON sz_bookings (business_id, start)",
  "CREATE TABLE IF NOT EXISTS sz_blocks (id TEXT PRIMARY KEY, business_id TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)",
].join(";\n") + ";";

export class SzError extends Error { constructor(public status: 400 | 401 | 403 | 404 | 409 | 429, msg: string) { super(msg); } }
const onError = (err: Error, c: Context) => {
  if (err instanceof SzError) return c.json({ error: err.message }, err.status);
  if (err instanceof z.ZodError) return c.json({ error: err.issues.map((i) => i.message).join(" ") }, 400);
  if (err instanceof SyntaxError) return c.json({ error: "Send JSON." }, 400);
  console.error(err);
  return c.json({ error: "Something went wrong on our side. Try again." }, 500);
};
// Swappable in tests; Ringza plugs in its texting here (see src/ringza.ts) so Slotza doesn't depend on it
export const szDeps = {
  now: () => Date.now(),
  /** Text the customer and the owner about an online booking, if the business has Ringza connected. */
  notify: async (_szId: string, _customerPhone: string, _customerText: string, _ownerText: string): Promise<void> => {},
};
const now = () => new Date(szDeps.now()).toISOString();
const ms = (s: string) => Date.parse(s + ":00Z");

/* ---------- the calendar (also used by Ringza) ---------- */
export type SzProfile = Pick<Profile, "kind" | "address" | "hours" | "services" | "slot_minutes" | "notice_hours" | "days_ahead">;
type SzRow = { id: string; name: string; slug: string; phone: string; profile: string; version: number };
const SZ_DEFAULT: SzProfile = { kind: DEFAULT_PROFILE.kind, address: "", hours: DEFAULT_PROFILE.hours, services: [], slot_minutes: 60, notice_hours: 2, days_ahead: 14 };
export const szProfileOf = (r: { profile: string }): SzProfile => ({ ...SZ_DEFAULT, ...JSON.parse(r.profile) as Partial<SzProfile> });
export const szRow = (id: string) => get<SzRow>("SELECT id, name, slug, phone, profile, version FROM sz_businesses WHERE id=?", id);
export const szBump = (id: string) => run("UPDATE sz_businesses SET version=version+1 WHERE id=?", id);
const today = () => `${saNow(szDeps.now()).toISOString().slice(0, 10)}T00:00`;
/** Everything that takes time from today on: bookings and time off. */
export async function szBusy(id: string): Promise<Booked[]> {
  const [b, x] = await Promise.all([
    all<{ start: string; minutes: number }>("SELECT start, minutes FROM sz_bookings WHERE business_id=? AND status='booked' AND start >= ?", id, today()),
    all<{ start: string; end: string }>("SELECT start, end FROM sz_blocks WHERE business_id=? AND end > ?", id, today()),
  ]);
  return [...b, ...x.map((k) => ({ start: k.start, minutes: Math.round((ms(k.end) - ms(k.start)) / 60_000) }))];
}
export const clashes = (busy: Booked[], start: string, minutes: number) =>
  busy.some((x) => ms(x.start) < ms(start) + minutes * 60_000 && ms(x.start) + x.minutes * 60_000 > ms(start));
export type SzBooking = { id: string; name: string; phone: string; email: string; service: string; start: string; minutes: number; status: string; source: string; note: string };
const BK_COLS = "id, name, phone, email, service, start, minutes, status, source, note";
export const szBookings = (id: string, from = today()) => all<SzBooking>(`SELECT ${BK_COLS} FROM sz_bookings WHERE business_id=? AND start >= ? ORDER BY start LIMIT 500`, id, from);
/** Book a time if it's still free. Returns the booking id, or undefined when the time was just taken. */
export async function szBook(id: string, b: { name: string; phone: string; email?: string; service: string; start: string; minutes: number; source: "online" | "manual" | "ringza"; note?: string; manageHash?: string }, allowClash = false) {
  if (!allowClash && clashes(await szBusy(id), b.start, b.minutes)) return undefined;
  const bid = newId("szb");
  await run("INSERT INTO sz_bookings (id, business_id, name, phone, email, service, start, minutes, source, note, manage_hash, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
    bid, id, b.name, b.phone, b.email ?? "", b.service, b.start, b.minutes, b.source, b.note ?? "", b.manageHash ?? null, now());
  await szBump(id);
  return bid;
}
export async function szCancel(id: string, bookingId: string) {
  const r = await run("UPDATE sz_bookings SET status='cancelled' WHERE id=? AND business_id=? AND status='booked'", bookingId, id);
  if (r.changes) await szBump(id);
  return r.changes > 0;
}
/** A new Slotza for a business that starts from Ringza (same login, same details). */
export async function szCreate(o: { name: string; email: string; userName: string; pwHash: string; phone: string; profile: SzProfile }) {
  if (await get("SELECT 1 FROM sz_users WHERE email=?", o.email)) throw new SzError(409, "There's already a Slotza account with that email.");
  const id = newId("szs"), slug = await freeSlug(o.name);
  await run("INSERT INTO sz_businesses (id, name, slug, phone, profile, created_at) VALUES (?,?,?,?,?,?)", id, o.name, slug, o.phone, JSON.stringify(o.profile), now());
  await run("INSERT INTO sz_users (id, email, name, pw_hash, business_id, created_at) VALUES (?,?,?,?,?,?)", newId("szu"), o.email, o.userName, o.pwHash, id, now());
  return id;
}
async function freeSlug(name: string) {
  const base = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "book";
  for (let i = 0; i < 20; i++) { const s = i ? `${base}-${i + 1}` : base; if (!(await get("SELECT 1 FROM sz_businesses WHERE slug=?", s))) return s; }
  return `${base}-${newId("x").slice(-6).toLowerCase()}`;
}
/** Which Ringza business uses this Slotza, if any (rz_links lives in Ringza's tables). */
const ringzaOf = (szId: string) => get<{ business_id: string; number: string | null }>("SELECT l.business_id, b.number FROM rz_links l JOIN rz_businesses b ON b.id=l.business_id WHERE l.slotza_id=?", szId).catch(() => undefined);

/* ---------- shared bits ---------- */
const ipOf = (c: Context) => (c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for") ?? "local").split(",")[0].trim();
const tries = new Map<string, { n: number; at: number }>();
function limit(key: string, max: number, minutes: number, msg: string) {
  const t = tries.get(key);
  if (t && Date.now() - t.at < minutes * 60_000) { if (t.n >= max) throw new SzError(429, msg); t.n++; }
  else { if (tries.size > 5000) tries.clear(); tries.set(key, { n: 1, at: Date.now() }); }
}
const plain = (max: number) => z.string().trim().max(max).refine((v) => !/[<>]/.test(v), "Please use plain text.");
const Email = z.string().trim().toLowerCase().email("Enter a valid email address.").max(120);
const Slot = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Choose a time.");
/** South African numbers to +27…; others need the +. */
export function phoneE164(raw: string): string | undefined {
  const d = raw.replace(/[^\d+]/g, "");
  if (/^\+\d{9,15}$/.test(d)) return d;
  if (/^0\d{9}$/.test(d)) return "+27" + d.slice(1);
  if (/^27\d{9}$/.test(d)) return "+" + d;
  return undefined;
}
const Phone = z.string().trim().max(20).transform((v, ctx) => { const p = phoneE164(v); if (!p) ctx.addIssue({ code: "custom", message: "Enter a cellphone number, e.g. 082 123 4567." }); return p ?? ""; });
const Hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Times look like 08:00.");
const DayHours = z.tuple([Hhmm, Hhmm]).refine(([a, b]) => a < b, "Closing time must be after opening time.").nullable();
export const SzProfileIn = z.object({
  kind: z.enum(["trade", "clinic", "salon", "other"]), address: plain(120),
  hours: z.object(Object.fromEntries(DAY_KEYS.map((d) => [d, DayHours])) as unknown as Record<(typeof DAY_KEYS)[number], typeof DayHours>),
  services: z.array(z.object({ name: plain(50).pipe(z.string().min(1, "Every service needs a name.")), minutes: z.number().int().min(10).max(600), price: plain(30) })).max(30),
  slot_minutes: z.number().int().min(15).max(240), notice_hours: z.number().min(0).max(72), days_ahead: z.number().int().min(1).max(90),
});

/* ---------- the booking page (public) ---------- */
export const szPublic = new Hono();
szPublic.onError(onError);
const bySlug = async (slug: string) => {
  const r = await get<SzRow>("SELECT id, name, slug, phone, profile, version FROM sz_businesses WHERE slug=?", slug.toLowerCase());
  if (!r) throw new SzError(404, "That booking page doesn't exist. Check the link.");
  return r;
};
szPublic.get("/b/:slug", async (c) => {
  const r = await bySlug(c.req.param("slug")), p = szProfileOf(r);
  return c.json({ name: r.name, phone: r.phone, address: p.address, kind: p.kind, hours: p.hours, services: p.services, days_ahead: p.days_ahead });
});
szPublic.get("/b/:slug/slots", async (c) => {
  const r = await bySlug(c.req.param("slug")), p = szProfileOf(r), q = z.object({ service: z.coerce.number().int().min(0), day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(c.req.query());
  const svc = p.services[q.service];
  if (!svc) throw new SzError(400, "Choose a service.");
  const nowL = saNow(szDeps.now()), busy = await szBusy(r.id);
  // Days with at least one free time, for the date picker
  const days: string[] = [];
  for (let d = 0; d <= p.days_ahead && days.length < 90; d++) {
    const day = new Date(Date.UTC(nowL.getUTCFullYear(), nowL.getUTCMonth(), nowL.getUTCDate()) + d * 864e5).toISOString().slice(0, 10);
    if (freeSlots({ ...DEFAULT_PROFILE, ...p }, busy, nowL, svc.minutes, { day }, 1).length) days.push(day);
  }
  return c.json({ days, slots: freeSlots({ ...DEFAULT_PROFILE, ...p }, busy, nowL, svc.minutes, { day: q.day }, 80) });
});
szPublic.post("/b/:slug/book", async (c) => {
  limit("book:" + ipOf(c), 8, 60, "Too many bookings from here. Please phone the business.");
  const r = await bySlug(c.req.param("slug")), p = szProfileOf(r);
  const b = z.object({ service: z.number().int().min(0), start: Slot, name: plain(60).pipe(z.string().min(2, "Enter your name.")), phone: Phone, email: Email.or(z.literal("")).default(""), note: plain(300).default("") }).parse(await c.req.json());
  const svc = p.services[b.service];
  if (!svc) throw new SzError(400, "Choose a service.");
  // Only times the page would offer: open, far enough ahead, not too far
  const nowL = saNow(szDeps.now()), offered = freeSlots({ ...DEFAULT_PROFILE, ...p }, [], nowL, svc.minutes, { day: b.start.slice(0, 10) }, 200);
  if (!offered.includes(b.start)) throw new SzError(400, "That time isn't available. Please choose another.");
  const token = newToken();
  const id = await szBook(r.id, { name: b.name, phone: b.phone, email: b.email, service: svc.name, start: b.start, minutes: svc.minutes, source: "online", note: b.note, manageHash: sha256(token) });
  if (!id) throw new SzError(409, "Sorry, someone just booked that time. Please choose another.");
  await szDeps.notify(r.id, b.phone, `You're booked: ${svc.name} on ${fmtSlot(b.start)} with ${r.name}${p.address ? `, ${p.address}` : ""}. Reply CANCEL if you can't make it.`,
    `New online booking: ${b.name} (${b.phone}), ${svc.name}, ${fmtSlot(b.start)}.`).catch((e) => console.error("Slotza notify failed", e));
  return c.json({ ok: true, manage: token, booking: { service: svc.name, start: b.start, when: fmtSlot(b.start), name: r.name, address: p.address } });
});
// The customer's own link: see or cancel the booking
const byToken = async (token: string) => {
  const bk = await get<SzBooking & { business_id: string }>(`SELECT ${BK_COLS}, business_id FROM sz_bookings WHERE manage_hash=?`, sha256(token));
  if (!bk) throw new SzError(404, "That booking link isn't right, or the booking was removed.");
  return bk;
};
szPublic.get("/manage/:token", async (c) => {
  const bk = await byToken(c.req.param("token")), r = (await szRow(bk.business_id))!;
  return c.json({ business: r.name, phone: r.phone, slug: r.slug, service: bk.service, start: bk.start, when: fmtSlot(bk.start), status: bk.status, past: ms(bk.start) < saNow(szDeps.now()).getTime() });
});
szPublic.post("/manage/:token/cancel", async (c) => {
  const bk = await byToken(c.req.param("token"));
  if (bk.status !== "booked") return c.json({ ok: true });
  if (ms(bk.start) < saNow(szDeps.now()).getTime()) throw new SzError(409, "That booking has already started.");
  await szCancel(bk.business_id, bk.id);
  await szDeps.notify(bk.business_id, "", "", `${bk.name} cancelled ${bk.service} on ${fmtSlot(bk.start)} (online).`).catch(() => {});
  return c.json({ ok: true });
});

/* ---------- the owner's app ---------- */
type Me = { id: string; name: string; email: string; business_id: string };
export const slotza = new Hono<{ Variables: { me: Me } }>();
slotza.onError(onError);
async function startSession(c: Context, userId: string) {
  const token = newToken();
  await run("INSERT INTO sz_sessions (token_hash, user_id, expires_at) VALUES (?,?,?)", sha256(token), userId, new Date(Date.now() + SESSION_DAYS * 864e5).toISOString());
  setCookie(c, "sz", token, { httpOnly: true, sameSite: "Lax", secure: new URL(c.req.url).protocol === "https:", path: "/api/slotza", maxAge: SESSION_DAYS * 86400 });
}
slotza.post("/signup", async (c) => {
  limit("signup:" + ipOf(c), 6, 60, "Too many new accounts from here. Try again in an hour.");
  const b = z.object({ name: plain(40).pipe(z.string().min(1, "Enter your name.")), business: plain(60).pipe(z.string().min(1, "Enter the business name.")), email: Email, password: z.string().min(8, "Use a password of at least 8 characters.").max(200) }).parse(await c.req.json());
  if (await get("SELECT 1 FROM sz_users WHERE email=?", b.email)) throw new SzError(409, "There's already an account with that email. Log in instead.");
  await szCreate({ name: b.business, email: b.email, userName: b.name, pwHash: hashPassword(b.password), phone: "", profile: SZ_DEFAULT });
  const u = (await get<{ id: string }>("SELECT id FROM sz_users WHERE email=?", b.email))!;
  await startSession(c, u.id);
  return c.json({ ok: true });
});
slotza.post("/login", async (c) => {
  limit("login:" + ipOf(c), 10, 15, "Too many tries. Wait 15 minutes and try again.");
  const b = z.object({ email: Email, password: z.string().max(200) }).parse(await c.req.json());
  const u = await get<{ id: string; pw_hash: string }>("SELECT id, pw_hash FROM sz_users WHERE email=?", b.email);
  if (!u || !verifyPassword(b.password, u.pw_hash)) throw new SzError(401, "Wrong email or password.");
  await startSession(c, u.id);
  return c.json({ ok: true });
});
slotza.post("/logout", async (c) => {
  const t = getCookie(c, "sz");
  if (t) await run("DELETE FROM sz_sessions WHERE token_hash=?", sha256(t));
  deleteCookie(c, "sz", { path: "/api/slotza" });
  return c.json({ ok: true });
});
slotza.use("*", async (c, next) => {
  const t = getCookie(c, "sz");
  const me = t ? await get<Me>("SELECT u.id, u.name, u.email, u.business_id FROM sz_sessions s JOIN sz_users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at > ?", sha256(t), now()) : undefined;
  if (!me) throw new SzError(401, "Please log in.");
  c.set("me", me);
  await next();
});
slotza.get("/state", async (c) => {
  const id = c.get("me").business_id, r = (await szRow(id))!;
  if (c.req.query("v") === String(r.version)) return c.json({ same: true, version: r.version });
  const [bookings, blocks, rz] = await Promise.all([
    szBookings(id),
    all("SELECT id, start, end, reason FROM sz_blocks WHERE business_id=? AND end > ? ORDER BY start", id, today()),
    ringzaOf(id),
  ]);
  return c.json({ version: r.version, me: { name: c.get("me").name, email: c.get("me").email }, business: { name: r.name, slug: r.slug, phone: r.phone, profile: szProfileOf(r) }, bookings, blocks, ringza: rz ? { linked: true, number: rz.number } : { linked: false }, today: today().slice(0, 10) });
});
slotza.put("/settings", async (c) => {
  const id = c.get("me").business_id;
  const b = z.object({ name: plain(60).pipe(z.string().min(1, "Enter the business name.")), phone: z.string().trim().max(20), slug: z.string().trim().toLowerCase().regex(/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/, "The link name can use letters, numbers and dashes (3 to 40)."), profile: SzProfileIn }).parse(await c.req.json());
  if (await get("SELECT 1 FROM sz_businesses WHERE slug=? AND id<>?", b.slug, id)) throw new SzError(409, "That link name is taken. Try another.");
  await run("UPDATE sz_businesses SET name=?, phone=?, slug=?, profile=? WHERE id=?", b.name, b.phone, b.slug, JSON.stringify(b.profile), id);
  await szBump(id);
  return c.json({ ok: true });
});
slotza.get("/slots", async (c) => {
  const id = c.get("me").business_id, r = (await szRow(id))!, p = szProfileOf(r);
  const q = z.object({ minutes: z.coerce.number().int().min(10).max(600), day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(c.req.query());
  return c.json({ slots: freeSlots({ ...DEFAULT_PROFILE, ...p, notice_hours: 0, days_ahead: 400 }, await szBusy(id), saNow(szDeps.now()), q.minutes, { day: q.day }, 80) });
});
// A booking the owner takes (phone, walk-in); they may double-book on purpose
slotza.post("/bookings", async (c) => {
  const id = c.get("me").business_id;
  const b = z.object({ name: plain(60).pipe(z.string().min(1, "Enter the customer's name.")), phone: z.string().trim().max(20).default(""), service: plain(50).pipe(z.string().min(1, "Choose a service.")), start: Slot, minutes: z.number().int().min(5).max(720), note: plain(300).default(""), force: z.boolean().default(false) }).parse(await c.req.json());
  const phone = b.phone ? phoneE164(b.phone) : "";
  if (b.phone && !phone) throw new SzError(400, "That phone number doesn't look right.");
  const bid = await szBook(id, { name: b.name, phone: phone ?? "", service: b.service, start: b.start, minutes: b.minutes, source: "manual", note: b.note }, b.force);
  if (!bid) throw new SzError(409, "That clashes with another booking or time off. Save anyway?");
  return c.json({ ok: true, id: bid });
});
slotza.post("/bookings/:id/cancel", async (c) => {
  const id = c.get("me").business_id, bk = await get<SzBooking>(`SELECT ${BK_COLS} FROM sz_bookings WHERE id=? AND business_id=?`, c.req.param("id") ?? "", id);
  if (!bk) throw new SzError(404, "That booking isn't here.");
  const { tell } = z.object({ tell: z.boolean().default(true) }).parse(await c.req.json());
  if (await szCancel(id, bk.id) && tell && bk.phone) {
    const r = (await szRow(id))!;
    await szDeps.notify(id, bk.phone, `Sorry, ${r.name} had to cancel your ${bk.service} on ${fmtSlot(bk.start)}. Please book a new time.`, "").catch(() => {});
  }
  return c.json({ ok: true });
});
slotza.post("/blocks", async (c) => {
  const id = c.get("me").business_id, b = z.object({ start: Slot, end: Slot, reason: plain(80).default("") }).parse(await c.req.json());
  if (b.end <= b.start) throw new SzError(400, "The end must be after the start.");
  await run("INSERT INTO sz_blocks (id, business_id, start, end, reason, created_at) VALUES (?,?,?,?,?,?)", newId("szx"), id, b.start, b.end, b.reason, now());
  await szBump(id);
  return c.json({ ok: true });
});
slotza.delete("/blocks/:id", async (c) => {
  const id = c.get("me").business_id;
  await run("DELETE FROM sz_blocks WHERE id=? AND business_id=?", c.req.param("id") ?? "", id);
  await szBump(id);
  return c.json({ ok: true });
});
