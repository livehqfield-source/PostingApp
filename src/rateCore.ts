// The rating tool's shared part: tidies the links, caches results for an hour and limits how many
// checks run at once. The server (rate.ts) and the Cloudflare worker (worker/index.ts) each give it
// their own way to load the checker and to vet addresses.
export type Presence = { analyzeBusiness: (input: object, opts: object) => Promise<any> };
export type RateInput = { name: string; website?: string; facebook?: string; instagram?: string; tiktok?: string };

export function makeRater(checker: () => Presence, assertPublicUrl: (url: string) => Promise<unknown>) {
  const cache = new Map<string, { at: number; result: unknown }>();
  let running = 0;
  /** Rates a business's online presence 1-5. Results are kept for an hour. */
  return async function ratePresence(input: RateInput) {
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
        name: r.name, overall: r.overall, verdict: r.verdict, emails: r.emails || [],
        website: r.website ? { score: r.website.score, url: r.website.finalUrl || r.website.url, checks: r.website.checks.map((c: any) => ({ label: c.label, ok: c.ok, tip: c.tip })) } : null,
        socials: r.socials.filter((s: any) => s.core || s.found).map((s: any) => ({ platform: s.platform, label: s.label, found: s.found, score: s.score, verified: !!s.verified, details: s.details })),
      };
      cache.set(key, { at: Date.now(), result });
      if (cache.size > 500) cache.delete(cache.keys().next().value!);
      return result;
    } finally {
      running--;
    }
  };
}
