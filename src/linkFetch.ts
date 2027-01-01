// The downloader for Capture's "Get the sound from this link", on the Render server (Node, with yt-dlp
// installed by the Dockerfile). It takes a one-time ticket from src/linkTicket.ts, downloads only the sound
// (or the smallest video that has sound) with yt-dlp, sends the file back and deletes it.
// The speech-to-text still happens in the visitor's browser.
import { spawn } from "node:child_process";
import { chmod, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LinkError, useTicket } from "./linkTicket.js";

export const MAX_MINUTES = 30;
export const MAX_MB = 80;
const RUN_SECONDS = 150;
let running = 0;
const MAX_RUNNING = 2; // Render's small server: two downloads at once

export type YtResult = { code: number; stderr: string };

/** yt-dlp's official standalone build (no Python needed). Render may build without the Dockerfile, so the
 *  server fetches it itself at start-up when it isn't installed, fresh on every start so it keeps up with sites. */
const RELEASE = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux";
const canRun = (bin: string) => new Promise<boolean>((ok) => { const p = spawn(bin, ["--version"], { stdio: "ignore" }); p.on("error", () => ok(false)); p.on("close", (c) => ok(c === 0)); });
let ready: Promise<string> | null = null;
export function ensureYtdlp(): Promise<string> {
  ready ??= (async () => {
    if (process.env.YTDLP_PATH) return process.env.YTDLP_PATH;
    if (await canRun("yt-dlp")) return "yt-dlp";
    const dest = join(tmpdir(), "yt-dlp");
    try {
      const r = await fetch(RELEASE, { redirect: "follow" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      await writeFile(dest + ".new", Buffer.from(await r.arrayBuffer()));
      await chmod(dest + ".new", 0o755); await rename(dest + ".new", dest);
      console.log("yt-dlp downloaded for Capture's link fetcher");
    } catch (e) { console.error("Couldn't download yt-dlp:", e); }
    if (await canRun(dest)) return dest;
    ready = null; // try again on the next request
    return "yt-dlp";
  })();
  return ready;
}
export const fetchDeps = {
  useTicket,
  /** Runs yt-dlp. Replaced in tests. */
  async ytdlp(args: string[], timeoutMs: number): Promise<YtResult> {
    const bin = await ensureYtdlp();
    return new Promise((resolve) => {
      const p = spawn(bin, args, { stdio: ["ignore", "ignore", "pipe"] });
      let stderr = "";
      p.stderr.on("data", (d) => { if (stderr.length < 20_000) stderr += String(d); });
      const t = setTimeout(() => { p.kill("SIGKILL"); stderr += "\nHQ_TIMEOUT"; }, timeoutMs);
      p.on("error", (e) => { clearTimeout(t); resolve({ code: 127, stderr: String(e) }); });
      p.on("close", (code) => { clearTimeout(t); resolve({ code: code ?? 1, stderr }); });
    });
  },
};

export function ytdlpArgs(url: string, outDir: string): string[] {
  return [
    // Sound only when the site offers it, else the smallest video with sound: no ffmpeg needed either way
    "-f", "bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio/best[height<=480]/best",
    "--no-playlist", "--no-part", "--no-mtime", "--no-progress", "--no-warnings",
    "--match-filters", `duration <= ${MAX_MINUTES * 60}`,
    "--max-filesize", `${MAX_MB}M`,
    "--js-runtimes", "node", // YouTube needs a JavaScript runtime; Node is already in the image
    "-o", join(outDir, "audio.%(ext)s"),
    url,
  ];
}

/** yt-dlp's error, in words a visitor can act on. */
export function explain(stderr: string): LinkError {
  const s = stderr;
  if (/HQ_TIMEOUT/.test(s)) return new LinkError(504, "That video took too long to fetch. Try a shorter one, or use Listen to a tab.");
  if (/does not pass filter|duration/i.test(s)) return new LinkError(413, `That video is longer than ${MAX_MINUTES} minutes, the most for a link. Use Listen to a tab for longer videos.`);
  if (/File is larger than max-filesize|max-filesize/i.test(s)) return new LinkError(413, `That video is too big to fetch (over ${MAX_MB} MB). Use Listen to a tab instead.`);
  if (/Sign in to confirm|not a bot|confirm your age|age-restricted|login required|log in|rate-limit|rate limit|HTTP Error 429/i.test(s)) return new LinkError(502, "That site didn't let our server fetch this video. Use Listen to a tab instead: it works with any video you can play.");
  if (/private|unavailable|removed|does not exist|not found|404/i.test(s)) return new LinkError(404, "That video is private, deleted or not available. Check the link.");
  if (/Unsupported URL/i.test(s)) return new LinkError(400, "Capture can't fetch that kind of link. Paste the link of one video.");
  if (/ENOENT|spawn/i.test(s)) return new LinkError(503, "The link fetcher isn't set up on the server yet. Use Listen to a tab for now.");
  return new LinkError(502, "Couldn't fetch the sound from that link. Try again, or use Listen to a tab.");
}

const TYPES: Record<string, string> = { m4a: "audio/mp4", mp4: "video/mp4", webm: "audio/webm", mp3: "audio/mpeg", ogg: "audio/ogg", opus: "audio/ogg", aac: "audio/aac", wav: "audio/wav", mov: "video/quicktime" };

const cors = { "access-control-allow-origin": "*", "access-control-expose-headers": "content-disposition", "cache-control": "no-store" };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });

/** Handles /link/* on the Render server; null for anything else. */
export async function linkFetch(req: Request): Promise<Response | null> {
  const u = new URL(req.url);
  if (!u.pathname.startsWith("/link/")) return null;
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...cors, "access-control-allow-methods": "GET", "access-control-max-age": "86400" } });
  if (u.pathname === "/link/ping") { const bin = await ensureYtdlp(); return json(200, { ok: true, busy: running >= MAX_RUNNING, ready: bin !== "yt-dlp" || await canRun("yt-dlp") }); }
  if (u.pathname !== "/link/audio" || req.method !== "GET") return json(404, { error: "Not found." });
  let dir = "";
  try {
    if (running >= MAX_RUNNING) throw new LinkError(503, "The link fetcher is busy with other videos. Try again in a minute.");
    const url = await fetchDeps.useTicket(u.searchParams.get("t") ?? "");
    running++;
    try {
      dir = await mkdtemp(join(tmpdir(), "link-"));
      const r = await fetchDeps.ytdlp(ytdlpArgs(url, dir), RUN_SECONDS * 1000);
      const files = (await readdir(dir)).filter((f) => f.startsWith("audio."));
      if (r.code !== 0 || !files.length) { console.error("yt-dlp failed:", url, r.code, r.stderr.slice(-800)); throw explain(r.stderr || "no file"); }
      const name = files[0], ext = name.split(".").pop()!.toLowerCase();
      const body = await readFile(join(dir, name));
      if (body.length > MAX_MB * 1048576) throw new LinkError(413, `That video is too big to fetch (over ${MAX_MB} MB). Use Listen to a tab instead.`);
      return new Response(body, { status: 200, headers: { ...cors, "content-type": TYPES[ext] ?? "application/octet-stream", "content-disposition": `attachment; filename="link-audio.${ext}"` } });
    } finally { running--; }
  } catch (e) {
    if (e instanceof LinkError) return json(e.status, { error: e.message });
    console.error(e);
    return json(500, { error: "Something went wrong on our side. Try again." });
  } finally { if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {}); }
}
