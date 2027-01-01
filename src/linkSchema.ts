// Capture's one-time link tickets (src/linkTicket.ts). Its own file so db.ts can load it without a loop.
export const LINK_SCHEMA =
  "CREATE TABLE IF NOT EXISTS link_tickets (id TEXT PRIMARY KEY, url TEXT NOT NULL, ip TEXT NOT NULL DEFAULT '', used INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);";
