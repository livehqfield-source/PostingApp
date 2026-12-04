import { bluesky } from "./bluesky.js";

export interface PublishResult { externalId: string; url: string }
export interface Metrics { likes: number; reposts: number; replies: number; quotes: number }

/** A connected account as an adapter sees it. Sessions are kept so we don't log in on every run. */
export interface AccountCtx {
  handle: string;
  secret: string;
  session?: string | null;
  saveSession?: (json: string | null) => Promise<void>;
}
export interface Adapter {
  /** Verify credentials. Returns the canonical handle and a session to store. */
  connect(ctx: AccountCtx): Promise<{ handle: string; session: string | null }>;
  publish(ctx: AccountCtx, text: string): Promise<PublishResult>;
  metrics?(ctx: AccountCtx, externalIds: string[]): Promise<Map<string, Metrics>>;
  followers?(ctx: AccountCtx): Promise<number>;
}

export interface PlatformInfo {
  id: string; name: string; short: string; color: string; limit: number;
  /** live = can connect and publish today; approval = needs the network's API approval first */
  availability: "live" | "approval";
  note: string;
  adapter?: Adapter;
}

export const PLATFORMS: PlatformInfo[] = [
  { id: "bs", name: "Bluesky", short: "BS", color: "#1185fe", limit: 300, availability: "live", note: "Connect with an app password from Bluesky settings.", adapter: bluesky },
  { id: "ig", name: "Instagram", short: "IG", color: "#d62976", limit: 2200, availability: "approval", note: "Needs Meta business verification and app review." },
  { id: "fb", name: "Facebook", short: "f", color: "#1877f2", limit: 63206, availability: "approval", note: "Needs Meta business verification and app review." },
  { id: "th", name: "Threads", short: "@", color: "#333333", limit: 500, availability: "approval", note: "Needs Meta app review for the Threads API." },
  { id: "tt", name: "TikTok", short: "TT", color: "#111111", limit: 2200, availability: "approval", note: "Needs TikTok's Content Posting API audit." },
  { id: "li", name: "LinkedIn", short: "in", color: "#0a66c2", limit: 3000, availability: "approval", note: "Needs LinkedIn developer app approval." },
  { id: "yt", name: "YouTube", short: "YT", color: "#e00000", limit: 5000, availability: "approval", note: "Needs a Google Cloud project and OAuth verification." },
  { id: "x", name: "X", short: "X", color: "#000000", limit: 280, availability: "approval", note: "Needs a paid X API plan." },
  { id: "pi", name: "Pinterest", short: "P", color: "#e60023", limit: 500, availability: "approval", note: "Needs Pinterest API access approval." },
];
export const PLATFORM_IDS = PLATFORMS.map((p) => p.id);
export const platform = (id: string) => PLATFORMS.find((p) => p.id === id);
