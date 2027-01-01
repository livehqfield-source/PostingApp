import type { Adapter, Metrics, RemoteComment, RemotePost } from "./index.js";
import { run, get as dbGet, type PostRow } from "../db.js";
import { decrypt, encrypt } from "../security.js";

// Sign-in and API access for Facebook Pages, Instagram, Threads, TikTok and LinkedIn.
// Each network needs its own developer app; its keys go in the host's environment settings.
// Until they're set, the app shows a setup guide instead of a "Sign in" button.

const GRAPH = "https://graph.facebook.com/v23.0";
const IG = "https://graph.instagram.com/v23.0";
const TH = "https://graph.threads.net/v1.0";
const TT = "https://open.tiktokapis.com/v2";
const LI = "https://api.linkedin.com";

/** What a sign-in found: one account to connect (a Facebook sign-in can find several Pages). */
export interface Found { platform: string; externalId: string; title: string; secret: Record<string, unknown>; profile: Record<string, unknown> }

export interface Provider {
  id: string; name: string;
  /** Environment variable names for the app's id and secret. */
  env: [string, string];
  platforms: string[];
  authUrl(state: string, redirectUri: string): string;
  finish(code: string, redirectUri: string, platform: string): Promise<Found[]>;
}

const env = (k: string) => process.env[k] ?? "";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** fetch + JSON + a readable error naming the network. */
async function call<T>(name: string, url: string, init: RequestInit & { token?: string; form?: Record<string, string> } = {}): Promise<{ json: T; headers: Headers }> {
  const headers = new Headers(init.headers);
  if (init.token) headers.set("authorization", "Bearer " + init.token);
  let body = init.body;
  if (init.form) { headers.set("content-type", "application/x-www-form-urlencoded"); body = new URLSearchParams(init.form).toString(); }
  const res = await fetch(url, { ...init, headers, body, signal: init.signal ?? AbortSignal.timeout(60_000) });
  const text = await res.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : {}; } catch { /* not JSON */ }
  const err = json?.error;
  // TikTok answers 200 with error.code "ok" on success.
  const failed = !res.ok || (err && (typeof err === "string" || (err.code && err.code !== "ok")));
  if (failed) {
    const msg = (typeof err === "object" ? err?.message ?? err?.error_user_msg : null) ?? json?.error_description ?? json?.message ?? (typeof err === "string" ? err : null) ?? text.slice(0, 200);
    const code = typeof err === "object" ? err?.code : null;
    if (code === "scope_not_authorized") throw Object.assign(new Error(`${name}: this account didn't give HQ Live every permission. Click Reconnect and leave every switch on.`), { code });
    if (res.status === 401 || code === 190 || /access token|expired|invalid_token|revoked/i.test(String(msg)))
      throw Object.assign(new Error(`${name}: the sign-in expired or was removed. Click Reconnect on this account.`), { code: "sign_in" });
    throw Object.assign(new Error(`${name}: ${msg || "request failed"} (${res.status})`), { code });
  }
  return { json: json as T, headers: res.headers };
}
const get = async <T>(name: string, url: string, token?: string) => (await call<T>(name, url, { token })).json;

/** Stores a refreshed token for every connection of that account. */
async function saveSecret(platform: string, externalId: string, secret: Record<string, unknown>) {
  await run("UPDATE accounts SET secret_enc=? WHERE platform=? AND external_id=?", encrypt(JSON.stringify(secret)), platform, externalId);
}
const DAY = 864e5;
const stat = (label: string, value: unknown) => (value == null ? null : { label, value: Number(value) || 0 });
const stats = (...s: ({ label: string; value: number } | null)[]) => s.filter(Boolean);
const firstLine = (s: string | undefined | null, n = 100) => (s ?? "").split("\n").find((l) => l.trim())?.trim().slice(0, n) ?? "";
const NO_METRICS: Metrics = { likes: 0, reposts: 0, replies: 0, quotes: 0 };

/* ================= Facebook Pages ================= */

const META_SCOPES = ["pages_show_list", "pages_read_engagement", "pages_manage_posts", "pages_read_user_content", "pages_manage_engagement", "business_management"];

interface FbSecret { pageId: string; token: string }
const fbParse = (s: string) => JSON.parse(s) as FbSecret;

export const metaProvider: Provider = {
  id: "meta", name: "Facebook", env: ["META_APP_ID", "META_APP_SECRET"], platforms: ["fb"],
  authUrl(state, redirectUri) {
    const q = new URLSearchParams({ client_id: env("META_APP_ID"), redirect_uri: redirectUri, state, response_type: "code" });
    // Facebook Login for Business uses a configuration id; classic Facebook Login uses scopes.
    if (env("META_CONFIG_ID")) q.set("config_id", env("META_CONFIG_ID")); else q.set("scope", META_SCOPES.join(","));
    return "https://www.facebook.com/v23.0/dialog/oauth?" + q;
  },
  async finish(code, redirectUri) {
    const short = await get<{ access_token: string }>("Facebook", `${GRAPH}/oauth/access_token?` + new URLSearchParams({ client_id: env("META_APP_ID"), client_secret: env("META_APP_SECRET"), redirect_uri: redirectUri, code }));
    // A long-lived user token gives Page tokens that don't expire.
    const long = await get<{ access_token: string }>("Facebook", `${GRAPH}/oauth/access_token?` + new URLSearchParams({ grant_type: "fb_exchange_token", client_id: env("META_APP_ID"), client_secret: env("META_APP_SECRET"), fb_exchange_token: short.access_token }));
    const pages = await get<{ data?: FbPage[] }>("Facebook", `${GRAPH}/me/accounts?fields=${FB_PAGE_FIELDS},access_token&limit=100`, long.access_token);
    if (!pages.data?.length) throw new Error("Facebook: no Pages were shared with LiveHQ. Connect again and tick the client's Page, or make sure you're an admin of it.");
    return pages.data.map((p) => ({ platform: "fb", externalId: p.id, title: p.name, secret: { pageId: p.id, token: p.access_token }, profile: fbProfile(p) }));
  },
};
interface FbPage { id: string; name: string; access_token: string; username?: string; link?: string; picture?: { data?: { url?: string } }; followers_count?: number; fan_count?: number }
const FB_PAGE_FIELDS = "id,name,username,link,picture{url},followers_count,fan_count";
const fbProfile = (p: FbPage) => ({
  title: p.name, handle: p.username ? "@" + p.username : "Facebook Page", avatar: p.picture?.data?.url ?? null,
  url: p.link ?? `https://www.facebook.com/${p.id}`, followers: p.followers_count ?? p.fan_count ?? 0,
  stats: stats(stat("Followers", p.followers_count ?? p.fan_count), stat("Likes", p.fan_count)), updatedAt: new Date().toISOString(),
});

interface FbPost { id: string; message?: string; created_time?: string; scheduled_publish_time?: number; permalink_url?: string; full_picture?: string;
  likes?: { summary?: { total_count?: number } }; comments?: { summary?: { total_count?: number } }; shares?: { count?: number } }
interface FbComment { id: string; message?: string; created_time: string; from?: { id: string; name: string; picture?: { data?: { url?: string } } };
  like_count?: number; comment_count?: number; permalink_url?: string; comments?: { data?: { from?: { id: string } }[] } }

// The photo attached to a post in LiveHQ, if any (a public address the network downloads it from).
const clipOf = (post?: PostRow): { id: string; mime: string } | undefined => { try { return post?.media ? JSON.parse(post.media)?.clip : undefined; } catch { return undefined; } };
const photoOf = (post?: PostRow): string | undefined => { try { return post?.media ? JSON.parse(post.media)?.image?.url : undefined; } catch { return undefined; } };

export const facebook: Adapter = {
  async connect() { throw new Error("Use Sign in with Facebook."); },
  async publish(_h, secret, text, post) {
    const s = fbParse(secret), photo = photoOf(post);
    if (photo) { // a photo post: Facebook downloads the picture and puts the text under it
      const { json } = await call<{ id: string; post_id?: string }>("Facebook", `${GRAPH}/${s.pageId}/photos`, { method: "POST", form: { url: photo, message: text, access_token: s.token } });
      const id = json.post_id ?? json.id;
      return { externalId: id, url: `https://www.facebook.com/${id}` };
    }
    const { json } = await call<{ id: string }>("Facebook", `${GRAPH}/${s.pageId}/feed`, { method: "POST", form: { message: text, access_token: s.token } });
    return { externalId: json.id, url: `https://www.facebook.com/${json.id}` };
  },
  async profile(_h, secret) {
    const s = fbParse(secret);
    return fbProfile(await get<FbPage>("Facebook", `${GRAPH}/${s.pageId}?fields=${FB_PAGE_FIELDS}&access_token=${encodeURIComponent(s.token)}`));
  },
  async followers(_h, secret) {
    const s = fbParse(secret);
    const p = await get<FbPage>("Facebook", `${GRAPH}/${s.pageId}?fields=followers_count,fan_count&access_token=${encodeURIComponent(s.token)}`);
    return p.followers_count ?? p.fan_count ?? 0;
  },
  async metrics(_h, secret, ids) {
    const s = fbParse(secret), out = new Map<string, Metrics>();
    for (const id of ids.slice(0, 50)) {
      try {
        const p = await get<FbPost>("Facebook", `${GRAPH}/${id}?fields=likes.summary(true).limit(0),comments.summary(true).limit(0),shares&access_token=${encodeURIComponent(s.token)}`);
        out.set(id, { likes: p.likes?.summary?.total_count ?? 0, replies: p.comments?.summary?.total_count ?? 0, reposts: p.shares?.count ?? 0, quotes: 0 });
      } catch { /* deleted post */ }
    }
    return out;
  },
  async importPosts(_h, secret) {
    const s = fbParse(secret), t = encodeURIComponent(s.token);
    const f = "id,message,created_time,permalink_url,full_picture,likes.summary(true).limit(0),comments.summary(true).limit(0),shares";
    const pub = await get<{ data?: FbPost[] }>("Facebook", `${GRAPH}/${s.pageId}/posts?fields=${f}&limit=50&access_token=${t}`);
    let sch: { data?: FbPost[] } = {};
    try { sch = await get("Facebook", `${GRAPH}/${s.pageId}/scheduled_posts?fields=id,message,scheduled_publish_time,full_picture&limit=50&access_token=${t}`); } catch { /* not allowed for this Page */ }
    const one = (p: FbPost, state: RemotePost["state"]): RemotePost => ({
      externalId: p.id, title: firstLine(p.message) || "Facebook post", description: p.message ?? "", state,
      at: state === "scheduled" && p.scheduled_publish_time ? new Date(p.scheduled_publish_time * 1000).toISOString() : new Date(p.created_time ?? Date.now()).toISOString(),
      url: p.permalink_url ?? `https://www.facebook.com/${p.id}`, thumbnail: p.full_picture ?? null,
      metrics: { likes: p.likes?.summary?.total_count ?? 0, replies: p.comments?.summary?.total_count ?? 0, reposts: p.shares?.count ?? 0, quotes: 0 },
    });
    return [...(pub.data ?? []).map((p) => one(p, "published")), ...(sch.data ?? []).map((p) => one(p, "scheduled"))];
  },
  async comments(_h, secret) {
    const s = fbParse(secret);
    const f = `id,permalink_url,comments.limit(25).order(reverse_chronological){id,message,created_time,from{id,name,picture{url}},like_count,comment_count,permalink_url,comments.limit(10){from{id}}}`;
    const r = await get<{ data?: (FbPost & { comments?: { data?: FbComment[] } })[] }>("Facebook", `${GRAPH}/${s.pageId}/posts?fields=${encodeURIComponent(f)}&limit=10&access_token=${encodeURIComponent(s.token)}`);
    const out: RemoteComment[] = [];
    for (const p of r.data ?? []) for (const c of p.comments?.data ?? []) out.push({
      id: c.id, postId: p.id, author: c.from?.name ?? "Facebook user", authorAvatar: c.from?.picture?.data?.url ?? null, authorUrl: null,
      text: c.message ?? "", at: new Date(c.created_time).toISOString(), likes: c.like_count ?? 0, replies: c.comment_count ?? 0,
      url: c.permalink_url ?? p.permalink_url ?? `https://www.facebook.com/${p.id}`,
      answered: (c.comments?.data ?? []).some((x) => x.from?.id === s.pageId), mine: c.from?.id === s.pageId,
    });
    return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 100);
  },
  async reply(_h, secret, commentId, text) {
    const s = fbParse(secret);
    await call("Facebook", `${GRAPH}/${commentId}/comments`, { method: "POST", form: { message: text, access_token: s.token } });
  },
};

/* ================= Instagram (Instagram Login, business or creator accounts) ================= */

interface IgSecret { userId: string; token: string; refreshedAt: number }
const igParse = (s: string) => JSON.parse(s) as IgSecret;
const IG_FIELDS = "user_id,username,name,profile_picture_url,followers_count,media_count";
interface IgMe { user_id?: string; id?: string; username: string; name?: string; profile_picture_url?: string; followers_count?: number; media_count?: number }
const igProfile = (m: IgMe) => ({
  title: m.name || m.username, handle: "@" + m.username, avatar: m.profile_picture_url ?? null, url: `https://www.instagram.com/${m.username}/`,
  followers: m.followers_count ?? 0, username: m.username,
  stats: stats(stat("Followers", m.followers_count), stat("Posts", m.media_count)), updatedAt: new Date().toISOString(),
});
/** Instagram tokens last 60 days; refresh them weekly. */
async function igToken(s: IgSecret) {
  if (Date.now() - s.refreshedAt < 7 * DAY) return s.token;
  const r = await get<{ access_token: string }>("Instagram", `https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(s.token)}`);
  const next = { ...s, token: r.access_token, refreshedAt: Date.now() };
  await saveSecret("ig", s.userId, next);
  return next.token;
}

export const instagramProvider: Provider = {
  id: "instagram", name: "Instagram", env: ["INSTAGRAM_APP_ID", "INSTAGRAM_APP_SECRET"], platforms: ["ig"],
  authUrl(state, redirectUri) {
    return "https://www.instagram.com/oauth/authorize?" + new URLSearchParams({
      client_id: env("INSTAGRAM_APP_ID"), redirect_uri: redirectUri, response_type: "code", state, force_reauth: "true",
      scope: "instagram_business_basic,instagram_business_content_publish,instagram_business_manage_comments",
    });
  },
  async finish(code, redirectUri) {
    const { json } = await call<{ access_token?: string; user_id?: string | number; data?: { access_token: string; user_id: string | number }[] }>("Instagram", "https://api.instagram.com/oauth/access_token", {
      method: "POST", form: { client_id: env("INSTAGRAM_APP_ID"), client_secret: env("INSTAGRAM_APP_SECRET"), grant_type: "authorization_code", redirect_uri: redirectUri, code },
    });
    const shortTok = json.access_token ?? json.data?.[0]?.access_token;
    if (!shortTok) throw new Error("Instagram didn't return a sign-in token. Try again.");
    const long = await get<{ access_token: string }>("Instagram", `https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=${encodeURIComponent(env("INSTAGRAM_APP_SECRET"))}&access_token=${encodeURIComponent(shortTok)}`);
    const me = await get<IgMe>("Instagram", `${IG}/me?fields=${IG_FIELDS}`, long.access_token);
    const userId = String(me.user_id ?? me.id ?? json.user_id);
    return [{ platform: "ig", externalId: userId, title: me.name || me.username, secret: { userId, token: long.access_token, refreshedAt: Date.now() }, profile: igProfile(me) }];
  },
};
interface IgMedia { id: string; caption?: string; media_type?: string; media_url?: string; thumbnail_url?: string; permalink?: string; timestamp: string; like_count?: number; comments_count?: number }
interface IgComment { id: string; text?: string; username?: string; timestamp: string; like_count?: number; replies?: { data?: { username?: string }[] } }

export const instagram: Adapter = {
  async connect() { throw new Error("Use Sign in with Instagram."); },
  async publish(_h, secret, text, post) {
    const s = igParse(secret), token = await igToken(s);
    const media = post.media ? JSON.parse(post.media) : {};
    const image: string | undefined = media.image?.url;
    if (!image) throw new Error("Instagram needs a photo or video: posts with only text can't go on Instagram.");
    const { json: c } = await call<{ id: string }>("Instagram", `${IG}/me/media`, { method: "POST", token, form: { image_url: image, caption: text } });
    // Instagram processes the image first; wait until it's ready.
    for (let i = 0; i < 10; i++) {
      const st = await get<{ status_code?: string }>("Instagram", `${IG}/${c.id}?fields=status_code`, token);
      if (st.status_code === "FINISHED" || !st.status_code) break;
      if (st.status_code === "ERROR") throw new Error("Instagram couldn't process the photo.");
      await sleep(2000);
    }
    const { json: p } = await call<{ id: string }>("Instagram", `${IG}/me/media_publish`, { method: "POST", token, form: { creation_id: c.id } });
    const link = await get<{ permalink?: string }>("Instagram", `${IG}/${p.id}?fields=permalink`, token).catch(() => ({ permalink: undefined }));
    return { externalId: p.id, url: link.permalink ?? "https://www.instagram.com/" };
  },
  async profile(_h, secret) {
    const s = igParse(secret);
    return igProfile(await get<IgMe>("Instagram", `${IG}/me?fields=${IG_FIELDS}`, await igToken(s)));
  },
  async followers(_h, secret) {
    const s = igParse(secret);
    return (await get<IgMe>("Instagram", `${IG}/me?fields=followers_count`, await igToken(s))).followers_count ?? 0;
  },
  async importPosts(_h, secret) {
    const s = igParse(secret);
    const r = await get<{ data?: IgMedia[] }>("Instagram", `${IG}/me/media?fields=id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count&limit=50`, await igToken(s));
    return (r.data ?? []).map((m) => ({
      externalId: m.id, title: firstLine(m.caption) || "Instagram post", description: m.caption ?? "", state: "published" as const, at: new Date(m.timestamp).toISOString(),
      url: m.permalink ?? "https://www.instagram.com/", thumbnail: m.thumbnail_url ?? (m.media_type === "VIDEO" ? null : m.media_url ?? null),
      metrics: { ...NO_METRICS, likes: m.like_count ?? 0, replies: m.comments_count ?? 0 },
    }));
  },
  async comments(_h, secret) {
    const s = igParse(secret), token = await igToken(s);
    const me = await get<IgMe>("Instagram", `${IG}/me?fields=username`, token);
    const media = await get<{ data?: IgMedia[] }>("Instagram", `${IG}/me/media?fields=id,permalink,comments_count&limit=10`, token);
    const out: RemoteComment[] = [];
    for (const m of media.data ?? []) {
      if (!m.comments_count) continue;
      const r = await get<{ data?: IgComment[] }>("Instagram", `${IG}/${m.id}/comments?fields=id,text,username,timestamp,like_count,replies{username}&limit=25`, token);
      for (const c of r.data ?? []) out.push({
        id: c.id, postId: m.id, author: c.username ? "@" + c.username : "Instagram user", authorAvatar: null,
        authorUrl: c.username ? `https://www.instagram.com/${c.username}/` : null, text: c.text ?? "", at: new Date(c.timestamp).toISOString(),
        likes: c.like_count ?? 0, replies: c.replies?.data?.length ?? 0, url: m.permalink ?? "https://www.instagram.com/",
        answered: (c.replies?.data ?? []).some((x) => x.username === me.username), mine: c.username === me.username,
      });
    }
    return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 100);
  },
  async reply(_h, secret, commentId, text) {
    const s = igParse(secret);
    await call("Instagram", `${IG}/${commentId}/replies`, { method: "POST", token: await igToken(s), form: { message: text } });
  },
};

/* ================= Threads ================= */

interface ThSecret { userId: string; token: string; refreshedAt: number }
const thParse = (s: string) => JSON.parse(s) as ThSecret;
interface ThMe { id: string; username: string; name?: string; threads_profile_picture_url?: string }
const thProfile = (m: ThMe, followers: number | null) => ({
  title: m.name || m.username, handle: "@" + m.username, avatar: m.threads_profile_picture_url ?? null, url: `https://www.threads.net/@${m.username}`,
  followers: followers ?? 0, username: m.username, stats: stats(stat("Followers", followers)), updatedAt: new Date().toISOString(),
});
async function thToken(s: ThSecret) {
  if (Date.now() - s.refreshedAt < 7 * DAY) return s.token;
  const r = await get<{ access_token: string }>("Threads", `https://graph.threads.net/refresh_access_token?grant_type=th_refresh_token&access_token=${encodeURIComponent(s.token)}`);
  const next = { ...s, token: r.access_token, refreshedAt: Date.now() };
  await saveSecret("th", s.userId, next);
  return next.token;
}
async function thFollowers(token: string): Promise<number | null> {
  try {
    const r = await get<{ data?: { total_value?: { value?: number } }[] }>("Threads", `${TH}/me/threads_insights?metric=followers_count`, token);
    return r.data?.[0]?.total_value?.value ?? null;
  } catch { return null; }
}
/** Threads posts in two steps: create a container, then publish it. */
async function thPost(token: string, form: Record<string, string>) {
  const { json: c } = await call<{ id: string }>("Threads", `${TH}/me/threads`, { method: "POST", token, form: { media_type: "TEXT", ...form } });
  const { json: p } = await call<{ id: string }>("Threads", `${TH}/me/threads_publish`, { method: "POST", token, form: { creation_id: c.id } });
  return p.id;
}

export const threadsProvider: Provider = {
  id: "threads", name: "Threads", env: ["THREADS_APP_ID", "THREADS_APP_SECRET"], platforms: ["th"],
  authUrl(state, redirectUri) {
    return "https://threads.net/oauth/authorize?" + new URLSearchParams({
      client_id: env("THREADS_APP_ID"), redirect_uri: redirectUri, response_type: "code", state,
      scope: "threads_basic,threads_content_publish,threads_read_replies,threads_manage_replies,threads_manage_insights",
    });
  },
  async finish(code, redirectUri) {
    const { json } = await call<{ access_token: string; user_id: string | number }>("Threads", "https://graph.threads.net/oauth/access_token", {
      method: "POST", form: { client_id: env("THREADS_APP_ID"), client_secret: env("THREADS_APP_SECRET"), grant_type: "authorization_code", redirect_uri: redirectUri, code },
    });
    const long = await get<{ access_token: string }>("Threads", `https://graph.threads.net/access_token?grant_type=th_exchange_token&client_secret=${encodeURIComponent(env("THREADS_APP_SECRET"))}&access_token=${encodeURIComponent(json.access_token)}`);
    const me = await get<ThMe>("Threads", `${TH}/me?fields=id,username,name,threads_profile_picture_url`, long.access_token);
    return [{ platform: "th", externalId: me.id, title: me.name || me.username, secret: { userId: me.id, token: long.access_token, refreshedAt: Date.now() }, profile: thProfile(me, await thFollowers(long.access_token)) }];
  },
};
interface ThPost { id: string; text?: string; timestamp: string; permalink?: string; media_url?: string; thumbnail_url?: string; username?: string; is_reply?: boolean }

export const threads: Adapter = {
  async connect() { throw new Error("Use Sign in with Threads."); },
  async publish(_h, secret, text, post) {
    const s = thParse(secret), token = await thToken(s), photo = photoOf(post);
    const id = await thPost(token, photo ? { media_type: "IMAGE", image_url: photo, text } : { text });
    const p = await get<{ permalink?: string }>("Threads", `${TH}/${id}?fields=permalink`, token).catch(() => ({ permalink: undefined }));
    return { externalId: id, url: p.permalink ?? "https://www.threads.net/" };
  },
  async profile(_h, secret) {
    const s = thParse(secret), token = await thToken(s);
    return thProfile(await get<ThMe>("Threads", `${TH}/me?fields=id,username,name,threads_profile_picture_url`, token), await thFollowers(token));
  },
  async importPosts(_h, secret) {
    const s = thParse(secret);
    const r = await get<{ data?: ThPost[] }>("Threads", `${TH}/me/threads?fields=id,text,timestamp,permalink,media_url,thumbnail_url&limit=50`, await thToken(s));
    return (r.data ?? []).map((p) => ({
      externalId: p.id, title: firstLine(p.text) || "Threads post", description: p.text ?? "", state: "published" as const, at: new Date(p.timestamp).toISOString(),
      url: p.permalink ?? "https://www.threads.net/", thumbnail: p.thumbnail_url ?? p.media_url ?? null, metrics: NO_METRICS,
    }));
  },
  async comments(_h, secret) {
    const s = thParse(secret), token = await thToken(s);
    const me = await get<ThMe>("Threads", `${TH}/me?fields=username`, token);
    const posts = await get<{ data?: ThPost[] }>("Threads", `${TH}/me/threads?fields=id,permalink&limit=10`, token);
    const out: RemoteComment[] = [];
    for (const p of posts.data ?? []) {
      const r = await get<{ data?: (ThPost & { has_replies?: boolean })[] }>("Threads", `${TH}/${p.id}/conversation?fields=id,text,username,timestamp,permalink,replied_to{id}&reverse=true`, token).catch(() => ({ data: [] }));
      const all = r.data ?? [];
      const answeredIds = new Set(all.filter((x) => x.username === me.username).map((x) => (x as { replied_to?: { id: string } }).replied_to?.id));
      for (const c of all) {
        if ((c as { replied_to?: { id: string } }).replied_to?.id !== p.id) continue; // direct replies to the post only
        out.push({
          id: c.id, postId: p.id, author: c.username ? "@" + c.username : "Threads user", authorAvatar: null,
          authorUrl: c.username ? `https://www.threads.net/@${c.username}` : null, text: c.text ?? "", at: new Date(c.timestamp).toISOString(),
          likes: 0, replies: 0, url: c.permalink ?? p.permalink ?? "https://www.threads.net/", answered: answeredIds.has(c.id), mine: c.username === me.username,
        });
      }
    }
    return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 100);
  },
  async reply(_h, secret, commentId, text) {
    const s = thParse(secret);
    await thPost(await thToken(s), { text, reply_to_id: commentId });
  },
};

/* ================= TikTok ================= */

interface TtSecret { openId: string; refreshToken: string }
const ttParse = (s: string) => JSON.parse(s) as TtSecret;
const ttCache = new Map<string, { token: string; until: number }>();
interface TtTok { access_token: string; refresh_token: string; open_id: string; expires_in: number }
async function ttRefresh(s: TtSecret) {
  const { json } = await call<TtTok>("TikTok", `${TT}/oauth/token/`, { method: "POST", form: { client_key: env("TIKTOK_CLIENT_KEY"), client_secret: env("TIKTOK_CLIENT_SECRET"), grant_type: "refresh_token", refresh_token: s.refreshToken } });
  if (json.refresh_token && json.refresh_token !== s.refreshToken) await saveSecret("tt", s.openId, { openId: s.openId, refreshToken: json.refresh_token });
  ttCache.set(s.openId, { token: json.access_token, until: Date.now() + (json.expires_in - 60) * 1000 });
  return json.access_token;
}
/**
 * Cloudflare runs several copies of the app, and each renews the sign-in for itself. TikTok gives a new refresh
 * token every time and stops accepting the old one, so always renew with the one saved last, and when another copy
 * got there first, use what it saved.
 */
async function ttToken(s: TtSecret) {
  const hit = ttCache.get(s.openId);
  if (hit && hit.until > Date.now()) return hit.token;
  const saved = async () => { const a = await dbGet<{ secret_enc: string }>("SELECT secret_enc FROM accounts WHERE platform='tt' AND external_id=? AND secret_enc IS NOT NULL LIMIT 1", s.openId); return a ? ttParse(decrypt(a.secret_enc)) : s; };
  const first = await saved();
  try { return await ttRefresh(first); }
  catch (e) {
    await sleep(1500);
    const next = await saved();
    if (next.refreshToken === first.refreshToken) throw e;
    return ttRefresh(next);
  }
}
/** Runs a TikTok call; when its token was replaced by another copy of the app, gets a new one and tries once more. */
async function ttWith<T>(secret: string, work: (token: string) => Promise<T>): Promise<T> {
  const s = ttParse(secret), token = await ttToken(s);
  try { return await work(token); }
  catch (e) {
    if ((e as { code?: string }).code !== "sign_in") throw e;
    if (ttCache.get(s.openId)?.token === token) ttCache.delete(s.openId);
    return work(await ttToken(s));
  }
}
interface TtUser { open_id: string; display_name?: string; username?: string; avatar_url?: string; follower_count?: number; likes_count?: number; video_count?: number; profile_deep_link?: string }
const TT_USER = "open_id,display_name,username,avatar_url,follower_count,likes_count,video_count,profile_deep_link";
const ttProfile = (u: TtUser) => ({
  title: u.display_name || u.username || "TikTok account", handle: u.username ? "@" + u.username : "TikTok", avatar: u.avatar_url ?? null,
  url: u.username ? `https://www.tiktok.com/@${u.username}` : u.profile_deep_link ?? "https://www.tiktok.com/", followers: u.follower_count ?? 0,
  stats: stats(stat("Followers", u.follower_count), stat("Likes", u.likes_count), stat("Videos", u.video_count)), updatedAt: new Date().toISOString(),
});
async function ttUser(token: string) {
  return (await get<{ data: { user: TtUser } }>("TikTok", `${TT}/user/info/?fields=${TT_USER}`, token)).data.user;
}

export const tiktokProvider: Provider = {
  id: "tiktok", name: "TikTok", env: ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"], platforms: ["tt"],
  authUrl(state, redirectUri) {
    return "https://www.tiktok.com/v2/auth/authorize/?" + new URLSearchParams({
      client_key: env("TIKTOK_CLIENT_KEY"), redirect_uri: redirectUri, response_type: "code", state,
      // Always show TikTok's permission page: it says which account is being connected, also for someone who allowed this before
      disable_auto_auth: "1",
      // video.upload (send videos to the TikTok inbox) needs the Content Posting API product on the TikTok app: TIKTOK_UPLOAD=1 asks for it
      // video.publish (Direct Post: posts straight to the profile) needs Direct Post switched on in the app's Content Posting API settings: TIKTOK_DIRECT=1 asks for it
      scope: "user.info.basic,user.info.profile,user.info.stats,video.list" + (env("TIKTOK_UPLOAD") === "1" ? ",video.upload" : "") + (env("TIKTOK_DIRECT") === "1" ? ",video.publish" : ""),
    });
  },
  async finish(code, redirectUri) {
    const { json } = await call<TtTok>("TikTok", `${TT}/oauth/token/`, { method: "POST", form: { client_key: env("TIKTOK_CLIENT_KEY"), client_secret: env("TIKTOK_CLIENT_SECRET"), code, grant_type: "authorization_code", redirect_uri: redirectUri } });
    ttCache.set(json.open_id, { token: json.access_token, until: Date.now() + (json.expires_in - 60) * 1000 });
    const u = await ttUser(json.access_token);
    const p = ttProfile(u);
    return [{ platform: "tt", externalId: json.open_id, title: p.title, secret: { openId: json.open_id, refreshToken: json.refresh_token }, profile: p }];
  },
};
interface TtVideo { id: string; title?: string; video_description?: string; create_time: number; cover_image_url?: string; share_url?: string; like_count?: number; comment_count?: number; share_count?: number }

/** What TikTok allows this creator right now: needed before every Direct Post (TikTok's content sharing guidelines). */
export interface TtCreator { nickname: string; username: string; avatar: string | null; privacyOptions: string[]; commentOff: boolean; duetOff: boolean; stitchOff: boolean; maxSeconds: number }
export async function tiktokCreatorInfo(secret: string): Promise<TtCreator> {
  const { json } = await ttWith(secret, (token) => call<{ data: { creator_avatar_url?: string; creator_username?: string; creator_nickname?: string; privacy_level_options?: string[]; comment_disabled?: boolean; duet_disabled?: boolean; stitch_disabled?: boolean; max_video_post_duration_sec?: number } }>(
    "TikTok", `${TT}/post/publish/creator_info/query/`, { method: "POST", token, headers: { "content-type": "application/json; charset=UTF-8" }, body: "{}" }))
    .catch((e) => { throw /^(spam_risk|reached_active_user_cap)/.test(String(e?.code)) ? new Error("TikTok isn't letting this account post any more right now. Please try again later.") : e; });
  const d = json.data;
  return { nickname: d.creator_nickname || d.creator_username || "TikTok account", username: d.creator_username ?? "", avatar: d.creator_avatar_url ?? null,
    privacyOptions: d.privacy_level_options ?? [], commentOff: !!d.comment_disabled, duetOff: !!d.duet_disabled, stitchOff: !!d.stitch_disabled, maxSeconds: d.max_video_post_duration_sec ?? 600 };
}
/** The TikTok choices saved on a post (Direct Post). */
export interface TtSettings { mode: "inbox" | "direct"; privacy?: string; comment?: boolean; duet?: boolean; stitch?: boolean; disclose?: boolean; yourBrand?: boolean; branded?: boolean;
  /** What TikTok finally said about the video, once it finished processing it. */
  result?: "live" | "failed" }
/** Where TikTok is with a posted video. "processing" can take a few minutes. */
export async function tiktokPostStatus(secret: string, publishId: string): Promise<{ state: "processing" | "live" | "failed"; error?: string }> {
  const { json } = await ttWith(secret, (token) => call<{ data: { status?: string; fail_reason?: string } }>("TikTok", `${TT}/post/publish/status/fetch/`, {
    method: "POST", token, headers: { "content-type": "application/json; charset=UTF-8" }, body: JSON.stringify({ publish_id: publishId }) }));
  if (json.data.status === "PUBLISH_COMPLETE") return { state: "live" };
  if (json.data.status === "FAILED") return { state: "failed", error: `TikTok couldn't post this video${json.data.fail_reason ? ` (${json.data.fail_reason.replace(/_/g, " ")})` : ""}.` };
  return { state: "processing" };
}
const ttSettingsOf = (post?: PostRow): TtSettings | undefined => { try { return post?.media ? JSON.parse(post.media)?.tiktok : undefined; } catch { return undefined; } };

async function ttVideoBytes(post?: PostRow) {
  const clip = clipOf(post);
  if (!clip) throw new Error("TikTok needs a video. Add one to this post.");
  const f = await dbGet<{ data: ArrayBuffer | Uint8Array }>("SELECT data FROM media_files WHERE id=?", clip.id);
  if (!f) throw new Error("This post's video is missing. Add it again.");
  return { clip, bytes: f.data instanceof Uint8Array ? f.data : new Uint8Array(f.data) };
}
async function ttDirect(secret: string, text: string, post: PostRow, set: TtSettings) {
  if (env("TIKTOK_DIRECT") !== "1") throw new Error("Direct posting to TikTok isn't switched on yet. Choose \"Send to my TikTok inbox\" on this post.");
  const info = await tiktokCreatorInfo(secret);
  if (!set.privacy || !info.privacyOptions.includes(set.privacy)) throw new Error("Choose who can see this TikTok post again: TikTok changed the options for this account.");
  if (set.branded && set.privacy === "SELF_ONLY") throw new Error("Branded content can't be private on TikTok. Choose who can see it.");
  const { clip, bytes } = await ttVideoBytes(post);
  const { json } = await ttWith(secret, (token) => call<{ data: { publish_id: string; upload_url: string } }>("TikTok", `${TT}/post/publish/video/init/`, {
    method: "POST", token, headers: { "content-type": "application/json; charset=UTF-8" },
    body: JSON.stringify({
      post_info: { title: text.slice(0, 2200), privacy_level: set.privacy, disable_comment: info.commentOff || !set.comment, disable_duet: info.duetOff || !set.duet, disable_stitch: info.stitchOff || !set.stitch,
        brand_content_toggle: !!(set.disclose && set.branded), brand_organic_toggle: !!(set.disclose && set.yourBrand) },
      source_info: { source: "FILE_UPLOAD", video_size: bytes.length, chunk_size: bytes.length, total_chunk_count: 1 },
    }),
  }));
  const up = await fetch(json.data.upload_url, { method: "PUT", headers: { "content-type": clip.mime, "content-range": `bytes 0-${bytes.length - 1}/${bytes.length}` }, body: bytes as BodyInit, signal: AbortSignal.timeout(120_000) });
  if (!up.ok) throw new Error(`TikTok didn't accept the video (${up.status}). Try again.`);
  return { externalId: json.data.publish_id, url: info.username ? `https://www.tiktok.com/@${info.username}` : "https://www.tiktok.com/" };
}

export const tiktok: Adapter = {
  async connect() { throw new Error("Use Sign in with TikTok."); },
  /**
   * Direct Post (when chosen on the post): posts straight to the profile with the creator's own choices.
   * Otherwise sends the video to the account's TikTok inbox; TikTok notifies the owner, who taps Post.
   */
  async publish(_h, secret, text, post) {
    const set = ttSettingsOf(post);
    if (set?.mode === "direct") return ttDirect(secret, text, post!, set);
    if (env("TIKTOK_UPLOAD") !== "1") throw new Error("Sending to TikTok isn't switched on yet. Post this one in the TikTok app for now.");
    const clip = clipOf(post);
    if (!clip) throw new Error("TikTok needs a video. Add one to this post.");
    const f = await dbGet<{ data: ArrayBuffer | Uint8Array }>("SELECT data FROM media_files WHERE id=?", clip.id);
    if (!f) throw new Error("This post's video is missing. Add it again.");
    const bytes = f.data instanceof Uint8Array ? f.data : new Uint8Array(f.data);
    const { json } = await ttWith(secret, (token) => call<{ data: { publish_id: string; upload_url: string } }>("TikTok", `${TT}/post/publish/inbox/video/init/`, {
      method: "POST", token, headers: { "content-type": "application/json; charset=UTF-8" },
      body: JSON.stringify({ source_info: { source: "FILE_UPLOAD", video_size: bytes.length, chunk_size: bytes.length, total_chunk_count: 1 } }),
    }));
    const up = await fetch(json.data.upload_url, { method: "PUT", headers: { "content-type": clip.mime, "content-range": `bytes 0-${bytes.length - 1}/${bytes.length}` }, body: bytes as BodyInit, signal: AbortSignal.timeout(120_000) });
    if (!up.ok) throw new Error(`TikTok didn't accept the video (${up.status}). Try again.`);
    const u = await ttWith(secret, ttUser).catch(() => null);
    return { externalId: json.data.publish_id, url: u?.username ? `https://www.tiktok.com/@${u.username}` : "https://www.tiktok.com/" };
  },
  async profile(_h, secret) { return ttProfile(await ttWith(secret, ttUser)); },
  async followers(_h, secret) { return (await ttWith(secret, ttUser)).follower_count ?? 0; },
  async importPosts(_h, secret) {
    const { json } = await ttWith(secret, (token) => call<{ data: { videos?: TtVideo[] } }>("TikTok", `${TT}/video/list/?fields=id,title,video_description,create_time,cover_image_url,share_url,like_count,comment_count,share_count`, {
      method: "POST", token, headers: { "content-type": "application/json" }, body: JSON.stringify({ max_count: 20 }),
    }));
    return (json.data.videos ?? []).map((v) => ({
      externalId: v.id, title: v.title || firstLine(v.video_description) || "TikTok video", description: v.video_description ?? "", state: "published" as const,
      at: new Date(v.create_time * 1000).toISOString(), url: v.share_url ?? "https://www.tiktok.com/", thumbnail: v.cover_image_url ?? null,
      metrics: { likes: v.like_count ?? 0, replies: v.comment_count ?? 0, reposts: v.share_count ?? 0, quotes: 0 },
    }));
  },
};

/* ================= LinkedIn (personal profiles) ================= */

interface LiSecret { sub: string; token: string; expiresAt: number }
const liParse = (s: string) => JSON.parse(s) as LiSecret;
/** LinkedIn's API versions are dated (YYYYMM) and retire after a year; use one from two months ago. */
const liVersion = () => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 2); return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };
interface LiUser { sub: string; name?: string; given_name?: string; family_name?: string; picture?: string }
const liProfile = (u: LiUser) => ({ title: u.name || "LinkedIn profile", handle: "LinkedIn profile", avatar: u.picture ?? null, url: "https://www.linkedin.com/in/me/", stats: [], updatedAt: new Date().toISOString() });
const liCheck = (s: LiSecret) => { if (s.expiresAt && s.expiresAt < Date.now()) throw new Error("LinkedIn: the sign-in expired (LinkedIn allows 60 days). Click Reconnect on this account."); return s.token; };

export const linkedinProvider: Provider = {
  id: "linkedin", name: "LinkedIn", env: ["LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET"], platforms: ["li"],
  authUrl(state, redirectUri) {
    return "https://www.linkedin.com/oauth/v2/authorization?" + new URLSearchParams({ response_type: "code", client_id: env("LINKEDIN_CLIENT_ID"), redirect_uri: redirectUri, state, scope: "openid profile w_member_social" });
  },
  async finish(code, redirectUri) {
    const { json } = await call<{ access_token: string; expires_in: number }>("LinkedIn", "https://www.linkedin.com/oauth/v2/accessToken", {
      method: "POST", form: { grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: env("LINKEDIN_CLIENT_ID"), client_secret: env("LINKEDIN_CLIENT_SECRET") },
    });
    const u = await get<LiUser>("LinkedIn", `${LI}/v2/userinfo`, json.access_token);
    return [{ platform: "li", externalId: u.sub, title: u.name || "LinkedIn profile", secret: { sub: u.sub, token: json.access_token, expiresAt: Date.now() + json.expires_in * 1000 }, profile: liProfile(u) }];
  },
};

export const linkedin: Adapter = {
  async connect() { throw new Error("Use Sign in with LinkedIn."); },
  async publish(_h, secret, text) {
    const s = liParse(secret);
    const { headers } = await call("LinkedIn", `${LI}/rest/posts`, {
      method: "POST", token: liCheck(s),
      headers: { "content-type": "application/json", "linkedin-version": liVersion(), "x-restli-protocol-version": "2.0.0" },
      body: JSON.stringify({ author: "urn:li:person:" + s.sub, commentary: text.replace(/[(){}\[\]<>@|~_*\\#]/g, (m) => "\\" + m), visibility: "PUBLIC",
        distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] }, lifecycleState: "PUBLISHED", isReshareDisabledByAuthor: false }),
    });
    const urn = headers.get("x-restli-id") ?? "";
    return { externalId: urn, url: urn ? `https://www.linkedin.com/feed/update/${urn}/` : "https://www.linkedin.com/feed/" };
  },
  async profile(_h, secret) {
    const s = liParse(secret);
    return { ...liProfile(await get<LiUser>("LinkedIn", `${LI}/v2/userinfo`, liCheck(s))), expiresAt: new Date(s.expiresAt).toISOString() };
  },
};

export const PROVIDERS: Provider[] = [metaProvider, instagramProvider, threadsProvider, tiktokProvider, linkedinProvider];
export const providerFor = (platform: string) => PROVIDERS.find((p) => p.platforms.includes(platform));
export const providerById = (id: string) => PROVIDERS.find((p) => p.id === id);
export const providerReady = (p: Provider) => Boolean(env(p.env[0]) && env(p.env[1]));
