import type { Adapter, Metrics, RemoteComment, RemotePost } from "./index.js";

// YouTube through Google's OAuth and the YouTube Data API v3.
// Each connected channel stores {refreshToken, channelId} (encrypted) as its secret.
// Videos are uploaded as private when a post is saved, and made public when the post publishes,
// so client approvals and the calendar still decide when a video goes live.

// youtube.force-ssl covers everything LiveHQ does: uploads, publishing, stats and reading comments.
const SCOPE = "https://www.googleapis.com/auth/youtube.force-ssl";
export const RECONNECT_MSG = "YouTube needs one more permission for comments. Click Reconnect on this channel and allow access.";
const API = "https://www.googleapis.com/youtube/v3";
const UPLOAD = "https://www.googleapis.com/upload/youtube/v3/videos";

export const youtubeConfigured = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

export interface YtSecret { refreshToken: string; channelId: string }

interface ChannelItem {
  id: string;
  snippet: { title: string; customUrl?: string; thumbnails?: Record<string, { url: string }> };
  statistics?: { subscriberCount?: string; viewCount?: string; videoCount?: string; hiddenSubscriberCount?: boolean };
}
/** What the Connections page shows for a channel. */
export function channelProfile(c: ChannelItem) {
  const t = c.snippet.thumbnails ?? {};
  const st = c.statistics ?? {};
  return {
    title: c.snippet.title,
    handle: c.snippet.customUrl ?? null,
    avatar: (t.medium ?? t.default ?? t.high)?.url ?? null,
    url: c.snippet.customUrl ? "https://www.youtube.com/" + c.snippet.customUrl : "https://www.youtube.com/channel/" + c.id,
    subscribers: st.hiddenSubscriberCount ? null : Number(st.subscriberCount ?? 0),
    views: Number(st.viewCount ?? 0),
    videos: Number(st.videoCount ?? 0),
    updatedAt: new Date().toISOString(),
  };
}
export const parseSecret = (s: string): YtSecret => JSON.parse(s) as YtSecret;

async function google<T>(url: string, init: RequestInit & { token?: string } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.token) headers.set("authorization", "Bearer " + init.token);
  const res = await fetch(url, { ...init, headers, signal: init.signal ?? AbortSignal.timeout(60_000) });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  if (!res.ok) {
    const msg = json?.error?.message ?? json?.error_description ?? json?.error ?? text.slice(0, 200);
    if (res.status === 403 && /insufficient authentication scopes|insufficientPermissions/i.test(text)) throw new Error(RECONNECT_MSG);
    throw new Error(`YouTube: ${typeof msg === "string" ? msg : "request failed"} (${res.status})`);
  }
  return json as T;
}

export function authUrl(state: string, redirectUri: string) {
  const q = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!, redirect_uri: redirectUri, response_type: "code",
    scope: SCOPE, access_type: "offline", include_granted_scopes: "true", state,
    // consent: always return a refresh token. select_account: lets you pick a brand-account channel.
    prompt: "consent select_account",
  });
  return "https://accounts.google.com/o/oauth2/v2/auth?" + q;
}

/** Turns the code from Google's redirect into a refresh token and the chosen channel. */
export async function finishAuth(code: string, redirectUri: string) {
  const tok = await google<{ access_token: string; refresh_token?: string; expires_in: number }>("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, redirect_uri: redirectUri, grant_type: "authorization_code" }),
  });
  if (!tok.refresh_token) throw new Error("Google didn't return a long-term token. Remove LiveHQ under myaccount.google.com/permissions and connect again.");
  const ch = await google<{ items?: ChannelItem[] }>(`${API}/channels?part=snippet,statistics&mine=true`, { token: tok.access_token });
  const c = ch.items?.[0];
  if (!c) throw new Error("That Google account has no YouTube channel. Create one on YouTube first, or pick the channel's account.");
  cache.set(tok.refresh_token, { token: tok.access_token, until: Date.now() + (tok.expires_in - 60) * 1000 });
  return { channelId: c.id, title: c.snippet.title, refreshToken: tok.refresh_token, profile: channelProfile(c) };
}

const cache = new Map<string, { token: string; until: number }>();
export async function accessToken(refreshToken: string): Promise<string> {
  const hit = cache.get(refreshToken);
  if (hit && hit.until > Date.now()) return hit.token;
  const tok = await google<{ access_token: string; expires_in: number }>("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ refresh_token: refreshToken, client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, grant_type: "refresh_token" }),
  }).catch((e: Error) => {
    if (/invalid_grant|expired|revoked/i.test(e.message)) throw new Error("YouTube access expired or was removed. Disconnect this channel and connect it again.");
    throw e;
  });
  cache.set(refreshToken, { token: tok.access_token, until: Date.now() + (tok.expires_in - 60) * 1000 });
  return tok.access_token;
}

const clean = (s: string) => s.replace(/[<>]/g, ""); // YouTube rejects angle brackets in titles and descriptions
export const videoTitle = (title: string | undefined, text: string) =>
  clean((title?.trim() || text.split("\n").find((l) => l.trim())?.trim() || "New video")).slice(0, 100);

/** Starts a resumable upload as a private video. Returns Google's upload address (kept on the server). */
export async function startUpload(secret: YtSecret, o: { title: string; description: string; size: number; type: string }) {
  const token = await accessToken(secret.refreshToken);
  const res = await fetch(`${UPLOAD}?uploadType=resumable&part=snippet,status`, {
    method: "POST",
    headers: { authorization: "Bearer " + token, "content-type": "application/json; charset=utf-8", "x-upload-content-length": String(o.size), "x-upload-content-type": o.type || "video/*" },
    body: JSON.stringify({
      snippet: { title: o.title, description: clean(o.description).slice(0, 5000), categoryId: "22" },
      status: { privacyStatus: "private", selfDeclaredMadeForKids: false },
    }),
    signal: AbortSignal.timeout(60_000),
  });
  const url = res.headers.get("location");
  if (!res.ok || !url) throw new Error(`YouTube didn't accept the upload (${res.status}). ${(await res.text()).slice(0, 200)}`);
  return url;
}

/** Sends one piece of the file. Returns how many bytes YouTube has, or the video id when finished. */
export async function sendChunk(uploadUrl: string, bytes: ArrayBuffer, offset: number, total: number): Promise<{ received: number; videoId?: string }> {
  if (!uploadUrl.startsWith(UPLOAD + "?")) throw new Error("Invalid upload address.");
  const end = offset + bytes.byteLength - 1;
  const res = await fetch(uploadUrl, {
    method: "PUT", headers: { "content-range": `bytes ${offset}-${end}/${total}` }, body: bytes, signal: AbortSignal.timeout(120_000),
  });
  if (res.status === 308) {
    const range = res.headers.get("range"); // e.g. "bytes=0-8388607"
    return { received: range ? Number(range.split("-")[1]) + 1 : 0 };
  }
  const text = await res.text();
  if (!res.ok) throw new Error(`YouTube upload failed (${res.status}). ${text.slice(0, 200)}`);
  return { received: total, videoId: (JSON.parse(text) as { id: string }).id };
}

export const youtube: Adapter = {
  async connect() { throw new Error("Use Sign in with Google to connect YouTube."); },

  /** Makes the uploaded private video public, with the post's latest title and description. */
  async publish(_handle, secret, text, post) {
    const s = parseSecret(secret);
    const media = post.media ? JSON.parse(post.media) : {};
    const v = media.youtube as { videoId?: string; title?: string } | undefined;
    if (!v?.videoId) throw new Error("No video attached for YouTube. Open the post and add a video.");
    const token = await accessToken(s.refreshToken);
    const res = await google<{ status?: { privacyStatus?: string } }>(`${API}/videos?part=snippet,status`, {
      method: "PUT", token, headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: v.videoId,
        snippet: { title: videoTitle(v.title, text), description: clean(text).slice(0, 5000), categoryId: "22" },
        status: { privacyStatus: "public", selfDeclaredMadeForKids: false },
      }),
    });
    if (res.status?.privacyStatus !== "public") {
      throw new Error("YouTube kept the video private. Google locks uploads to private until the LiveHQ Google project passes YouTube's API audit. You can make it public in YouTube Studio.");
    }
    return { externalId: v.videoId, url: "https://youtu.be/" + v.videoId };
  },

  async metrics(_handle, secret, ids) {
    const token = await accessToken(parseSecret(secret).refreshToken);
    const out = new Map<string, Metrics>();
    for (let i = 0; i < ids.length; i += 50) {
      const r = await google<{ items?: { id: string; statistics: { likeCount?: string; commentCount?: string } }[] }>(
        `${API}/videos?part=statistics&id=${ids.slice(i, i + 50).map(encodeURIComponent).join(",")}`, { token });
      for (const it of r.items ?? []) out.set(it.id, { likes: Number(it.statistics.likeCount ?? 0), reposts: 0, replies: Number(it.statistics.commentCount ?? 0), quotes: 0 });
    }
    return out;
  },

  /** The channel's latest 50 uploads: public ones as published, private ones with a publish date as scheduled. */
  async importPosts(_handle, secret) {
    const s = parseSecret(secret);
    const token = await accessToken(s.refreshToken);
    const ch = await google<{ items?: { contentDetails: { relatedPlaylists: { uploads: string } } }[] }>(
      `${API}/channels?part=contentDetails&id=${encodeURIComponent(s.channelId)}`, { token });
    const uploads = ch.items?.[0]?.contentDetails.relatedPlaylists.uploads;
    if (!uploads) return [];
    const pl = await google<{ items?: { contentDetails: { videoId: string } }[] }>(
      `${API}/playlistItems?part=contentDetails&maxResults=50&playlistId=${encodeURIComponent(uploads)}`, { token });
    const ids = (pl.items ?? []).map((i) => i.contentDetails.videoId);
    if (!ids.length) return [];
    const vs = await google<{ items?: {
      id: string;
      snippet: { title: string; description?: string; publishedAt: string; thumbnails?: Record<string, { url: string }> };
      status: { privacyStatus: string; publishAt?: string };
      statistics?: { likeCount?: string; commentCount?: string };
    }[] }>(`${API}/videos?part=snippet,status,statistics&id=${ids.map(encodeURIComponent).join(",")}`, { token });
    const out: RemotePost[] = [];
    for (const v of vs.items ?? []) {
      const scheduled = v.status.privacyStatus === "private" && v.status.publishAt && new Date(v.status.publishAt) > new Date();
      const live = v.status.privacyStatus === "public" || v.status.privacyStatus === "unlisted";
      if (!scheduled && !live) continue; // private videos without a publish date stay out of the calendar
      const t = v.snippet.thumbnails ?? {};
      out.push({
        externalId: v.id, title: v.snippet.title, description: v.snippet.description ?? "",
        state: scheduled ? "scheduled" : "published",
        at: new Date(scheduled ? v.status.publishAt! : v.snippet.publishedAt).toISOString(),
        url: "https://youtu.be/" + v.id, thumbnail: (t.medium ?? t.default ?? t.high)?.url ?? null,
        metrics: { likes: Number(v.statistics?.likeCount ?? 0), reposts: 0, replies: Number(v.statistics?.commentCount ?? 0), quotes: 0 },
      });
    }
    return out;
  },

  /** The 100 newest comments across the channel's videos, with whether the channel has replied. */
  async comments(_handle, secret) {
    const s = parseSecret(secret);
    const token = await accessToken(s.refreshToken);
    type Thread = { id: string; snippet: { videoId?: string; totalReplyCount?: number; topLevelComment: { id: string; snippet: {
      authorDisplayName: string; authorProfileImageUrl?: string; authorChannelUrl?: string; authorChannelId?: { value?: string }; textDisplay: string; textOriginal?: string; likeCount?: number; publishedAt: string } } };
      replies?: { comments?: { snippet: { authorChannelId?: { value?: string } } }[] } };
    let r: { items?: Thread[] };
    try {
      r = await google(`${API}/commentThreads?part=snippet,replies&allThreadsRelatedToChannelId=${encodeURIComponent(s.channelId)}&maxResults=100&order=time&textFormat=plainText`, { token });
    } catch (e) {
      if (/disabled/i.test(e instanceof Error ? e.message : "")) return []; // comments turned off on the channel
      throw e;
    }
    return (r.items ?? []).map((t): RemoteComment => {
      const c = t.snippet.topLevelComment.snippet, vid = t.snippet.videoId ?? null;
      return {
        id: t.snippet.topLevelComment.id, postId: vid, author: c.authorDisplayName, authorAvatar: c.authorProfileImageUrl ?? null,
        authorUrl: c.authorChannelUrl ?? null, text: c.textOriginal ?? c.textDisplay, at: new Date(c.publishedAt).toISOString(),
        likes: c.likeCount ?? 0, replies: t.snippet.totalReplyCount ?? 0,
        answered: (t.replies?.comments ?? []).some((r) => r.snippet.authorChannelId?.value === s.channelId),
        mine: c.authorChannelId?.value === s.channelId,
        url: vid ? `https://www.youtube.com/watch?v=${vid}&lc=${t.snippet.topLevelComment.id}` : "https://studio.youtube.com/",
      };
    });
  },

  async reply(_handle, secret, commentId, text) {
    const s = parseSecret(secret);
    const token = await accessToken(s.refreshToken);
    await google(`${API}/comments?part=snippet`, { token, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ snippet: { parentId: commentId, textOriginal: text } }) });
  },

  async profile(_handle, secret) {
    const s = parseSecret(secret);
    const token = await accessToken(s.refreshToken);
    const r = await google<{ items?: ChannelItem[] }>(`${API}/channels?part=snippet,statistics&id=${encodeURIComponent(s.channelId)}`, { token });
    if (!r.items?.[0]) throw new Error("YouTube channel not found. It may have been deleted.");
    return channelProfile(r.items[0]);
  },

  async followers(_handle, secret) {
    const s = parseSecret(secret);
    const token = await accessToken(s.refreshToken);
    const r = await google<{ items?: { statistics: { subscriberCount?: string } }[] }>(`${API}/channels?part=statistics&id=${encodeURIComponent(s.channelId)}`, { token });
    return Number(r.items?.[0]?.statistics.subscriberCount ?? 0);
  },
};
