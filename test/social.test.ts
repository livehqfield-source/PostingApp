import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_PATH = ":memory:";
process.env.LIVEHQ_NO_LISTEN = "1";
process.env.ALLOW_SIGNUP = "1"; // tests make several accounts
process.env.PUBLIC_URL = "https://livehq.test";
process.env.META_APP_ID = "meta-id"; process.env.META_APP_SECRET = "meta-secret";
process.env.INSTAGRAM_APP_ID = "ig-id"; process.env.INSTAGRAM_APP_SECRET = "ig-secret";
process.env.THREADS_APP_ID = "th-id"; process.env.THREADS_APP_SECRET = "th-secret";
process.env.TIKTOK_CLIENT_KEY = "tt-key"; process.env.TIKTOK_CLIENT_SECRET = "tt-secret";
// LinkedIn keys are added in its own test, to check the setup guide first.

let ttStrict = 0, ttOpenId = "open1", ttFull = false, ttStatus: { status: string; fail_reason?: string } = { status: "PROCESSING_UPLOAD" };
// Pretend networks: record calls, answer like the real APIs.
const calls: { method: string; url: string; headers: Headers; body: string }[] = [];
const ago = (h: number) => new Date(Date.now() - h * 36e5).toISOString();
const json = (o: unknown, status = 200, h: Record<string, string> = {}) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", ...h } });
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!/facebook\.com|instagram\.com|threads\.net|tiktok(apis)?\.com|linkedin\.com/.test(url)) return realFetch(input, init);
  const method = init?.method ?? "GET", body = typeof init?.body === "string" ? init.body : "";
  calls.push({ method, url, headers: new Headers(init?.headers), body });
  const u = new URL(url), path = u.pathname;
  // Facebook
  if (path.endsWith("/oauth/access_token") && u.host === "graph.facebook.com") return json({ access_token: u.searchParams.get("grant_type") ? "fb-long" : "fb-short" });
  if (path.endsWith("/me/accounts")) return json({ data: [
    { id: "p1", name: "Midnight Archives", access_token: "page1", username: "midnight", link: "https://facebook.com/midnight", picture: { data: { url: "https://pic/p1" } }, followers_count: 950, fan_count: 900 },
    { id: "p2", name: "Other Client", access_token: "page2", followers_count: 10 } ] });
  if (path.endsWith("/p1/posts") && u.searchParams.get("fields")!.startsWith("id,permalink_url,comments")) return json({ data: [{ id: "p1_10", permalink_url: "https://fb/p1_10", comments: { data: [
    { id: "c1", message: "Love this page", created_time: ago(1), from: { id: "u1", name: "Sam" }, like_count: 1 },
    { id: "c2", message: "Answered already", created_time: ago(2), from: { id: "u2", name: "Lee" }, comments: { data: [{ from: { id: "p1" } }] } } ] } }] });
  if (path.endsWith("/p1/posts")) return json({ data: [{ id: "p1_10", message: "Episode 4 is live!\nWatch now", created_time: ago(5), permalink_url: "https://fb/p1_10", likes: { summary: { total_count: 12 } }, comments: { summary: { total_count: 2 } }, shares: { count: 3 } }] });
  if (path.endsWith("/p1/scheduled_posts")) return json({ data: [{ id: "p1_11", message: "Coming Friday", scheduled_publish_time: Math.floor(Date.now() / 1000) + 3 * 86400 }] });
  if (path.endsWith("/p1/feed") && method === "POST") return json({ id: "p1_99" });
  if (path.endsWith("/p1/photos") && method === "POST") return json({ id: "ph1", post_id: "p1_77" });
  if (path.endsWith("/c1/comments") && method === "POST") return json({ id: "r1" });
  if (path.endsWith("/p1")) return json({ id: "p1", name: "Midnight Archives", username: "midnight", followers_count: 951, fan_count: 900 });
  // Instagram
  if (u.host === "api.instagram.com" && path === "/oauth/access_token") return json({ data: [{ access_token: "ig-short", user_id: "17841", permissions: "x" }] });
  if (u.host === "graph.instagram.com" && path === "/access_token") return json({ access_token: "ig-long", expires_in: 5184000 });
  if (u.host === "graph.instagram.com" && path.endsWith("/me")) return json({ user_id: "17841", username: "midnight.archives", name: "Midnight Archives", followers_count: 4200, media_count: 80, profile_picture_url: "https://pic/ig" });
  if (u.host === "graph.instagram.com" && path.endsWith("/me/media")) return json({ data: [{ id: "m1", caption: "Behind the scenes", media_type: "IMAGE", media_url: "https://img/m1", permalink: "https://instagram.com/p/m1", timestamp: ago(30), like_count: 40, comments_count: 2 }] });
  if (u.host === "graph.instagram.com" && path.endsWith("/m1/comments")) return json({ data: [
    { id: "ic1", text: "So good", username: "fan1", timestamp: ago(3), like_count: 0 },
    { id: "ic2", text: "Thanks all", username: "midnight.archives", timestamp: ago(2) } ] });
  // Threads
  if (u.host === "graph.threads.net" && path === "/oauth/access_token") return json({ access_token: "th-short", user_id: "t1" });
  if (u.host === "graph.threads.net" && path === "/access_token") return json({ access_token: "th-long", expires_in: 5184000 });
  if (u.host === "graph.threads.net" && path.endsWith("/me/threads_insights")) return json({ data: [{ name: "followers_count", total_value: { value: 300 } }] });
  if (u.host === "graph.threads.net" && path.endsWith("/me/threads") && method === "POST") return json({ id: "container1" });
  if (u.host === "graph.threads.net" && path.endsWith("/me/threads_publish")) return json({ id: "thread1" });
  if (u.host === "graph.threads.net" && path.endsWith("/me/threads")) return json({ data: [] });
  if (u.host === "graph.threads.net" && path.endsWith("/me")) return json({ id: "t1", username: "midnight", name: "Midnight Archives" });
  if (u.host === "graph.threads.net" && path.endsWith("/thread1")) return json({ permalink: "https://threads.net/@midnight/post/1" });
  // TikTok
  if (path === "/v2/oauth/token/" && ttStrict) { // like the real one: each renewal replaces both tokens
    if (new URLSearchParams(body).get("refresh_token") !== "rt" + ttStrict) return json({ error: "invalid_grant", error_description: "Refresh token is invalid or expired." }, 400);
    ttStrict++; return json({ access_token: "at" + ttStrict, refresh_token: "rt" + ttStrict, open_id: ttOpenId, expires_in: 7200 });
  }
  if (ttStrict && u.host === "open.tiktokapis.com" && new Headers(init?.headers).get("authorization") !== "Bearer at" + ttStrict) return json({ error: { code: "access_token_invalid", message: "The access token is invalid" } }, 401);
  if (path === "/v2/oauth/token/") return json({ access_token: "tt-at", refresh_token: "tt-rt", open_id: ttOpenId, expires_in: 86400 });
  if (path === "/v2/user/info/") return json({ data: { user: { open_id: "open1", display_name: "Midnight", username: "midnight", follower_count: 12000, likes_count: 99000, video_count: 45 } }, error: { code: "ok" } });
  if (path === "/v2/post/publish/inbox/video/init/" && method === "POST") return json({ data: { publish_id: "pub_1", upload_url: "https://open-upload.tiktokapis.com/upload/?id=1" }, error: { code: "ok" } });
  if (url.startsWith("https://open-upload.tiktokapis.com/upload/") && method === "PUT") return new Response(null, { status: 201 });
  if (path === "/v2/post/publish/creator_info/query/") return ttFull ? json({ data: {}, error: { code: "spam_risk_too_many_posts", message: "Too many posts" } }, 403)
    : json({ data: { creator_nickname: "Midnight", creator_username: "midnight", privacy_level_options: ["PUBLIC_TO_EVERYONE", "SELF_ONLY"], comment_disabled: false, duet_disabled: true, stitch_disabled: false, max_video_post_duration_sec: 60 }, error: { code: "ok" } });
  if (path === "/v2/post/publish/video/init/" && method === "POST") return json({ data: { publish_id: "direct_1", upload_url: "https://open-upload.tiktokapis.com/upload/?id=2" }, error: { code: "ok" } });
  if (path === "/v2/post/publish/status/fetch/") return json({ data: ttStatus, error: { code: "ok" } });
  if (path === "/v2/video/list/") return json({ data: { videos: [{ id: "v1", title: "Clip one", create_time: Math.floor(Date.now() / 1000) - 7200, share_url: "https://tiktok.com/v1", like_count: 500, comment_count: 20, share_count: 7 }] }, error: { code: "ok" } });
  // LinkedIn
  if (path === "/oauth/v2/accessToken") return json({ access_token: "li-at", expires_in: 5184000 });
  if (path === "/v2/userinfo") return json({ sub: "abc", name: "Dee Writer", picture: "https://pic/li" });
  if (path === "/rest/posts") return new Response(null, { status: 201, headers: { "x-restli-id": "urn:li:share:123" } });
  return json({ error: { message: "unexpected " + url } }, 500);
}) as typeof fetch;

const { app } = await import("../src/server.ts");
const { publishDue } = await import("../src/scheduler.ts");
const { run } = await import("../src/db.ts");
const { encrypt } = await import("../src/security.ts");

function client() {
  const jar = new Map<string, string>();
  return async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const raw = body instanceof Uint8Array;
    const res = await app.fetch(new Request("https://livehq.test" + path, {
      method, redirect: "manual",
      headers: { "content-type": "application/json", ...headers, cookie: [...jar].map(([k, v]) => k + "=" + v).join("; ") },
      body: body === undefined ? undefined : raw ? (body as BodyInit) : JSON.stringify(body),
    }));
    if (raw || path.startsWith("/m/")) return { status: res.status, json: null as any, location: "", bytes: new Uint8Array(await res.arrayBuffer()), type: res.headers.get("content-type") ?? "" };
    for (const sc of res.headers.getSetCookie()) { const [kv] = sc.split(";"); const i = kv.indexOf("="); const v = kv.slice(i + 1); if (v) jar.set(kv.slice(0, i), v); else jar.delete(kv.slice(0, i)); }
    const text = await res.text();
    let j: any = null; try { j = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json: j, location: res.headers.get("location") ?? "" };
  };
}
async function signIn(a: ReturnType<typeof client>, pid: string, brand: string) {
  const s = await a("GET", `/api/oauth/start/${pid}?brand=${brand}`);
  assert.equal(s.status, 302);
  const to = new URL(s.location);
  const cbPath = new URL(to.searchParams.get("redirect_uri")!).pathname;
  return { to, cb: await a("GET", `${cbPath}?code=c&state=${to.searchParams.get("state")}`) };
}
const range = "/api/posts?from=" + encodeURIComponent(new Date(Date.now() - 30 * 864e5).toISOString()) + "&to=" + encodeURIComponent(new Date(Date.now() + 30 * 864e5).toISOString());

test("Facebook: sign in, pick the client's Page, see its posts, comments and publish", async () => {
  const a = client();
  await a("POST", "/api/auth/signup", { name: "Mo", email: "mo@example.com", password: "correct horse" });
  const brand = (await a("POST", "/api/brands", { name: "Midnight Archives Live" })).json.id;
  const fb = (await a("GET", "/api/me")).json.platforms.find((p: any) => p.id === "fb");
  assert.equal(fb.availability, "live");

  const { to, cb } = await signIn(a, "fb", brand);
  assert.equal(to.host, "www.facebook.com");
  assert.match(to.searchParams.get("scope")!, /pages_manage_posts/);
  assert.equal(to.searchParams.get("redirect_uri"), "https://livehq.test/api/oauth/cb/meta");
  // Two Pages: LiveHQ asks which is this client's
  const token = new URL(cb.location, "https://x").searchParams.get("pick")!;
  assert.ok(token);
  const pend = (await a("GET", "/api/oauth/pending/" + token)).json;
  assert.deepEqual(pend.options.map((o: any) => o.title), ["Midnight Archives", "Other Client"]);
  assert.equal(pend.brand, "Midnight Archives Live");
  assert.deepEqual((await a("POST", "/api/oauth/pending/" + token, { ids: ["p1"] })).json.connected, ["Midnight Archives"]);
  assert.equal((await a("GET", "/api/oauth/pending/" + token)).status, 404); // used up

  const accts = (await a("GET", "/api/accounts")).json;
  assert.equal(accts.length, 1);
  assert.equal(accts[0].platform, "fb");
  assert.equal(accts[0].profile.followers, 950);
  assert.equal(accts[0].unreplied, 1); // "Answered already" has the Page's reply

  const posts = (await a("GET", range)).json;
  assert.deepEqual(posts.map((p: any) => [p.source, p.status, p.remote.title]).sort(), [["fb", "published", "Episode 4 is live!"], ["fb", "scheduled", "Coming Friday"]]);
  assert.equal(posts.find((p: any) => p.status === "published").targets[0].reposts, 3);

  const page = (await a("GET", "/api/comments")).json;
  assert.deepEqual(page[0].comments.map((c: any) => c.text), ["Love this page"]);
  assert.equal(page[0].canReply, true);
  assert.equal((await a("POST", `/api/accounts/${accts[0].id}/comments/c1/reply`, { text: "Thanks Sam!" })).status, 200);
  assert.match(calls.at(-1)!.body, /message=Thanks\+Sam%21/);

  // Publish a LiveHQ post to the Page
  const p = (await a("POST", "/api/posts", { brandId: brand, text: "Hello Facebook", platforms: ["fb"], scheduledAt: new Date(Date.now() + 3600e3).toISOString() })).json;
  const r = (await a("POST", `/api/posts/${p.id}/publish-now`, {})).json;
  assert.equal(r.status, "published");
  assert.equal(r.targets[0].url, "https://www.facebook.com/p1_99");
  // A post with a photo goes to the Page as a photo post, and Facebook fetches the photo from LiveHQ
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
  const ph = (await a("POST", "/api/posts", { brandId: brand, text: "Hello with a photo", platforms: ["fb"], scheduledAt: new Date(Date.now() + 3600e3).toISOString() })).json;
  assert.equal((await a("PUT", `/api/posts/${ph.id}/image`, new Uint8Array([1, 2]), { "content-type": "image/gif", "x-livehq-upload": "1" })).status, 400);
  assert.equal((await a("PUT", `/api/posts/${ph.id}/image`, png, { "content-type": "image/png", "x-livehq-upload": "1" })).status, 200);
  const withPhoto = (await a("GET", range)).json.find((x: any) => x.id === ph.id);
  assert.match(withPhoto.image.url, /^https:\/\/livehq\.test\/m\/im_[\w-]+\.png$/);
  const served = await client()("GET", new URL(withPhoto.image.url).pathname); // public, no login
  assert.equal(served.status, 200);
  assert.equal(served.type, "image/png");
  assert.deepEqual([...served.bytes!], [...png]);
  const r2 = (await a("POST", `/api/posts/${ph.id}/publish-now`, {})).json;
  assert.equal(r2.targets[0].url, "https://www.facebook.com/p1_77");
  const sentPhoto = calls.findLast((x) => x.url.includes("/p1/photos"))!;
  assert.match(sentPhoto.body, new RegExp("url=" + encodeURIComponent(withPhoto.image.url).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(sentPhoto.body, /message=Hello\+with\+a\+photo/);
  // Removing the photo stops serving it
  const p3 = (await a("POST", "/api/posts", { brandId: brand, text: "Photo then none", platforms: ["fb"], scheduledAt: new Date(Date.now() + 3600e3).toISOString() })).json;
  await a("PUT", `/api/posts/${p3.id}/image`, png, { "content-type": "image/png", "x-livehq-upload": "1" });
  const u3 = (await a("GET", range)).json.find((x: any) => x.id === p3.id).image.url;
  assert.equal((await a("DELETE", `/api/posts/${p3.id}/image`)).status, 200);
  assert.equal((await client()("GET", new URL(u3).pathname)).status, 404);
  assert.equal((await a("GET", range)).json.find((x: any) => x.id === p3.id).image, null);

  // Its own post isn't imported a second time
  await a("POST", `/api/accounts/${accts[0].id}/sync`, {});

  // Connecting the same Page again doesn't duplicate it
  const again = await signIn(a, "fb", brand);
  const t2 = new URL(again.cb.location, "https://x").searchParams.get("pick")!;
  assert.equal((await a("GET", "/api/oauth/pending/" + t2)).json.options[0].connectedTo, "Midnight Archives Live");
  await a("POST", "/api/oauth/pending/" + t2, { ids: ["p1"] });
  assert.equal((await a("GET", "/api/accounts")).json.length, 1);
});

test("Instagram, Threads and TikTok: one sign-in each connects the account to the client", async () => {
  const a = client();
  await a("POST", "/api/auth/signup", { name: "Ny", email: "ny@example.com", password: "correct horse" });
  const brand = (await a("POST", "/api/brands", { name: "Midnight" })).json.id;

  const ig = await signIn(a, "ig", brand);
  assert.equal(ig.to.host, "www.instagram.com");
  assert.match(ig.cb.location, /connected=Instagram/);
  const th = await signIn(a, "th", brand);
  assert.equal(th.to.host, "threads.net");
  assert.match(th.cb.location, /connected=Threads/);
  const tt = await signIn(a, "tt", brand);
  assert.equal(tt.to.host, "www.tiktok.com");
  assert.equal(tt.to.searchParams.get("disable_auto_auth"), "1");
  assert.match(tt.cb.location, /connected=TikTok/);

  const accts = (await a("GET", "/api/accounts")).json;
  const by = (p: string) => accts.find((x: any) => x.platform === p);
  assert.equal(by("ig").profile.followers, 4200);
  assert.equal(by("th").profile.followers, 300);
  assert.deepEqual(by("tt").profile.stats.map((s: any) => s.label), ["Followers", "Likes", "Videos"]);
  assert.equal(by("ig").unreplied, 1); // fan1's comment; the account's own comment doesn't count

  const posts = (await a("GET", range)).json;
  assert.deepEqual(posts.map((p: any) => p.source).sort(), ["ig", "tt"]);

  // Instagram needs a photo; Threads posts text
  const p = (await a("POST", "/api/posts", { brandId: brand, text: "Text only", platforms: ["ig", "th"], scheduledAt: new Date(Date.now() + 3600e3).toISOString() })).json;
  const r = (await a("POST", `/api/posts/${p.id}/publish-now`, {})).json;
  assert.equal(r.status, "partial");
  assert.match(r.targets.find((t: any) => t.platform === "ig").error, /photo or video/);
  assert.equal(r.targets.find((t: any) => t.platform === "th").url, "https://threads.net/@midnight/post/1");

  // TikTok: needs a video; with sending switched on, the video goes to the TikTok inbox
  const t = (await a("POST", "/api/posts", { brandId: brand, text: "Clip", platforms: ["tt"], scheduledAt: new Date(Date.now() + 3600e3).toISOString() })).json;
  process.env.TIKTOK_UPLOAD = "1";
  const noVid = (await a("POST", `/api/posts/${t.id}/publish-now`, {})).json;
  assert.match(noVid.targets[0].error, /needs a video/);
  const t2 = (await a("POST", "/api/posts", { brandId: brand, text: "Clip", platforms: ["tt"], scheduledAt: new Date(Date.now() + 3600e3).toISOString() })).json;
  const vid = new Uint8Array(2048).fill(7);
  assert.equal((await a("PUT", `/api/posts/${t2.id}/clip`, new Uint8Array(4).fill(1), { "content-type": "image/gif", "x-livehq-upload": "1" })).status, 400);
  assert.equal((await a("PUT", `/api/posts/${t2.id}/clip`, vid, { "content-type": "video/mp4", "x-livehq-upload": "1" })).status, 200);
  const clipUrl = new URL((await a("GET", range)).json.find((p: any) => p.id === t2.id).clip.url);
  const served = await a("GET", clipUrl.pathname);
  assert.equal(served.status, 200);
  assert.equal(served.type, "video/mp4");
  const part = await a("GET", clipUrl.pathname, undefined, { range: "bytes=0-99" }); // how iPhones load videos
  assert.equal(part.status, 206);
  assert.equal(part.bytes!.length, 100);
  const sent = (await a("POST", `/api/posts/${t2.id}/publish-now`, {})).json;
  assert.equal(sent.status, "published");
  const init = calls.findLast((x) => x.url.includes("/inbox/video/init/"))!;
  assert.equal(JSON.parse(init.body).source_info.video_size, 2048);
  const put = calls.findLast((x) => x.url.includes("open-upload.tiktokapis.com"))!;
  assert.equal(put.headers.get("content-range"), "bytes 0-2047/2048");
  delete process.env.TIKTOK_UPLOAD;
});

test("TikTok Direct Post: the creator's own choices are sent, and TikTok's final answer is shown", async () => {
  const a = client();
  await a("POST", "/api/auth/signup", { name: "Di", email: "di@example.com", password: "correct horse" });
  const brand = (await a("POST", "/api/brands", { name: "Direct" })).json.id;
  process.env.TIKTOK_DIRECT = "1";
  assert.match((await signIn(a, "tt", brand)).cb.location, /connected=TikTok/);
  const at = new Date(Date.now() + 3600e3).toISOString(), direct = { mode: "direct", privacy: "PUBLIC_TO_EVERYONE", comment: true, duet: true };
  const make = async (tiktok: object, status = "scheduled") => a("POST", "/api/posts", { brandId: brand, text: "My title", platforms: ["tt"], scheduledAt: at, status, tiktok });
  assert.match((await make({ mode: "direct" })).json.error, /who can see/);
  assert.match((await make({ ...direct, disclose: true })).json.error, /disclosure/);
  assert.match((await make({ ...direct, privacy: "SELF_ONLY", disclose: true, branded: true })).json.error, /can't be private/);
  const send = async () => {
    const p = (await make(direct)).json;
    await a("PUT", `/api/posts/${p.id}/clip`, new Uint8Array(2048).fill(7), { "content-type": "video/mp4", "x-livehq-upload": "1" });
    return (await a("POST", `/api/posts/${p.id}/publish-now`, {})).json;
  };
  const sent = await send();
  assert.equal(sent.status, "published");
  const info = JSON.parse(calls.findLast((x) => x.url.endsWith("/publish/video/init/"))!.body).post_info;
  assert.deepEqual([info.title, info.privacy_level, info.disable_comment, info.disable_duet, info.disable_stitch], ["My title", "PUBLIC_TO_EVERYONE", false, true, true]);

  const status = async (id: string) => (await a("GET", `/api/posts/${id}/tiktok-status`)).json;
  assert.equal((await status(sent.id)).tiktok.result, undefined, "still processing");
  ttStatus = { status: "PUBLISH_COMPLETE" };
  assert.equal((await status(sent.id)).tiktok.result, "live");

  // Turned down by TikTok later: shown as failed with the reason, and it can be tried again
  ttStatus = { status: "FAILED", fail_reason: "duration_check_failed" };
  const bad = await send(), after = await status(bad.id);
  assert.equal(after.status, "failed");
  assert.match(after.targets[0].error, /duration check failed/);
  ttStatus = { status: "PROCESSING_UPLOAD" };
  const again = (await a("POST", `/api/posts/${bad.id}/publish-now`, {})).json;
  assert.equal(again.status, "published");
  assert.equal(again.tiktok.result, undefined);
  ttStatus = { status: "PUBLISH_COMPLETE" };
  await publishDue();
  assert.equal((await a("GET", range)).json.find((p: any) => p.id === bad.id).tiktok.result, "live", "the scheduler checks as well");

  // Moving from TikTok's Sandbox to Production: the same account comes back with a new id, and isn't added twice
  const ids = async () => (await a("GET", "/api/accounts")).json.filter((x: any) => x.platform === "tt").map((x: any) => x.id);
  const before = await ids();
  ttOpenId = "open-production";
  await signIn(a, "tt", brand); await signIn(a, "tt", brand);
  assert.equal(before.length, 1);
  assert.deepEqual(await ids(), before);
  ttOpenId = "open1";

  // Another copy of the app renewed the sign-in: this copy's tokens are out of date, and it carries on with the saved one
  const save = (rt: string) => run("UPDATE accounts SET secret_enc=? WHERE id=?", encrypt(JSON.stringify({ openId: "open-production", refreshToken: rt })), before[0]);
  const creator = () => a("GET", `/api/brands/${brand}/tiktok`);
  ttStrict = 5; await save("rt5");
  assert.equal((await creator()).json.nickname, "Midnight", "an old access token is renewed");
  assert.equal(ttStrict, 6);
  ttStrict = 9; await save("rt8"); setTimeout(() => void save("rt9"), 500); // the other copy is just about to save its new one
  assert.equal((await creator()).json.nickname, "Midnight", "a replaced refresh token is read again");
  ttStrict = 20;
  assert.match((await creator()).json.error, /Click Reconnect/, "really signed out is still reported");
  ttStrict = 0;

  ttFull = true;
  assert.match((await a("GET", `/api/brands/${brand}/tiktok`)).json.error, /try again later/);
  ttFull = false; delete process.env.TIKTOK_DIRECT;
});

test("LinkedIn: the setup guide shows the address to paste, then sign-in and posting work", async () => {
  const a = client();
  await a("POST", "/api/auth/signup", { name: "Li", email: "li@example.com", password: "correct horse" });
  const brand = (await a("POST", "/api/brands", { name: "Dee" })).json.id;
  let g = (await a("GET", "/api/setup/li")).json;
  assert.equal(g.ready, false);
  assert.equal(g.redirect, "https://livehq.test/api/oauth/cb/linkedin");
  assert.ok(g.steps.some((s: string) => s.includes("https://livehq.test/api/oauth/cb/linkedin")));
  assert.match(g.steps.at(-1), /LINKEDIN_CLIENT_ID/);
  assert.match((await a("GET", `/api/oauth/start/li?brand=${brand}`)).location, /error=.*switched/);

  process.env.LINKEDIN_CLIENT_ID = "li-id"; process.env.LINKEDIN_CLIENT_SECRET = "li-secret";
  g = (await a("GET", "/api/setup/li")).json;
  assert.equal(g.ready, true);
  const { to, cb } = await signIn(a, "li", brand);
  assert.equal(to.host, "www.linkedin.com");
  assert.match(cb.location, /connected=LinkedIn/);

  const p = (await a("POST", "/api/posts", { brandId: brand, text: "New role (finally) #hiring", platforms: ["li"], scheduledAt: new Date(Date.now() + 3600e3).toISOString() })).json;
  const r = (await a("POST", `/api/posts/${p.id}/publish-now`, {})).json;
  assert.equal(r.status, "published");
  assert.equal(r.targets[0].url, "https://www.linkedin.com/feed/update/urn:li:share:123/");
  const sent = calls.findLast((c) => c.url.endsWith("/rest/posts"))!;
  assert.equal(JSON.parse(sent.body).commentary, "New role \\(finally\\) \\#hiring");
  assert.equal(JSON.parse(sent.body).author, "urn:li:person:abc");
  assert.match(sent.headers.get("linkedin-version")!, /^\d{6}$/);

  // X has a guide but no sign-in
  const x = (await a("GET", "/api/setup/x")).json;
  assert.equal(x.noSignIn, true);
});
