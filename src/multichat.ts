// Multi-chat plugin (public/plugins/multichat): the beta signup on HQ Live Games' Plugins tab,
// testers' access codes (TikTok chat runs on the owner's Euler Stream key, so it's for testers only),
// the "show on stream" relay between the chat dock and the overlay, and a Kick channel lookup.
// Twitch chat is read straight from Twitch in the streamer's browser and YouTube with the streamer's own key,
// so neither goes through here.
import { recordConsent } from "./beta.js";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { all, get, newId, run } from "./db.js";
import { newToken, clientIp } from "./security.js";

export const MULTICHAT_SCHEMA = [
  "CREATE TABLE IF NOT EXISTS mc_testers (id TEXT PRIMARY KEY, name TEXT NOT NULL, handle TEXT NOT NULL DEFAULT '', platforms TEXT NOT NULL DEFAULT '', contact TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', code TEXT UNIQUE, waitlist INTEGER NOT NULL DEFAULT 0, revoked INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS mc_pins (room TEXT PRIMARY KEY, payload TEXT NOT NULL, at TEXT NOT NULL)",
].join(";\n") + ";";

/** Beta day: no spot limit any more; the waitlist column stays for older rows. */
export const MC_BETA_DAY = "2027-01-04";
export const PLATFORMS = ["TikTok", "Twitch", "YouTube", "Kick", "Other"] as const;

export class McError extends Error { constructor(public status: 400 | 401 | 403 | 404 | 409 | 429 | 502, msg: string) { super(msg); } }
const onError = (err: Error, c: Context) => {
  if (err instanceof McError) return c.json({ error: err.message }, err.status);
  if (err instanceof z.ZodError) return c.json({ error: err.issues.map((i) => i.message).join(" ") }, 400);
  if (err instanceof SyntaxError) return c.json({ error: "Send JSON." }, 400);
  console.error(err);
  return c.json({ error: "Something went wrong on our side. Try again." }, 500);
};
const now = () => new Date().toISOString();
const ipOf = clientIp;
const tries = new Map<string, { n: number; at: number }>();
function limit(key: string, max: number, minutes: number, msg: string) {
  const t = tries.get(key);
  if (t && Date.now() - t.at < minutes * 60_000) { if (t.n >= max) throw new McError(429, msg); t.n++; }
  else { if (tries.size > 5000) tries.clear(); tries.set(key, { n: 1, at: Date.now() }); }
}
const plain = (max: number) => z.string().trim().max(max).refine((v) => !/[<>]/.test(v), "Please use plain text.");
const cleanCode = (s: string) => s.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 20);

/** A tester's code that is still good, for TikTok access (see /api/tiktok/token). */
export async function testerByCode(code: string) {
  const c = cleanCode(code);
  if (!c) return undefined;
  const t = await get<{ id: string; name: string }>("SELECT id, name FROM mc_testers WHERE code=? AND revoked=0 AND waitlist=0", c);
  if (t) return t;
  // The owner's own code, from their beta page while logged in (see /api/beta-testers/preview)
  const own = (await get<{ value: string }>("SELECT value FROM meta WHERE key='mc_owner_code'"))?.value;
  return own && own === c ? { id: "owner", name: "Owner" } : undefined;
}

/* ---------- Public: signup, code check, show-on-stream relay, Kick lookup ---------- */
export const mcPublic = new Hono();
mcPublic.onError(onError);

mcPublic.get("/beta", (c) => c.json({ betaDay: MC_BETA_DAY }));

mcPublic.post("/beta", async (c) => {
  const b = z.object({
    name: plain(60).pipe(z.string().min(1, "Add your name.")),
    handle: plain(80).default(""),
    platforms: z.array(z.enum(PLATFORMS)).min(1, "Tick where you stream.").max(5),
    contact: plain(120).pipe(z.string().min(3, "Add a WhatsApp number, email or Discord name so we can reach you.")),
    note: plain(400).default(""),
    news: z.boolean().default(false),
    website: z.string().max(0, "Leave that field empty.").default(""), // honeypot
  }).parse(await c.req.json());
  limit("mcbeta:" + ipOf(c), 3, 60, "You've signed up already. WhatsApp +27 67 407 2899 if something went wrong.");
  const dupe = await get<{ code: string | null; waitlist: number }>("SELECT code, waitlist FROM mc_testers WHERE lower(contact)=lower(?) AND revoked=0", b.contact);
  await recordConsent(b.contact, "multichat", b.news, "Tell me when Multi-chat launches, and about other HQ Live products. Unsubscribe any time.");
  if (dupe) return c.json({ ok: true, again: true, waitlist: !!dupe.waitlist, code: dupe.code });
  const full = false;
  const code = full ? null : "MC-" + newToken().replace(/[^A-Za-z0-9]/g, "").slice(0, 8).toUpperCase();
  await run("INSERT INTO mc_testers (id, name, handle, platforms, contact, note, code, waitlist, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
    newId("mct"), b.name, b.handle.replace(/^@/, ""), b.platforms.join(","), b.contact, b.note, code, full ? 1 : 0, now());
  return c.json({ ok: true, waitlist: full, code });
});

mcPublic.get("/check", async (c) => {
  limit("mccheck:" + ipOf(c), 30, 10, "Too many tries. Wait a few minutes.");
  const t = await testerByCode(c.req.query("code") ?? "");
  return t ? c.json({ ok: true, name: t.name }) : c.json({ ok: false, error: "That tester code isn't valid. Copy it again from the signup page, or WhatsApp +27 67 407 2899." }, 404);
});

// "Show on stream": the chat dock posts the clicked message; the overlay (an OBS browser source) picks it up.
const Room = z.string().regex(/^[a-z0-9]{12,32}$/, "Bad overlay room.");
mcPublic.post("/pin/:room", async (c) => {
  const room = Room.parse(c.req.param("room"));
  limit("mcpin:" + room, 40, 1, "Slow down: at most 40 messages a minute on stream.");
  const m = z.object({
    platform: z.enum(["tiktok", "twitch", "youtube", "kick"]), name: z.string().max(80), text: z.string().max(600),
    color: z.string().max(20).default(""), kind: z.enum(["chat", "gift"]).default("chat"), avatar: z.string().max(400).default(""),
    clear: z.boolean().default(false),
  }).parse(await c.req.json());
  const payload = JSON.stringify({ ...m, id: newToken().slice(0, 10) });
  await run("INSERT INTO mc_pins (room, payload, at) VALUES (?,?,?) ON CONFLICT(room) DO UPDATE SET payload=excluded.payload, at=excluded.at", room, payload, now());
  return c.json({ ok: true });
});
mcPublic.get("/pin/:room", async (c) => {
  c.header("Cache-Control", "no-store");
  const room = Room.parse(c.req.param("room"));
  const r = await get<{ payload: string; at: string }>("SELECT payload, at FROM mc_pins WHERE room=?", room);
  return c.json(r ? { ...JSON.parse(r.payload), at: r.at } : { id: null });
});

// Kick's chat needs the channel's chatroom number. Kick's own site blocks browsers on other sites from asking,
// so we ask for them. If Kick turns us away too, the setup explains how to copy the number by hand.
mcPublic.get("/kick/:slug", async (c) => {
  const slug = z.string().regex(/^[A-Za-z0-9_-]{2,40}$/, "That doesn't look like a Kick username.").parse(c.req.param("slug")).toLowerCase();
  limit("mckick:" + ipOf(c), 30, 5, "Too many lookups. Wait a few minutes.");
  const r = await fetch(`https://kick.com/api/v2/channels/${slug}`, { headers: { accept: "application/json", "user-agent": "Mozilla/5.0 (compatible; HQLiveMultiChat/1.0)" } }).catch(() => null);
  if (!r) throw new McError(502, "Couldn't reach Kick.");
  if (r.status === 404) throw new McError(404, `There's no Kick channel called "${slug}". Use the name from your kick.com/NAME link.`);
  const j = r.ok ? (await r.json().catch(() => null)) as { id?: number; chatroom?: { id?: number }; livestream?: { viewer_count?: number; is_live?: boolean } | null } | null : null;
  if (!j?.chatroom?.id) throw new McError(502, "Kick didn't answer the lookup.");
  return c.json({ slug, channelId: j.id ?? null, chatroomId: j.chatroom.id, live: !!j.livestream?.is_live, viewers: j.livestream?.viewer_count ?? 0 });
});

/* ---------- Owner: the testers list (needs the backend login) ---------- */
export const mcOwner = new Hono();
mcOwner.onError(onError);
mcOwner.get("/", async (c) => c.json({ betaDay: MC_BETA_DAY, testers: await all("SELECT id, name, handle, platforms, contact, note, code, waitlist, revoked, created_at FROM mc_testers ORDER BY waitlist, created_at") }));
mcOwner.post("/:id/revoke", async (c) => {
  const r = await run("UPDATE mc_testers SET revoked=1 WHERE id=?", c.req.param("id"));
  if (!r.changes) throw new McError(404, "Tester not found.");
  return c.json({ ok: true });
});
mcOwner.post("/:id/accept", async (c) => {
  const t = await get<{ code: string | null }>("SELECT code FROM mc_testers WHERE id=?", c.req.param("id"));
  if (!t) throw new McError(404, "Tester not found.");
  const code = t.code ?? "MC-" + newToken().replace(/[^A-Za-z0-9]/g, "").slice(0, 8).toUpperCase();
  await run("UPDATE mc_testers SET waitlist=0, revoked=0, code=? WHERE id=?", code, c.req.param("id"));
  return c.json({ ok: true, code });
});
