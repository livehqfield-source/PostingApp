// Capture (public/apps/capture): "Get the sound from this link". Cloudflare can't run yt-dlp, so the old
// Render server does the download (src/linkFetch.ts). So that nobody uses that server as a free downloader,
// Capture first gets a one-time ticket here, for one link, good for 10 minutes. Both servers share the database.
import { Hono, type Context } from "hono";
import { z } from "zod";
import { get, run } from "./db.js";
import { newToken } from "./security.js";

export { LINK_SCHEMA } from "./linkSchema.js";

/** Where the downloader runs (the Render server, see src/server.ts). */
export const FETCH_SERVER = (process.env.LINK_FETCH_URL || "https://livehq-j0ak.onrender.com").replace(/\/$/, "");
export const TICKET_MINUTES = 10;

const HOSTS = /(^|\.)(tiktok\.com|instagram\.com|youtube\.com|youtu\.be|facebook\.com|fb\.watch)$/i;
/** Only public video links from the platforms Capture is for. Returns a clean https URL or throws. */
export function cleanLink(raw: string): string {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { throw new LinkError(400, "That doesn't look like a link."); }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new LinkError(400, "That doesn't look like a link.");
  if (!HOSTS.test(u.hostname)) throw new LinkError(400, "Paste a TikTok, Instagram, YouTube or Facebook video link.");
  u.protocol = "https:"; u.hash = "";
  return u.toString();
}

export class LinkError extends Error { constructor(public status: 400 | 404 | 409 | 410 | 413 | 429 | 502 | 503 | 504, msg: string) { super(msg); } }
const ipOf = (c: Context) => (c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for") ?? "local").split(",")[0].trim();
const tries = new Map<string, { n: number; at: number }>();

export const linkPublic = new Hono();
linkPublic.onError((err, c) => {
  if (err instanceof LinkError) return c.json({ error: err.message }, err.status);
  if (err instanceof z.ZodError || err instanceof SyntaxError) return c.json({ error: "Send the link as JSON." }, 400);
  console.error(err);
  return c.json({ error: "Something went wrong on our side. Try again." }, 500);
});

linkPublic.post("/ticket", async (c) => {
  const ip = ipOf(c), t = tries.get(ip);
  if (t && Date.now() - t.at < 3_600_000) { if (t.n >= 20) throw new LinkError(429, "That's 20 links in an hour, the most for now. Try again later, or use Listen to a tab."); t.n++; }
  else { if (tries.size > 5000) tries.clear(); tries.set(ip, { n: 1, at: Date.now() }); }
  const { url } = z.object({ url: z.string().max(600) }).parse(await c.req.json());
  const clean = cleanLink(url);
  const id = newToken().replace(/[^A-Za-z0-9]/g, "").slice(0, 32);
  await run("INSERT INTO link_tickets (id, url, ip, created_at) VALUES (?,?,?,?)", id, clean, ip, new Date().toISOString());
  await run("DELETE FROM link_tickets WHERE created_at < ?", new Date(Date.now() - 86_400_000).toISOString());
  return c.json({ ticket: id, server: FETCH_SERVER, expiresInMinutes: TICKET_MINUTES });
});

/** Used once by the downloader: the ticket's link, if the ticket is new and unused. */
export async function useTicket(id: string): Promise<string> {
  if (!/^[A-Za-z0-9]{16,40}$/.test(id)) throw new LinkError(400, "That download ticket isn't valid.");
  const since = new Date(Date.now() - TICKET_MINUTES * 60_000).toISOString();
  const row = await get<{ url: string }>("SELECT url FROM link_tickets WHERE id=? AND used=0 AND created_at > ?", id, since);
  if (!row) throw new LinkError(410, "That download ticket has expired. Press the button again.");
  const r = await run("UPDATE link_tickets SET used=1 WHERE id=? AND used=0", id);
  if (!r.changes) throw new LinkError(410, "That download ticket was already used. Press the button again.");
  return row.url;
}
