import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

process.env.DATABASE_PATH = ":memory:";
process.env.LIVEHQ_NO_LISTEN = "1";
process.env.YTDLP_PATH = "true"; // no yt-dlp download in tests
const { app, movedFrom } = await import("../src/server.ts");
const { fetchDeps, ytdlpArgs, explain } = await import("../src/linkFetch.ts");
const { cleanLink } = await import("../src/linkTicket.ts");

const ticket = async (url: string, ip = "10.5.0.1") => {
  const res = await app.fetch(new Request("http://localhost/api/link/ticket", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": ip }, body: JSON.stringify({ url }) }));
  return { status: res.status, json: (await res.json()) as any };
};
const fetchAudio = (t: string) => movedFrom(new Request("https://livehq-j0ak.onrender.com/link/audio?t=" + t));

test("link tickets: only video links from the supported sites", async () => {
  assert.equal(cleanLink("http://www.tiktok.com/@a/video/1#x"), "https://www.tiktok.com/@a/video/1");
  assert.equal((await ticket("https://example.com/video.mp4")).status, 400);
  assert.equal((await ticket("not a link")).status, 400);
  assert.equal((await ticket("file:///etc/passwd")).status, 400);
  const ok = await ticket("https://www.tiktok.com/@someone/video/123");
  assert.equal(ok.status, 200); assert.match(ok.json.ticket, /^[A-Za-z0-9]{32}$/); assert.match(ok.json.server, /^https:\/\//);
});

test("the Render downloader: one use per ticket, sends the sound, explains failures", async () => {
  const calls: string[][] = [];
  fetchDeps.ytdlp = async (args) => { calls.push(args); const out = args[args.indexOf("-o") + 1]; await writeFile(out.replace("%(ext)s", "m4a"), Buffer.from("fake-audio")); return { code: 0, stderr: "" }; };
  const t = (await ticket("https://youtu.be/dQw4w9WgXcQ", "10.5.0.2")).json.ticket;
  const r = await fetchAudio(t);
  assert.equal(r.status, 200); assert.equal(r.headers.get("content-type"), "audio/mp4"); assert.equal(r.headers.get("access-control-allow-origin"), "*");
  assert.equal(Buffer.from(await r.arrayBuffer()).toString(), "fake-audio");
  assert.equal(calls[0].at(-1), "https://youtu.be/dQw4w9WgXcQ"); // the ticket's link, never one from the request
  assert.equal((await fetchAudio(t)).status, 410); // used up
  assert.equal((await fetchAudio("nope")).status, 400);
  assert.equal((await fetchAudio("A".repeat(32))).status, 410);

  fetchDeps.ytdlp = async () => ({ code: 1, stderr: "ERROR: [youtube] x: Sign in to confirm you're not a bot" });
  const bad = await fetchAudio((await ticket("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "10.5.0.3")).json.ticket);
  assert.equal(bad.status, 502); assert.match(((await bad.json()) as any).error, /Listen to a tab/);
});

test("yt-dlp options and error wording", () => {
  const a = ytdlpArgs("https://www.tiktok.com/@a/video/1", "/tmp/x");
  assert.ok(a.includes("--no-playlist")); assert.ok(a.includes("--max-filesize")); assert.equal(a.at(-1), "https://www.tiktok.com/@a/video/1");
  assert.equal(explain("ERROR: video does not pass filter (duration <= 1800)").status, 413);
  assert.equal(explain("ERROR: This video is private").status, 404);
  assert.equal(explain("spawn yt-dlp ENOENT").status, 503);
});
