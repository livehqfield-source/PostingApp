// Visitor stats for the agency website, shown on the backend's Website page.
// No cookies and no IP addresses are stored. A visitor is a hash of IP + browser that changes every day,
// so people are counted once a day but can't be followed from one day to the next.
import { all, run, get, now } from "./db.js";

export { SITE_EVENTS, isBot, deviceOf, sourceOf, visitorOf, type SiteEvent } from "./siteEvents.js";
import { SITE_EVENTS, type SiteEvent } from "./siteEvents.js";

export async function recordHit(h: { kind: SiteEvent; path: string; source: string; device: string; visitor: string }) {
  await run("INSERT INTO site_visits (at, kind, path, source, device, visitor) VALUES (?,?,?,?,?,?)", now(), h.kind, h.path.slice(0, 120), h.source, h.device, h.visitor);
}

let lastPrune = 0;
/** Keeps about 13 months of stats. */
export async function pruneVisits() {
  if (Date.now() - lastPrune < 6 * 3600_000) return;
  lastPrune = Date.now();
  await run("DELETE FROM site_visits WHERE at < ?", new Date(Date.now() - 400 * 864e5).toISOString());
}

/** Pages of the games and overlays site (HQ Live Games); everything else is the agency website. */
export const isGamesPath = (p: string) => /^\/(hub|tiktok-games|tiktok|multi-chat|beta)(\/|$)/.test(p);
export type Site = "agency" | "games";
const GAME_PAGES: Record<string, string> = { "/hub": "LIVE games", "/hub/home": "Arcade", "/hub/arcade": "Arcade", "/hub/games": "LIVE games", "/hub/overlays": "Overlays", "/hub/theme": "Overlay themes", "/hub/library": "Library", "/hub/profile": "Profile", "/hub/plugins": "Plugins", "/hub/play": "Playing a game", "/tiktok-games": "TikTok LIVE games page", "/multi-chat": "Multi-chat page", "/beta": "Beta page" };

interface Row { at: string; kind: string; path: string; source: string; device: string; visitor: string }
const PAGE_NAMES: Record<string, string> = { "/": "Home", "/services": "Services", "/how-we-work": "How we work", "/client-portal": "Client portal", "/packages": "Packages", "/faq": "FAQ", "/contact": "Contact", "/guides": "Guides", "/free-page-check": "Free page check", "/privacy": "Privacy policy", "/terms": "Terms" };

export async function siteStats(workspaceId: string, days: number, tz: string, site: Site = "agency") {
  const end = Date.now(), start = end - days * 864e5, prevStart = start - days * 864e5;
  const ofSite = (path: string) => isGamesPath(path) === (site === "games");
  const rows = (await all<Row>("SELECT at, kind, path, source, device, visitor FROM site_visits WHERE at >= ? ORDER BY at", new Date(prevStart).toISOString())).filter((r) => ofSite(r.path));
  // Enquiries come through the agency website's form
  const leadRows = site === "agency" ? await all<{ created_at: string }>("SELECT created_at FROM leads WHERE workspace_id=? AND created_at >= ?", workspaceId, new Date(prevStart).toISOString()) : [];
  let fmt: Intl.DateTimeFormat;
  try { fmt = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }); } catch { fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg", year: "numeric", month: "2-digit", day: "2-digit" }); }
  const dayOf = (iso: string) => fmt.format(new Date(iso));
  const cur = rows.filter((r) => Date.parse(r.at) >= start), prev = rows.filter((r) => Date.parse(r.at) < start);

  const summarise = (rs: Row[], leads: number) => {
    const views = rs.filter((r) => r.kind === "view");
    return {
      visitors: new Set(views.map((r) => r.visitor + dayOf(r.at))).size,
      views: views.length,
      whatsapp: rs.filter((r) => r.kind === "whatsapp").length,
      leads,
    };
  };
  const nowS = summarise(cur, leadRows.filter((l) => Date.parse(l.created_at) >= start).length);
  const prevS = summarise(prev, leadRows.filter((l) => Date.parse(l.created_at) < start).length);
  const change = (a: number, b: number) => (b ? Math.round(((a - b) / b) * 100) : a ? null : 0);

  // One entry per day, oldest first, including days with no visits
  const daily: { day: string; visitors: number; views: number }[] = [];
  for (let i = days - 1; i >= 0; i--) { const d = dayOf(new Date(end - i * 864e5).toISOString()); if (!daily.some((x) => x.day === d)) daily.push({ day: d, visitors: 0, views: 0 }); }
  const seen = new Set<string>();
  for (const r of cur) {
    if (r.kind !== "view") continue;
    const d = dayOf(r.at), e = daily.find((x) => x.day === d);
    if (!e) continue;
    e.views++;
    if (!seen.has(r.visitor + d)) { seen.add(r.visitor + d); e.visitors++; }
  }

  const top = (key: (r: Row) => string, rs: Row[], n = 8) => {
    const m = new Map<string, Set<string>>();
    for (const r of rs) { const k = key(r); if (!m.has(k)) m.set(k, new Set()); m.get(k)!.add(r.visitor + dayOf(r.at)); }
    return [...m].map(([name, s]) => ({ name, visitors: s.size })).sort((a, b) => b.visitors - a.visitors).slice(0, n);
  };
  const views = cur.filter((r) => r.kind === "view");
  const pages = (() => {
    const m = new Map<string, number>();
    for (const r of views) m.set(r.path, (m.get(r.path) ?? 0) + 1);
    return [...m].map(([path, views]) => ({ path, name: PAGE_NAMES[path] ?? GAME_PAGES[path] ?? (path.startsWith("/tiktok/") ? "Game demo: " + path.slice(8).replace(/-/g, " ") : path.startsWith("/guides/") ? "Guide: " + path.slice(8).replace(/-/g, " ") : path), views })).sort((a, b) => b.views - a.views).slice(0, 10);
  })();
  const clicks = SITE_EVENTS.filter((k) => k !== "view").map((k) => ({ kind: k, count: cur.filter((r) => r.kind === k).length }));
  const last = [...cur].reverse().find((r) => r.kind === "view") ?? (await all<{ at: string; path: string }>("SELECT at, path FROM site_visits WHERE kind='view' ORDER BY at DESC LIMIT 200")).find((r) => ofSite(r.path));

  return {
    days, site,
    kpis: Object.fromEntries((Object.keys(nowS) as (keyof typeof nowS)[]).map((k) => [k, { value: nowS[k], change: change(nowS[k], prevS[k]) }])),
    daily, pages, clicks,
    sources: top((r) => r.source, views),
    devices: top((r) => r.device, views, 3),
    lastVisit: last?.at ?? null,
  };
}
