// The website's free "Rate your online presence" tool.
// Runs the Chrome extension's checker (presence-analyzer.cjs) on the server, with a fetch that
// only reaches public internet addresses: never this server, its network or cloud metadata.
import { readFileSync } from "node:fs";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import vm from "node:vm";

const MAX_BYTES = 2_000_000; // stop reading a page after 2 MB
const MAX_REDIRECTS = 5;

/** True for addresses that aren't on the public internet. */
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
      (a === 169 && b === 254) ||           // link-local, cloud metadata
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
  }
  const v6 = ip.toLowerCase();
  const mapped = v6.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateAddress(mapped[1]);
  return v6 === "::" || v6 === "::1" || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6) || v6.startsWith("ff") || v6.startsWith("64:ff9b:");
}

/** Throws unless the URL is http(s) on a normal port and every address its host resolves to is public. */
export async function assertPublicUrl(raw: string): Promise<URL> {
  const u = new URL(raw);
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("Only web addresses can be checked");
  if (u.username || u.password) throw new Error("Addresses with a login can't be checked");
  if (u.port && u.port !== "80" && u.port !== "443") throw new Error("That address uses an unusual port");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!host.includes(".") && !isIP(host)) throw new Error("That isn't a public website address");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true, verbatim: true });
  if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) throw new Error("That address isn't on the public internet");
  return u;
}

/** A fetch for the checker: public addresses only, redirects checked hop by hop, size-limited. */
async function safeFetch(input: string, init: { signal?: AbortSignal } = {}) {
  let url = input;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublicUrl(url);
    const r = await fetch(url, {
      signal: init.signal, redirect: "manual",
      headers: { "User-Agent": "Mozilla/5.0 (compatible; HQLivePresenceCheck/1.0)", Accept: "text/html,*/*;q=0.8" },
    });
    const loc = r.headers.get("location");
    if (r.status >= 300 && r.status < 400 && loc) { url = new URL(loc, url).href; await r.body?.cancel(); continue; }
    let text = "";
    if (r.body) {
      const reader = r.body.getReader(), dec = new TextDecoder();
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        text += dec.decode(value, { stream: true });
        if (size > MAX_BYTES) { await reader.cancel(); break; }
      }
    }
    return { ok: r.ok, status: r.status, url, text: async () => text };
  }
  throw new Error("Too many redirects");
}

// The checker runs in its own sandbox whose only way out is safeFetch.
type Presence = { analyzeBusiness: (input: object, opts: object) => Promise<any> };
let presence: Presence | null = null;
function checker(): Presence {
  if (presence) return presence;
  const src = readFileSync(new URL("./presence-analyzer.cjs", import.meta.url), "utf8");
  const sandbox: Record<string, unknown> = { fetch: safeFetch, URL, URLSearchParams, AbortController, setTimeout, clearTimeout, TextDecoder, console };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: "presence-analyzer.cjs" });
  presence = (sandbox as { PRESENCE: Presence }).PRESENCE;
  return presence;
}

export type RateInput = { name: string; website?: string; facebook?: string; instagram?: string; tiktok?: string };

const cache = new Map<string, { at: number; result: unknown }>();
let running = 0;

/** Rates a business's online presence 1–5. Results are kept for an hour. */
export async function ratePresence(input: RateInput) {
  let website = (input.website || "").trim();
  if (website && !/^https?:\/\//i.test(website)) website = "https://" + website;
  if (website) await assertPublicUrl(website); // a clear message before any work
  const socials = [input.facebook, input.instagram, input.tiktok].map((s) => (s || "").trim()).filter(Boolean)
    .map((s) => (/^https?:\/\//i.test(s) ? s : "https://" + s));
  const key = JSON.stringify([website.toLowerCase(), socials.map((s) => s.toLowerCase()).sort()]);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 3600_000) return hit.result;
  if (running >= 4) throw new Error("Lots of people are checking right now. Try again in a minute.");
  running++;
  try {
    const r = await checker().analyzeBusiness({ website: website || null, knownSocials: socials, name: input.name }, { pagespeed: false });
    const result = {
      name: r.name, overall: r.overall, verdict: r.verdict,
      website: r.website ? { score: r.website.score, url: r.website.finalUrl || r.website.url, checks: r.website.checks.map((c: any) => ({ label: c.label, ok: c.ok, tip: c.tip })) } : null,
      socials: r.socials.filter((s: any) => s.core || s.found).map((s: any) => ({ platform: s.platform, label: s.label, found: s.found, score: s.score, verified: !!s.verified, details: s.details })),
    };
    cache.set(key, { at: Date.now(), result });
    if (cache.size > 500) cache.delete(cache.keys().next().value!);
    return result;
  } finally {
    running--;
  }
}
