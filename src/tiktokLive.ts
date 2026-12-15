// TikTok LIVE games in the cloud: the games in public/tiktok/ connect to a LIVE through Euler Stream
// (a third-party TikTok LIVE service, eulerstream.com) instead of a bridge on the streamer's computer.
// The Euler API key stays here; a game page gets a short-lived token (JWT) that only opens one
// connection to one allowed TikTok username. https://www.eulerstream.com/docs/api/websockets
const EULER_API = "https://api.eulerstream.com";

/** A TikTok username as Euler and TikTok expect it: no @, lower case, letters, digits, _ and . only. */
export function cleanTikTokUser(input: string): string | null {
  const u = input.trim().replace(/^https?:\/\/(www\.)?tiktok\.com\//i, "").replace(/^@/, "").replace(/\/.*$/, "").toLowerCase();
  return /^[a-z0-9._]{2,24}$/.test(u) ? u : null;
}

async function euler<T>(path: string, key: string, body?: unknown): Promise<T> {
  const res = await fetch(EULER_API + path, {
    method: body ? "POST" : "GET",
    headers: { "x-api-key": key, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await res.json().catch(() => ({}))) as T & { message?: string };
  if (!res.ok) throw new Error(data.message || `Euler Stream answered ${res.status}`);
  return data;
}

/** Checks an Euler Stream API key and returns its account number (needed to make tokens). */
export async function eulerAccount(key: string): Promise<{ id: number; name: string }> {
  const r = await euler<{ account?: { id: number; name: string } }>("/accounts/me", key);
  if (!r.account?.id) throw new Error("Euler Stream didn't return the account for this key.");
  return { id: r.account.id, name: r.account.name };
}

/** A token that lets one browser page open one Euler Stream connection to @user's LIVE, for a few minutes. */
export async function eulerToken(key: string, accountId: number, user: string): Promise<string> {
  const r = await euler<{ token?: string }>(`/accounts/${accountId}/jwt/create`, key, {
    metadata: { version: "v2", expireAfter: 300, name: "hq-tiktok-games" },
    api: { enabled: false },
    websockets: { enabled: true, config: { allowedCreators: [user], maxWebSockets: 1 } },
  });
  if (!r.token) throw new Error("Euler Stream didn't return a token.");
  return r.token;
}

// Token requests are public (an OBS or LIVE Studio page isn't logged in), so they're limited per
// username to protect the Euler Stream account's daily allowance (1,500 requests on the free plan).
const asks = new Map<string, number[]>();
export function tokenAllowed(user: string, max = 40, windowMs = 10 * 60_000): boolean {
  const t = Date.now(), list = (asks.get(user) ?? []).filter((x) => t - x < windowMs);
  if (list.length >= max) { asks.set(user, list); return false; }
  list.push(t); asks.set(user, list); return true;
}
