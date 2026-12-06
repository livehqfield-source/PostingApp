import { bluesky } from "./bluesky.js";
import { youtube } from "./youtube.js";
import { facebook, instagram, threads, tiktok, linkedin, providerFor, providerReady } from "./social.js";
import type { PostRow } from "../db.js";

export interface PublishResult { externalId: string; url: string }
export interface Metrics { likes: number; reposts: number; replies: number; quotes: number }
export interface RemoteComment {
  id: string; postId: string | null; author: string; authorAvatar: string | null; authorUrl: string | null;
  text: string; at: string; likes: number; replies: number; url: string;
  /** The channel itself has replied to this comment. */
  answered?: boolean;
  /** Written by the channel itself. */
  mine?: boolean;
}
export interface RemotePost {
  externalId: string; title: string; description: string;
  state: "published" | "scheduled"; at: string; url: string; thumbnail: string | null; metrics: Metrics;
}

export interface Adapter {
  /** Verify credentials. Returns the canonical handle. */
  connect(handle: string, secret: string): Promise<{ handle: string }>;
  publish(handle: string, secret: string, text: string, post: PostRow): Promise<PublishResult>;
  metrics?(handle: string, secret: string, externalIds: string[]): Promise<Map<string, Metrics>>;
  followers?(handle: string, secret: string): Promise<number>;
  /** Recent and scheduled posts made outside LiveHQ, to show on the calendar. */
  importPosts?(handle: string, secret: string): Promise<RemotePost[]>;
  /** Latest comments people left on this account's posts, newest first. */
  comments?(handle: string, secret: string): Promise<RemoteComment[]>;
  /** Posts a reply to a comment as the connected account. */
  reply?(handle: string, secret: string, commentId: string, text: string): Promise<void>;
  /** Details for the account card (logo, counts). Refreshed with the metrics. */
  profile?(handle: string, secret: string): Promise<Record<string, unknown>>;
  textLength?(text: string): number;
}

export interface PlatformInfo {
  id: string; name: string; short: string; color: string; limit: number;
  /** live = can connect and publish today; approval = needs the network's API approval first */
  availability: "live" | "approval";
  /** Not shown in the app (kept so it can be switched back on). */
  hidden?: boolean;
  /** password = handle + app password form; oauth = "Sign in with …" button */
  connect?: "password" | "oauth";
  note: string;
  /** Which sign-in this network uses (its setup guide): google, meta, instagram, threads, tiktok, linkedin. */
  setup?: string;
  adapter?: Adapter;
}

export const PLATFORMS: PlatformInfo[] = [
  { id: "bs", name: "Bluesky", short: "BS", color: "#1185fe", limit: 300, availability: "live", hidden: true, connect: "password", note: "Connect with an app password from Bluesky settings.", adapter: bluesky },
  { id: "ig", name: "Instagram", short: "IG", color: "#d62976", limit: 2200, availability: "approval", connect: "oauth", setup: "instagram", note: "Business or creator accounts. Sign in with Instagram.", adapter: instagram },
  { id: "fb", name: "Facebook", short: "f", color: "#1877f2", limit: 63206, availability: "approval", connect: "oauth", setup: "meta", note: "Facebook Pages you manage. Sign in with Facebook and pick the Page.", adapter: facebook },
  { id: "th", name: "Threads", short: "@", color: "#333333", limit: 500, availability: "approval", connect: "oauth", setup: "threads", note: "Sign in with Threads.", adapter: threads },
  { id: "tt", name: "TikTok", short: "TT", color: "#111111", limit: 2200, availability: "approval", connect: "oauth", setup: "tiktok", note: "Sign in with TikTok. Videos and stats come in, and planned videos are sent to your TikTok inbox to post.", adapter: tiktok },
  { id: "li", name: "LinkedIn", short: "in", color: "#0a66c2", limit: 3000, availability: "approval", connect: "oauth", setup: "linkedin", note: "Personal profiles. Company pages need LinkedIn's approval.", adapter: linkedin },
  { id: "yt", name: "YouTube", short: "YT", color: "#e00000", limit: 5000, availability: "approval", connect: "oauth", setup: "google", note: "Sign in with Google and pick the channel. Repeat for each channel.", adapter: youtube },
  { id: "x", name: "X", short: "X", color: "#000000", limit: 280, availability: "approval", setup: "x", note: "X charges for its API (from about $200 a month)." },
  { id: "pi", name: "Pinterest", short: "P", color: "#e60023", limit: 500, availability: "approval", setup: "pinterest", note: "Pinterest has to approve LiveHQ first." },
];
export const PLATFORM_IDS = PLATFORMS.map((p) => p.id);
export const platform = (id: string) => PLATFORMS.find((p) => p.id === id);

/** Platforms as the app shows them: a network is live once its app keys are in the host's settings. */
export function platformList(): PlatformInfo[] {
  return PLATFORMS.filter((p) => !p.hidden).map((p) => {
    const on = p.id === "yt" ? Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) : (() => { const pr = providerFor(p.id); return pr ? providerReady(pr) : false; })();
    return on ? { ...p, availability: "live" as const } : p;
  });
}
