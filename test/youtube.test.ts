import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_PATH = ":memory:";
process.env.LIVEHQ_NO_LISTEN = "1";
process.env.GOOGLE_CLIENT_ID = "test-client";
process.env.GOOGLE_CLIENT_SECRET = "test-secret";
process.env.PUBLIC_URL = "https://livehq.test";

// A pretend Google: records calls and answers like the real APIs.
const calls: { method: string; url: string; headers: Headers; body?: string }[] = [];
let keepPrivate = false;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!/googleapis\.com|google\.com/.test(url)) return realFetch(input, init);
  const method = init?.method ?? "GET", headers = new Headers(init?.headers);
  const body = typeof init?.body === "string" ? init.body : init?.body instanceof URLSearchParams ? init.body.toString() : undefined;
  calls.push({ method, url, headers, body });
  const json = (o: unknown, status = 200, h: Record<string, string> = {}) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", ...h } });
  if (url.startsWith("https://oauth2.googleapis.com/token")) return json({ access_token: "at", refresh_token: "rt", expires_in: 3600 });
  if (url.includes("/youtube/v3/channels?part=snippet")) return json({ items: [{ id: "UC1", snippet: { title: "Studio Channel", customUrl: "@studio", thumbnails: { medium: { url: "https://yt3.ggpht.com/logo" } } }, statistics: { subscriberCount: "1520", viewCount: "48211", videoCount: "37" } }] });
  if (url.includes("/upload/youtube/v3/videos?uploadType=resumable&part=")) return new Response(null, { status: 200, headers: { location: "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=abc" } });
  if (url.includes("upload_id=abc")) {
    const [, end, total] = headers.get("content-range")!.match(/bytes \d+-(\d+)\/(\d+)/)!;
    return Number(end) + 1 < Number(total) ? new Response(null, { status: 308, headers: { range: "bytes=0-" + end } }) : json({ id: "vid1" });
  }
  if (url.includes("/youtube/v3/videos?part=snippet,status") && method === "PUT") return json({ status: { privacyStatus: keepPrivate ? "private" : "public" } });
  return json({ error: { message: "unexpected " + url } }, 500);
}) as typeof fetch;

const { app } = await import("../src/server.ts");

function client() {
  const jar = new Map<string, string>();
  return async (method: string, path: string, body?: unknown, extra: Record<string, string> = {}, raw?: BodyInit) => {
    const res = await app.fetch(new Request("https://livehq.test" + path, {
      method, redirect: "manual",
      headers: { "content-type": "application/json", cookie: [...jar].map(([k, v]) => k + "=" + v).join("; "), ...extra },
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    }));
    for (const sc of res.headers.getSetCookie()) { const [kv] = sc.split(";"); const i = kv.indexOf("="); const v = kv.slice(i + 1); if (v) jar.set(kv.slice(0, i), v); else jar.delete(kv.slice(0, i)); }
    const text = await res.text();
    let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json, location: res.headers.get("location") ?? "" };
  };
}

test("connect a YouTube channel, upload a video in pieces, publish it", async () => {
  const a = client();
  await a("POST", "/api/auth/signup", { name: "Ana", email: "ana@example.com", password: "correct horse" });
  const brand = (await a("POST", "/api/brands", { name: "Studio" })).json.id;
  const me = await a("GET", "/api/me");
  assert.equal(me.json.platforms.find((p: any) => p.id === "yt").availability, "live");

  // Sign in with Google
  const start = await a("GET", "/api/oauth/youtube/start?brand=" + brand);
  assert.equal(start.status, 302);
  const g = new URL(start.location);
  assert.equal(g.host, "accounts.google.com");
  assert.equal(g.searchParams.get("redirect_uri"), "https://livehq.test/api/oauth/youtube/callback");
  assert.equal((await a("GET", "/api/oauth/youtube/callback?code=c&state=wrong")).location.includes("error="), true);
  const start2 = await a("GET", "/api/oauth/youtube/start?brand=" + brand);
  const cb = await a("GET", `/api/oauth/youtube/callback?code=c&state=${new URL(start2.location).searchParams.get("state")}`);
  assert.match(cb.location, /connected=YouTube/);
  const accts = (await a("GET", "/api/accounts")).json;
  assert.equal(accts.length, 1);
  assert.equal(accts[0].handle, "Studio Channel");
  assert.equal(JSON.stringify(accts).includes('"rt"'), false); // token never sent to the browser
  assert.deepEqual({ ...accts[0].profile, updatedAt: "x" }, { title: "Studio Channel", handle: "@studio", avatar: "https://yt3.ggpht.com/logo", url: "https://www.youtube.com/@studio", subscribers: 1520, views: 48211, videos: 37, updatedAt: "x" });

  // Connecting the same channel again updates it instead of adding a duplicate
  const start3 = await a("GET", "/api/oauth/youtube/start?brand=" + brand);
  await a("GET", `/api/oauth/youtube/callback?code=c&state=${new URL(start3.location).searchParams.get("state")}`);
  assert.equal((await a("GET", "/api/accounts")).json.length, 1);

  // Post with a video, uploaded in two pieces
  const post = (await a("POST", "/api/posts", { brandId: brand, text: "Behind the scenes\nFull tour of the studio", platforms: ["yt"], scheduledAt: new Date(Date.now() + 864e5).toISOString(), status: "scheduled", youtubeTitle: "Studio tour" })).json;
  assert.equal(post.youtube.title, "Studio tour");
  assert.equal((await a("PUT", `/api/posts/${post.id}/youtube/chunk`, undefined, { "content-type": "application/octet-stream" }, new Uint8Array(4))).status, 400); // CSRF guard
  assert.equal((await a("POST", `/api/posts/${post.id}/youtube/upload`, { size: 10, type: "video/mp4" })).status, 200);
  const init = calls.find((c) => c.url.includes("uploadType=resumable&part="))!;
  assert.equal(JSON.parse(init.body!).status.privacyStatus, "private");
  assert.equal(JSON.parse(init.body!).snippet.title, "Studio tour");
  const up = { "content-type": "application/octet-stream", "x-livehq-upload": "1" };
  const c1 = await a("PUT", `/api/posts/${post.id}/youtube/chunk`, undefined, { ...up, "x-offset": "0" }, new Uint8Array(6));
  assert.deepEqual(c1.json, { received: 6 });
  const c2 = await a("PUT", `/api/posts/${post.id}/youtube/chunk`, undefined, { ...up, "x-offset": "6" }, new Uint8Array(4));
  assert.equal(c2.json.videoId, "vid1");
  const listed = (await a("GET", "/api/posts")).json.find((p: any) => p.id === post.id);
  assert.deepEqual(listed.youtube, { videoId: "vid1", title: "Studio tour", uploading: false });

  // Publishing makes the video public
  const pub = (await a("POST", `/api/posts/${post.id}/publish-now`, {})).json;
  assert.equal(pub.status, "published");
  assert.equal(pub.targets[0].url, "https://youtu.be/vid1");
  const upd = calls.find((c) => c.method === "PUT" && c.url.includes("/youtube/v3/videos?part=snippet,status"))!;
  assert.equal(JSON.parse(upd.body!).status.privacyStatus, "public");
});

test("a video YouTube keeps private is reported clearly", async () => {
  keepPrivate = true;
  const a = client();
  await a("POST", "/api/auth/signup", { name: "Ben", email: "ben@example.com", password: "correct horse" });
  const brand = (await a("POST", "/api/brands", { name: "B" })).json.id;
  const s = await a("GET", "/api/oauth/youtube/start?brand=" + brand);
  await a("GET", `/api/oauth/youtube/callback?code=c&state=${new URL(s.location).searchParams.get("state")}`);
  const post = (await a("POST", "/api/posts", { brandId: brand, text: "Hello", platforms: ["yt"], scheduledAt: new Date(Date.now() + 864e5).toISOString() })).json;
  const noVideo = (await a("POST", `/api/posts/${post.id}/publish-now`, {})).json;
  assert.match(noVideo.targets[0].error, /No video attached/);
  await a("POST", `/api/posts/${post.id}/youtube/upload`, { size: 4 });
  await a("PUT", `/api/posts/${post.id}/youtube/chunk`, undefined, { "content-type": "application/octet-stream", "x-livehq-upload": "1", "x-offset": "0" }, new Uint8Array(4));
  const r = (await a("POST", `/api/posts/${post.id}/publish-now`, {})).json;
  assert.equal(r.status, "failed");
  assert.match(r.targets[0].error, /kept the video private/);
});
