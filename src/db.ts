import { createClient, type InValue } from "@libsql/client";
import { migrateHome } from "./stocklyHome.js";
import { RINGZA_SCHEMA } from "./ringza.js";
import { SLOTZA_SCHEMA } from "./slotza.js";
import { MULTICHAT_SCHEMA } from "./multichat.js";
import { BETA_SCHEMA } from "./beta.js";
import { LINK_SCHEMA } from "./linkSchema.js";
import { BRIEFS_SCHEMA } from "./briefs.js";
import { TEAM_SCHEMA } from "./team.js";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createHash, randomBytes } from "node:crypto";

// Production: a Turso database (TURSO_DATABASE_URL + TURSO_AUTH_TOKEN), which keeps data
// even on hosts without permanent disks. Locally: a SQLite file in data/.
const REMOTE = process.env.TURSO_DATABASE_URL;
const LOCAL = process.env.DATABASE_PATH ?? "data/livehq.db";
if (!REMOTE && LOCAL !== ":memory:") mkdirSync(dirname(LOCAL), { recursive: true });

export const db = createClient(REMOTE
  ? { url: REMOTE, authToken: process.env.TURSO_AUTH_TOKEN }
  : { url: LOCAL === ":memory:" ? ":memory:" : "file:" + LOCAL });

const SCHEMA = `
CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, ai_enabled INTEGER NOT NULL DEFAULT 1,
  timezone TEXT NOT NULL DEFAULT 'UTC', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, pw_hash TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS brands (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL, color TEXT NOT NULL, demo INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, platform TEXT NOT NULL,
  handle TEXT NOT NULL, secret_enc TEXT, status TEXT NOT NULL DEFAULT 'ok', last_error TEXT,
  demo INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, text TEXT NOT NULL,
  platforms TEXT NOT NULL, scheduled_at TEXT NOT NULL, status TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
  demo INTEGER NOT NULL DEFAULT 0, published_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS posts_ws_time ON posts(workspace_id, scheduled_at);
CREATE INDEX IF NOT EXISTS posts_due ON posts(status, scheduled_at);
CREATE TABLE IF NOT EXISTS post_targets (
  id TEXT PRIMARY KEY, post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE, platform TEXT NOT NULL,
  account_id TEXT, status TEXT NOT NULL, external_id TEXT, url TEXT, error TEXT,
  likes INTEGER NOT NULL DEFAULT 0, reposts INTEGER NOT NULL DEFAULT 0, replies INTEGER NOT NULL DEFAULT 0,
  quotes INTEGER NOT NULL DEFAULT 0, metrics_at TEXT
);
CREATE TABLE IF NOT EXISTS reviews (
  token_hash TEXT PRIMARY KEY, post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  at TEXT NOT NULL, message TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS follower_snapshots (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, day TEXT NOT NULL, followers INTEGER NOT NULL,
  PRIMARY KEY (account_id, day)
);
`;

/** Creates and updates the tables. Runs only when this code changed since the last run (it checks one marker
 *  row first), so a fresh Cloudflare worker doesn't repeat thirty statements on every start. */
async function migrate() {
  await db.executeMultiple(SCHEMA);
  // Columns added after the first release.
  try { await db.execute("ALTER TABLE posts ADD COLUMN media TEXT"); } catch { /* already there */ }
  try { await db.execute("ALTER TABLE accounts ADD COLUMN profile TEXT"); } catch { /* already there */ }
  // Posts brought in from a network (e.g. videos scheduled in YouTube Studio): source = platform id.
  try { await db.execute("ALTER TABLE posts ADD COLUMN source TEXT"); } catch { /* already there */ }
  try { await db.execute("ALTER TABLE posts ADD COLUMN external_id TEXT"); } catch { /* already there */ }
  // Latest comments on a channel (JSON) and when they were last looked at.
  try { await db.execute("ALTER TABLE accounts ADD COLUMN comments TEXT"); } catch { /* already there */ }
  try { await db.execute("ALTER TABLE accounts ADD COLUMN comments_seen_at TEXT"); } catch { /* already there */ }
  // Comment ids marked done in LiveHQ (JSON array), so they leave the Comments page.
  try { await db.execute("ALTER TABLE accounts ADD COLUMN comments_done TEXT"); } catch { /* already there */ }
  // The network's own id for a connected account (Page id, user id), so it's never connected twice.
  try { await db.execute("ALTER TABLE accounts ADD COLUMN external_id TEXT"); } catch { /* already there */ }
  // A sign-in that found several accounts (e.g. Facebook Pages) waits here while you pick.
  await db.execute("CREATE TABLE IF NOT EXISTS oauth_pending (token_hash TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, brand_id TEXT NOT NULL, platform TEXT NOT NULL, data_enc TEXT NOT NULL, expires_at TEXT NOT NULL)");
  // Enquiries from the website's contact form. They go to the first (owner's) workspace.
  await db.execute("CREATE TABLE IF NOT EXISTS leads (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, name TEXT NOT NULL, business TEXT NOT NULL DEFAULT '', email TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', services TEXT NOT NULL DEFAULT '', message TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'new', created_at TEXT NOT NULL)");
  await db.execute("CREATE INDEX IF NOT EXISTS posts_external ON posts(workspace_id, source, external_id)");
  // Keys that let a helper (like Claude) use the API on the owner's behalf. Only the hash is stored.
  await db.execute("CREATE TABLE IF NOT EXISTS api_keys (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, user_id TEXT NOT NULL, name TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE, hint TEXT NOT NULL, created_at TEXT NOT NULL, last_used_at TEXT)");
  // Photos attached to posts. Served publicly at /m/<id> so Facebook and Instagram can fetch them.
  await db.execute("CREATE TABLE IF NOT EXISTS media_files (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, mime TEXT NOT NULL, data BLOB NOT NULL, created_at TEXT NOT NULL)");
  // Website visitor stats (no cookies, no IP addresses): see siteStats.ts
  await db.execute("CREATE TABLE IF NOT EXISTS site_visits (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, kind TEXT NOT NULL, path TEXT NOT NULL, source TEXT NOT NULL, device TEXT NOT NULL, visitor TEXT NOT NULL)");
  await db.execute("CREATE INDEX IF NOT EXISTS site_visits_at ON site_visits(at)");
  // Games: breakdowns Claude wrote from a game's link (see games.ts)
  await db.execute("CREATE TABLE IF NOT EXISTS game_reports (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, url TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', report TEXT NOT NULL DEFAULT '', prompt TEXT NOT NULL DEFAULT '', error TEXT, created_at TEXT NOT NULL, finished_at TEXT)");
  // The Roblox place a game breakdown is being built in (JSON {placeId, universeId}), set on the Games page.
  try { await db.execute("ALTER TABLE game_reports ADD COLUMN roblox TEXT"); } catch { /* already there */ }
  // Find clients: businesses found on OpenStreetMap, their check and the email waiting to be sent (see prospects.ts)
  await db.execute("CREATE TABLE IF NOT EXISTS prospects (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, osm_id TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, town TEXT NOT NULL, area TEXT NOT NULL DEFAULT '', website TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, overall REAL, rating TEXT, subject TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', error TEXT, created_at TEXT NOT NULL, checked_at TEXT, sent_at TEXT, UNIQUE (workspace_id, osm_id))");
  await db.execute("CREATE INDEX IF NOT EXISTS prospects_status ON prospects(status, created_at)");
  // TikTok LIVE games: the TikTok username the games connect to, and the Euler Stream key (encrypted) they use (see tiktokLive.ts)
  await db.execute("CREATE TABLE IF NOT EXISTS tiktok_live (workspace_id TEXT PRIMARY KEY, username TEXT NOT NULL, euler_key_enc TEXT, euler_account INTEGER, updated_at TEXT NOT NULL)");
  await db.execute("CREATE INDEX IF NOT EXISTS tiktok_live_user ON tiktok_live(username)");
  // TikTok LIVE games for other streamers: a self-serve trial (or paid access) per TikTok username, using the owner's Euler key
  // Invite links for creators: the 7-day pass starts on the first click (see /api/tiktok/invite/open)
  await db.execute("CREATE TABLE IF NOT EXISTS tiktok_invites (code TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, label TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, opened_at TEXT, expires_at TEXT, username TEXT, clicks INTEGER NOT NULL DEFAULT 0, last_click TEXT)");
  // One row per LIVE a game ran on (heartbeats from public/tiktok/shared/tiktok-cloud.js): how long, and what the viewers did
  await db.execute("CREATE TABLE IF NOT EXISTS tiktok_streams (id TEXT PRIMARY KEY, username TEXT NOT NULL, game TEXT NOT NULL, started_at TEXT NOT NULL, last_at TEXT NOT NULL, peak_viewers INTEGER NOT NULL DEFAULT 0, likes INTEGER NOT NULL DEFAULT 0, comments INTEGER NOT NULL DEFAULT 0, gifts INTEGER NOT NULL DEFAULT 0, diamonds INTEGER NOT NULL DEFAULT 0, follows INTEGER NOT NULL DEFAULT 0, shares INTEGER NOT NULL DEFAULT 0, players INTEGER NOT NULL DEFAULT 0)");
  await db.execute("CREATE INDEX IF NOT EXISTS tiktok_streams_user ON tiktok_streams(username, started_at)");
  // An invite can unlock one game only (null = all games); the creator's pass keeps that limit.
  try { await db.execute("ALTER TABLE tiktok_invites ADD COLUMN game TEXT"); } catch { /* already there */ }
  // A shared invite: one link for several creators (max_uses people); each creator's 7 days start when they enter their username.
  try { await db.execute("ALTER TABLE tiktok_invites ADD COLUMN max_uses INTEGER"); } catch { /* already there */ }
  // What creators think of a game, from the feedback form on the games page.
  await db.execute("CREATE TABLE IF NOT EXISTS tiktok_feedback (id TEXT PRIMARY KEY, invite TEXT, username TEXT NOT NULL, game TEXT NOT NULL DEFAULT '', rating INTEGER NOT NULL, liked TEXT NOT NULL DEFAULT '', improve TEXT NOT NULL DEFAULT '', would_pay TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)");
  await db.execute("CREATE TABLE IF NOT EXISTS tiktok_streamers (username TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', email TEXT NOT NULL, plan TEXT NOT NULL DEFAULT 'trial', expires_at TEXT NOT NULL, created_at TEXT NOT NULL)");
  try { await db.execute("ALTER TABLE tiktok_streamers ADD COLUMN games TEXT"); } catch { /* already there */ }
  try { await db.execute("ALTER TABLE tiktok_streamers ADD COLUMN invite TEXT"); } catch { /* already there */ }
  try { await db.execute("ALTER TABLE tiktok_streamers ADD COLUMN overlays_until TEXT"); } catch { /* already there */ }
  await db.execute("CREATE TABLE IF NOT EXISTS overlay_keys (code TEXT PRIMARY KEY, theme TEXT NOT NULL, buyer TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0)");
  // Gumroad products that sell an Advanced theme (theme "*" = every theme). Buyers get a Gumroad license key that works as a theme key.
  // Stockly's household tables and Ringza's tables (src/ringza.ts) in the same single call
  await migrateHome((sql) => db.executeMultiple(sql + "\n" + RINGZA_SCHEMA + "\n" + SLOTZA_SCHEMA + "\n" + BRIEFS_SCHEMA + "\n" + TEAM_SCHEMA + "\n" + MULTICHAT_SCHEMA + "\n" + LINK_SCHEMA + "\n" + BETA_SCHEMA));
  // Stockly's shared product catalogue (src/stockly.ts): key is "brand name size" tidied, so the same product isn't saved twice.
  await db.execute("CREATE TABLE IF NOT EXISTS stockly_products (id TEXT PRIMARY KEY, key TEXT NOT NULL UNIQUE, name TEXT NOT NULL, brand TEXT NOT NULL DEFAULT '', size TEXT NOT NULL DEFAULT '', category TEXT NOT NULL, barcode TEXT NOT NULL DEFAULT '', image TEXT NOT NULL DEFAULT '', source TEXT NOT NULL, uses INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)");
  await db.execute("CREATE INDEX IF NOT EXISTS stockly_products_barcode ON stockly_products (barcode)");
  await db.execute("CREATE TABLE IF NOT EXISTS fridgee_usage (day TEXT NOT NULL, who TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, who))");
  await db.execute("CREATE TABLE IF NOT EXISTS gumroad_products (product_id TEXT PRIMARY KEY, theme TEXT NOT NULL, url TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)");
}
// Includes the Stockly and Ringza table lists (other files), so changing them re-runs the setup too
const SCHEMA_KEY = createHash("sha256").update(SCHEMA + migrate.toString() + migrateHome.toString() + RINGZA_SCHEMA + SLOTZA_SCHEMA + BRIEFS_SCHEMA + TEAM_SCHEMA + MULTICHAT_SCHEMA + LINK_SCHEMA + BETA_SCHEMA).digest("hex").slice(0, 16);
let readyP: Promise<void> | null = null;
/** Resolves once the schema exists. Every query waits for it. Started by the first query, not at load
 *  (Cloudflare doesn't allow network calls while a worker is loading). */
export function ready(): Promise<void> {
  return (readyP ??= (async () => {
    if (!REMOTE && LOCAL !== ":memory:") await db.execute("PRAGMA journal_mode = WAL");
    await db.execute("PRAGMA foreign_keys = ON");
    await db.execute("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
    const row = await db.execute({ sql: "SELECT value FROM meta WHERE key='schema'", args: [] });
    if (row.rows[0]?.[0] === SCHEMA_KEY) return;
    await migrate();
    await db.execute({ sql: "INSERT INTO meta (key, value) VALUES ('schema', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", args: [SCHEMA_KEY] });
  })().catch((e) => { readyP = null; throw e; }));
}

export const now = () => new Date().toISOString();

/** Photos and videos are saved with the address the app had when they were uploaded (e.g. the old
 *  onrender.com one). This points them at the app's current address (PUBLIC_URL), so Facebook, Instagram
 *  and TikTok can still fetch them after a move. */
export function localMedia(media: string | null): string | null {
  const base = (process.env.PUBLIC_URL ?? "").replace(/\/$/, "");
  return media && base ? media.replace(/https?:\/\/[^"\/]+\/m\//g, base + "/m/") : media;
}

/** The next `n` accounts in turn, for jobs that do a few accounts per run (Cloudflare's free plan allows
 *  about 50 outside calls per run). Keeps its place in the meta table. */
export async function nextAccounts(job: string, n: number): Promise<AccountRow[]> {
  const list = await all<AccountRow>("SELECT * FROM accounts WHERE status='ok' AND demo=0 AND secret_enc IS NOT NULL ORDER BY id");
  if (list.length <= n) return list;
  const key = "cursor:" + job;
  const at = Number((await get<{ value: string }>("SELECT value FROM meta WHERE key=?", key))?.value ?? 0) % list.length;
  await run("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", key, String((at + n) % list.length));
  return [...list, ...list].slice(at, at + n);
}
export const newId = (prefix: string) => prefix + "_" + randomBytes(9).toString("base64url");

type Param = string | number | null | Uint8Array;
export type Stmt = [string, ...Param[]];
const toObj = <T>(rs: { columns: string[]; rows: ArrayLike<unknown>[] }): T[] =>
  rs.rows.map((r) => Object.fromEntries(rs.columns.map((c, i) => [c, r[i]])) as T);

export async function all<T>(sql: string, ...params: Param[]): Promise<T[]> {
  await ready();
  return toObj<T>(await db.execute({ sql, args: params as InValue[] }));
}
export async function get<T>(sql: string, ...params: Param[]): Promise<T | undefined> {
  return (await all<T>(sql, ...params))[0];
}
export async function run(sql: string, ...params: Param[]): Promise<{ changes: number }> {
  await ready();
  const rs = await db.execute({ sql, args: params as InValue[] });
  return { changes: rs.rowsAffected };
}
/** Runs the statements as one all-or-nothing transaction (and one network round trip on Turso). */
export async function tx(stmts: Stmt[]): Promise<void> {
  await ready();
  await db.batch(stmts.map(([sql, ...args]) => ({ sql, args: args as InValue[] })), "write");
}

export function logActivity(workspaceId: string, message: string) {
  return run("INSERT INTO activity (workspace_id, at, message) VALUES (?, ?, ?)", workspaceId, now(), message);
}

export interface PostRow {
  id: string; workspace_id: string; brand_id: string; text: string; platforms: string;
  scheduled_at: string; status: string; note: string; demo: number; published_at: string | null;
  created_at: string; updated_at: string;
  /** JSON, e.g. {"youtube":{"videoId":"…","title":"…"}} */
  media: string | null;
  /** Set for posts brought in from a network rather than made in LiveHQ; those are read-only here. */
  source?: string | null;
  external_id?: string | null;
}
export interface AccountRow {
  id: string; workspace_id: string; brand_id: string; platform: string; handle: string;
  secret_enc: string | null; status: string;
  /** JSON shown on the account card, e.g. logo, subscribers, views */
  profile?: string | null;
  comments?: string | null;
  comments_seen_at?: string | null; comments_done?: string | null; external_id?: string | null; last_error: string | null; demo: number; created_at: string;
}
export interface TargetRow {
  id: string; post_id: string; platform: string; account_id: string | null; status: string;
  external_id: string | null; url: string | null; error: string | null;
  likes: number; reposts: number; replies: number; quotes: number; metrics_at: string | null;
}
