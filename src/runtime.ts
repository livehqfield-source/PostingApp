// What differs between the two places LiveHQ runs: a normal Node server (src/server.ts, npm start)
// and Cloudflare Workers (worker/index.ts). Each fills these in at start-up; src/app.ts uses them.
import type { Context, Handler } from "hono";

export const runtime = {
  /** "node" locally, "worker" on Cloudflare. */
  host: "node" as "node" | "worker",
  /** Answers with one of the files in public/ (app.html, login.html, ...). */
  serveFile: null as null | ((path: string) => Handler),
  /** Cloudflare's own AI, where it's connected (textAi.ts decides when it's used). */
  textAi: null as null | ((q: { system: string; user: string; maxTokens: number }) => Promise<string | null>),
  /** Reads one public web page (public addresses only, at most 1 MB). */
  readPage: null as null | ((url: string) => Promise<{ url: string; html: string }>),
  /** The website's rating checker (it loads differently on each host). */
  ratePresence: null as null | ((input: { name: string; website?: string; facebook?: string; instagram?: string; tiktok?: string }) => Promise<unknown>),
};

/** Lets work carry on after the reply has gone (emails, clean-ups). Cloudflare stops a request's leftover
 *  work unless it's handed over with waitUntil; Node simply keeps running it. */
export function later(c: Context, work: Promise<unknown>) {
  const safe = work.catch((e) => console.error("background work failed:", e instanceof Error ? e.message : e));
  try { c.executionCtx.waitUntil(safe); } catch { /* Node: nothing to do */ }
}

/** A handler for one file in public/, looked up when a request comes in (the host sets runtime.serveFile at start-up,
 *  after the routes are made). */
export const serveFile = (path: string): Handler => {
  let h: Handler | null = null;
  return (c, next) => {
    if (!runtime.serveFile) throw new Error("runtime.serveFile isn't set");
    return (h ??= runtime.serveFile(path))(c, next);
  };
};
