import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_PATH = ":memory:";
process.env.LIVEHQ_NO_LISTEN = "1";
process.env.ALLOW_SIGNUP = "1"; // tests make several accounts
process.env.GOOGLE_CLIENT_ID = "test-client";
process.env.GOOGLE_CLIENT_SECRET = "test-secret";
process.env.PUBLIC_URL = "https://livehq.test";

// A pretend Google: records calls and answers like the real APIs.
const calls: { method: string; url: string; headers: Headers; body?: string }[] = [];
let keepPrivate = false;
// Videos as YouTube Studio has them.
const inDays = (d: number) => new Date(Date.now() + d * 864e5).toISOString();
let studio: any[] = [];
let comments: any[] = [];
let commentsForbidden = false;
const comment = (id: string, videoId: string, text: string, at: string) => ({ id: "t" + id, snippet: { videoId, totalReplyCount: 1, topLevelComment: { id, snippet: {
  authorDisplayName: "Viewer " + id, authorProfileImageUrl: "https://yt3.ggpht.com/u" + id, authorChannelUrl: "https://www.youtube.com/@v" + id, textDisplay: text, textOriginal: text, likeCount: 2, publishedAt: at } } } });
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
  if (url.includes("/youtube/v3/commentThreads?")) return commentsForbidden
    ? json({ error: { code: 403, message: "Request had insufficient authentication scopes.", errors: [{ reason: "insufficientPermissions" }] } }, 403)
    : json({ items: comments });
  if (url.includes("/youtube/v3/comments?part=snippet") && method === "POST") return json({ id: "reply1" });
  if (url.includes("/youtube/v3/channels?part=contentDetails")) return json({ items: [{ contentDetails: { relatedPlaylists: { uploads: "UU1" } } }] });
  if (url.includes("/youtube/v3/playlistItems?")) return json({ items: studio.map((v) => ({ contentDetails: { videoId: v.id } })) });
  if (url.includes("/youtube/v3/videos?part=snippet,status,statistics")) return json({ items: studio });
  if (url.includes("/youtube/v3/channels?part=statistics")) return json({ items: [{ statistics: { subscriberCount: "1520" } }] });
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

test("videos scheduled or published in YouTube Studio appear on the calendar, read-only", async () => {
  keepPrivate = false;
  studio = [
    { id: "pub1", snippet: { title: "Old upload", description: "Watch this", publishedAt: inDays(-3), thumbnails: { medium: { url: "https://i.ytimg.com/pub1.jpg" } } }, status: { privacyStatus: "public" }, statistics: { likeCount: "12", commentCount: "3" } },
    { id: "sch1", snippet: { title: "Friday drop", publishedAt: inDays(-1) }, status: { privacyStatus: "private", publishAt: inDays(2) } },
    { id: "prv1", snippet: { title: "Unfinished", publishedAt: inDays(-1) }, status: { privacyStatus: "private" } },
  ];
  const a = client();
  await a("POST", "/api/auth/signup", { name: "Cy", email: "cy@example.com", password: "correct horse" });
  const brand = (await a("POST", "/api/brands", { name: "Story" })).json.id;
  // A video LiveHQ itself uploaded must not show twice
  const s0 = await a("GET", "/api/oauth/youtube/start?brand=" + brand);
  await a("GET", `/api/oauth/youtube/callback?code=c&state=${new URL(s0.location).searchParams.get("state")}`);
  const range = "/api/posts?from=" + encodeURIComponent(inDays(-30)) + "&to=" + encodeURIComponent(inDays(30));
  let posts = (await a("GET", range)).json;
  assert.deepEqual(posts.map((p: any) => [p.youtube.videoId, p.status, p.source]).sort(), [["pub1", "published", "yt"], ["sch1", "scheduled", "yt"]]);
  const pub = posts.find((p: any) => p.youtube.videoId === "pub1");
  assert.equal(pub.youtube.thumbnail, "https://i.ytimg.com/pub1.jpg");
  assert.equal(pub.targets[0].likes, 12);
  assert.equal(pub.targets[0].url, "https://youtu.be/pub1");
  assert.equal((await a("PATCH", "/api/posts/" + pub.id, { text: "x" })).status, 409);
  assert.equal((await a("DELETE", "/api/posts/" + pub.id)).status, 409);

  // Changes in Studio are picked up; LiveHQ's own uploads aren't duplicated; scheduler leaves imported posts alone
  const own = (await a("POST", "/api/posts", { brandId: brand, text: "Made here", platforms: ["yt"], scheduledAt: inDays(1) })).json;
  await a("POST", `/api/posts/${own.id}/youtube/upload`, { size: 4 });
  await a("PUT", `/api/posts/${own.id}/youtube/chunk`, undefined, { "content-type": "application/octet-stream", "x-livehq-upload": "1", "x-offset": "0" }, new Uint8Array(4));
  studio[1].status.publishAt = inDays(3);
  studio.push({ id: "vid1", snippet: { title: "Made here", publishedAt: inDays(0) }, status: { privacyStatus: "private", publishAt: inDays(1) } });
  const acct = (await a("GET", "/api/accounts")).json[0];
  const sync = await a("POST", `/api/accounts/${acct.id}/sync`, {});
  assert.equal(sync.json.found, 3);
  posts = (await a("GET", range)).json;
  assert.equal(posts.length, 3); // pub1, sch1 and the LiveHQ post (not a copy of vid1)
  assert.equal(new Date(posts.find((p: any) => p.youtube?.videoId === "sch1").scheduledAt).toISOString().slice(0, 10), inDays(3).slice(0, 10));

  const all = await a("POST", "/api/sync-all", {});
  assert.deepEqual({ ...all.json, next: !!all.json.next }, { channels: 1, scheduled: 2, published: 1, errors: [], next: true });

  // Disconnecting the channel removes its imported videos
  await a("DELETE", "/api/accounts/" + acct.id);
  posts = (await a("GET", range)).json;
  assert.deepEqual(posts.map((p: any) => p.id), [own.id]);
});

test("new comments on a channel's videos are counted and listed", async () => {
  studio = [{ id: "pub1", snippet: { title: "Old upload", publishedAt: inDays(-3) }, status: { privacyStatus: "public" }, statistics: {} }];
  comments = [comment("c1", "pub1", "Great video!", inDays(-2))];
  const a = client();
  await a("POST", "/api/auth/signup", { name: "Di", email: "di@example.com", password: "correct horse" });
  const brand = (await a("POST", "/api/brands", { name: "Story" })).json.id;
  const s0 = await a("GET", "/api/oauth/youtube/start?brand=" + brand);
  await a("GET", `/api/oauth/youtube/callback?code=c&state=${new URL(s0.location).searchParams.get("state")}`);
  let acct = (await a("GET", "/api/accounts")).json[0];
  assert.equal(acct.new_comments, 0); // existing comments at connect time aren't "new"
  assert.equal(JSON.stringify(acct).includes("Great video"), false); // the list isn't sent with every page load

  await new Promise((r) => setTimeout(r, 5));
  comments = [comment("c2", "pub1", "When is part 2?", new Date().toISOString()), ...comments];
  await a("POST", `/api/accounts/${acct.id}/sync`, {});
  acct = (await a("GET", "/api/accounts")).json[0];
  assert.equal(acct.new_comments, 1);
  const list = (await a("GET", `/api/accounts/${acct.id}/comments`)).json;
  assert.equal(list.inbox, "https://studio.youtube.com/channel/UC1/comments/inbox");
  assert.deepEqual(list.comments.map((c: any) => [c.text, c.isNew, c.postTitle]), [["When is part 2?", true, "Old upload"], ["Great video!", false, "Old upload"]]);
  assert.equal(list.comments[0].url, "https://www.youtube.com/watch?v=pub1&lc=c2");
  await a("POST", `/api/accounts/${acct.id}/comments/seen`, {});
  assert.equal((await a("GET", "/api/accounts")).json[0].new_comments, 0);
});

test("a missing comments permission doesn't stop videos syncing, and says to reconnect", async () => {
  studio = [{ id: "pubX", snippet: { title: "Still synced", publishedAt: inDays(-1) }, status: { privacyStatus: "public" }, statistics: {} }];
  commentsForbidden = true;
  const a = client();
  await a("POST", "/api/auth/signup", { name: "Ed", email: "ed@example.com", password: "correct horse" });
  const brand = (await a("POST", "/api/brands", { name: "Story" })).json.id;
  const s0 = await a("GET", "/api/oauth/youtube/start?brand=" + brand);
  assert.match(new URL(s0.location).searchParams.get("scope")!, /youtube\.force-ssl/);
  await a("GET", `/api/oauth/youtube/callback?code=c&state=${new URL(s0.location).searchParams.get("state")}`);
  const r = (await a("POST", "/api/sync-all", {})).json;
  assert.equal(r.published, 1);
  assert.match(r.errors[0], /Click Reconnect/);
  const posts = (await a("GET", "/api/posts?from=" + encodeURIComponent(inDays(-30)))).json;
  assert.equal(posts[0].youtube.videoId, "pubX");
  assert.match((await a("GET", "/api/accounts")).json[0].last_error, /Reconnect/);
  // Reconnecting with the permission clears the problem
  commentsForbidden = false;
  const s1 = await a("GET", "/api/oauth/youtube/start?brand=" + brand);
  await a("GET", `/api/oauth/youtube/callback?code=c&state=${new URL(s1.location).searchParams.get("state")}`);
  const acc = (await a("GET", "/api/accounts")).json;
  assert.equal(acc.length, 1);
  assert.equal(acc[0].last_error, null);
});

test("Add a YouTube channel creates the client from the channel, and never twice", async () => {
  commentsForbidden = false; studio = []; comments = [];
  const a = client();
  await a("POST", "/api/auth/signup", { name: "Fi", email: "fi@example.com", password: "correct horse" });
  for (let i = 0; i < 2; i++) {
    const s = await a("GET", "/api/oauth/youtube/start?brand=new");
    assert.equal(s.status, 302);
    const cb = await a("GET", `/api/oauth/youtube/callback?code=c&state=${new URL(s.location).searchParams.get("state")}`);
    assert.match(cb.location, /connected=YouTube/);
  }
  const brands = (await a("GET", "/api/brands")).json;
  assert.deepEqual(brands.map((b: any) => b.name), ["Studio Channel"]);
  const accts = (await a("GET", "/api/accounts")).json;
  assert.equal(accts.length, 1);
  assert.equal(accts[0].brand_id, brands[0].id);
});

test("the Comments page lists every channel's comments still waiting for a reply, and replies go to YouTube", async () => {
  commentsForbidden = false;
  studio = [{ id: "v9", snippet: { title: "Big video", publishedAt: inDays(-3) }, status: { privacyStatus: "public" }, statistics: {} }];
  const answered = comment("c8", "v9", "Already answered", inDays(-1));
  (answered as any).replies = { comments: [{ snippet: { authorChannelId: { value: "UC1" } } }] };
  const own = comment("c7", "v9", "Pinned by me", inDays(-1));
  (own.snippet.topLevelComment.snippet as any).authorChannelId = { value: "UC1" };
  comments = [comment("c9", "v9", "Love this!", inDays(-1)), comment("c10", "v9", "Part 2?", inDays(-1)), answered, own];
  const a = client();
  await a("POST", "/api/auth/signup", { name: "Gi", email: "gi@example.com", password: "correct horse" });
  const s = await a("GET", "/api/oauth/youtube/start?brand=new");
  await a("GET", `/api/oauth/youtube/callback?code=c&state=${new URL(s.location).searchParams.get("state")}`);
  let page = (await a("GET", "/api/comments")).json;
  assert.equal(page.length, 1);
  assert.equal(page[0].channel, "Studio Channel");
  assert.equal(page[0].canReply, true);
  assert.deepEqual(page[0].comments.map((c: any) => [c.text, c.postTitle]), [["Love this!", "Big video"], ["Part 2?", "Big video"]]);
  assert.equal((await a("GET", "/api/accounts")).json[0].unreplied, 2);

  const r = await a("POST", `/api/accounts/${page[0].accountId}/comments/c9/reply`, { text: "Thank you!" });
  assert.equal(r.status, 200);
  const sent = calls.filter((c) => c.method === "POST" && c.url.includes("/youtube/v3/comments?part=snippet")).at(-1)!;
  assert.deepEqual(JSON.parse(sent.body!), { snippet: { parentId: "c9", textOriginal: "Thank you!" } });
  await a("POST", `/api/accounts/${page[0].accountId}/comments/c10/done`, {});
  page = (await a("GET", "/api/comments")).json;
  assert.equal(page[0].comments.length, 0);
  assert.equal((await a("POST", `/api/accounts/${page[0].accountId}/comments/c10/reply`, { text: " " })).status, 400);
});
