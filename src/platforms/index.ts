import { bluesky } from "./bluesky.js";
import { youtube } from "./youtube.js";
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
  adapter?: Adapter;
}

export const PLATFORMS: PlatformInfo[] = [
  { id: "bs", name: "Bluesky", short: "BS", color: "#1185fe", limit: 300, availability: "live", hidden: true, connect: "password", note: "Connect with an app password from Bluesky settings.", adapter: bluesky },
  { id: "ig", name: "Instagram", short: "IG", color: "#d62976", limit: 2200, availability: "approval", note: "Needs Meta business verification and app review." },
  { id: "fb", name: "Facebook", short: "f", color: "#1877f2", limit: 63206, availability: "approval", note: "Needs Meta business verification and app review." },
  { id: "th", name: "Threads", short: "@", color: "#333333", limit: 500, availability: "approval", note: "Needs Meta app review for the Threads API." },
  { id: "tt", name: "TikTok", short: "TT", color: "#111111", limit: 2200, availability: "approval", note: "Needs TikTok's Content Posting API audit." },
  { id: "li", name: "LinkedIn", short: "in", color: "#0a66c2", limit: 3000, availability: "approval", note: "Needs LinkedIn developer app approval." },
  { id: "yt", name: "YouTube", short: "YT", color: "#e00000", limit: 5000, availability: "approval", connect: "oauth", note: "Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to switch on YouTube.", adapter: youtube },
  { id: "x", name: "X", short: "X", color: "#000000", limit: 280, availability: "approval", note: "Needs a paid X API plan." },
  { id: "pi", name: "Pinterest", short: "P", color: "#e60023", limit: 500, availability: "approval", note: "Needs Pinterest API access approval." },
];
export const PLATFORM_IDS = PLATFORMS.map((p) => p.id);
export const platform = (id: string) => PLATFORMS.find((p) => p.id === id);

/** Platforms as the app shows them: YouTube is live once Google keys are configured. */
export function platformList(): PlatformInfo[] {
  const ytOn = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
  return PLATFORMS.filter((p) => !p.hidden).map((p) => p.id === "yt" && ytOn ? { ...p, availability: "live" as const, note: "Sign in with Google and pick the channel. Repeat for each channel." } : p);
}
