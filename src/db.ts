import { createClient, type InValue } from "@libsql/client";
import { cfg } from "./config.js";
import { randomId } from "./security.js";

// Two storage backends behind one small interface:
//  - libSQL: Turso in production (TURSO_DATABASE_URL + TURSO_AUTH_TOKEN), or a local SQLite file / memory in Node.
//  - Cloudflare D1, when the Worker has a DB binding.
type Param = string | number | null;
export type Stmt = [string, ...Param[]];
interface Driver {
  exec(sql: string, args: Param[]): Promise<{ rows: Record<string, unknown>[]; changes: number }>;
  batch(stmts: Stmt[]): Promise<void>;
}

function libsqlDriver(): Driver {
  const remote = cfg("TURSO_DATABASE_URL");
  const local = cfg("DATABASE_PATH") ?? "data/livehq.db";
  const client = createClient(remote
    ? { url: remote, authToken: cfg("TURSO_AUTH_TOKEN") }
    : { url: local === ":memory:" ? ":memory:" : "file:" + local });
  return {
    async exec(sql, args) {
      const rs = await client.execute({ sql, args: args as InValue[] });
      return { rows: rs.rows.map((r) => Object.fromEntries(rs.columns.map((c, i) => [c, r[i]]))), changes: rs.rowsAffected };
    },
    async batch(stmts) {
      await client.batch(stmts.map(([sql, ...args]) => ({ sql, args: args as InValue[] })), "write");
    },
  };
}

export function d1Driver(d1: D1Database): Driver {
  return {
    async exec(sql, args) {
      const r = await d1.prepare(sql).bind(...args).all();
      return { rows: (r.results ?? []) as Record<string, unknown>[], changes: r.meta?.changes ?? 0 };
    },
    async batch(stmts) {
      await d1.batch(stmts.map(([sql, ...args]) => d1.prepare(sql).bind(...args)));
    },
  };
}

let driver: Driver | null = null;
let readyP: Promise<void> | null = null;
/** Use a Cloudflare D1 database instead of libSQL (called by the Worker when a DB binding exists). */
export function useD1(d1: D1Database) {
  if (!driver) driver = d1Driver(d1);
}
function ready(): Promise<Driver> {
  driver ??= libsqlDriver();
  const d = driver;
  readyP ??= (async () => {
    const stmts = SCHEMA.split(";").map((x) => x.trim()).filter(Boolean).map((x) => [x] as Stmt);
    await d.batch(stmts);
    for (const col of ["session_enc TEXT", "metrics_checked_at TEXT"]) {
      try { await d.exec(`ALTER TABLE accounts ADD COLUMN ${col}`, []); } catch { /* already there */ }
    }
  })().catch((e) => { readyP = null; throw e; });
  return readyP.then(() => d);
}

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

export const now = () => new Date().toISOString();
export const newId = (prefix: string) => prefix + "_" + randomId();

export async function all<T>(sql: string, ...params: Param[]): Promise<T[]> {
  return (await (await ready()).exec(sql, params)).rows as T[];
}
export async function get<T>(sql: string, ...params: Param[]): Promise<T | undefined> {
  return (await all<T>(sql, ...params))[0];
}
export async function run(sql: string, ...params: Param[]): Promise<{ changes: number }> {
  const r = await (await ready()).exec(sql, params);
  return { changes: r.changes };
}
/** Runs the statements as one all-or-nothing batch (one network round trip). */
export async function tx(stmts: Stmt[]): Promise<void> {
  if (stmts.length) await (await ready()).batch(stmts);
}
export function logActivity(workspaceId: string, message: string) {
  return run("INSERT INTO activity (workspace_id, at, message) VALUES (?, ?, ?)", workspaceId, now(), message);
}

export interface PostRow {
  id: string; workspace_id: string; brand_id: string; text: string; platforms: string;
  scheduled_at: string; status: string; note: string; demo: number; published_at: string | null;
  created_at: string; updated_at: string;
}
export interface AccountRow {
  id: string; workspace_id: string; brand_id: string; platform: string; handle: string;
  secret_enc: string | null; session_enc: string | null; metrics_checked_at: string | null; status: string; last_error: string | null; demo: number; created_at: string;
}
export interface TargetRow {
  id: string; post_id: string; platform: string; account_id: string | null; status: string;
  external_id: string | null; url: string | null; error: string | null;
  likes: number; reposts: number; replies: number; quotes: number; metrics_at: string | null;
}
