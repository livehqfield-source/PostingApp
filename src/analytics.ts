import { all } from "./db.js";
import { platform } from "./platforms/index.js";

interface Row {
  post_id: string; text: string; brand_id: string; published_at: string; platform: string;
  likes: number; reposts: number; replies: number; quotes: number; url: string | null;
}
const DEFAULT_BEST = ["12:30", "18:30", "07:45", "18:00", "11:15", "10:00", "19:30"];

async function rows(ws: string, brand: string | null, from: string, to: string): Promise<Row[]> {
  return await all<Row>(
    `SELECT p.id AS post_id, p.text, p.brand_id, p.published_at, t.platform, t.likes, t.reposts, t.replies, t.quotes, t.url
     FROM post_targets t JOIN posts p ON p.id = t.post_id
     WHERE p.workspace_id = ? AND t.status = 'published' AND p.published_at >= ? AND p.published_at < ?
     ${brand ? "AND p.brand_id = ?" : ""}`,
    ...(brand ? [ws, from, to, brand] : [ws, from, to]));
}
const eng = (r: Row) => r.likes + r.reposts + r.replies + r.quotes;
const localDate = (iso: string, off: number) => new Date(Date.parse(iso) - off * 60000);

async function followers(ws: string, brand: string | null, day: string): Promise<number> {
  const r = await all<{ f: number }>(
    `SELECT COALESCE(SUM(f),0) AS f FROM (
       SELECT (SELECT followers FROM follower_snapshots s WHERE s.account_id = a.id AND s.day <= ? ORDER BY day DESC LIMIT 1) AS f
       FROM accounts a WHERE a.workspace_id = ? ${brand ? "AND a.brand_id = ?" : ""})`,
    ...(brand ? [day, ws, brand] : [day, ws]));
  return Number(r[0]?.f ?? 0);
}

/** tzOffset is the browser's getTimezoneOffset(): minutes to add to local time to get UTC. */
export async function analytics(ws: string, brand: string | null, days: number, tzOffset: number) {
  const end = Date.now(), start = end - days * 864e5, prevStart = start - days * 864e5;
  const iso = (t: number) => new Date(t).toISOString();
  const cur = await rows(ws, brand, iso(start), iso(end));
  const prev = await rows(ws, brand, iso(prevStart), iso(start));

  const series: { day: string; engagement: number; posts: number }[] = [];
  const idx = new Map<string, number>();
  for (let i = days - 1; i >= 0; i--) {
    const d = localDate(iso(end - i * 864e5), tzOffset).toISOString().slice(0, 10);
    idx.set(d, series.length);
    series.push({ day: d, engagement: 0, posts: 0 });
  }
  const seenPost = new Set<string>();
  for (const r of cur) {
    const i = idx.get(localDate(r.published_at, tzOffset).toISOString().slice(0, 10));
    if (i === undefined) continue;
    series[i].engagement += eng(r);
    if (!seenPost.has(r.post_id)) { seenPost.add(r.post_id); series[i].posts++; }
  }
  const sum = (rs: Row[]) => rs.reduce((a, r) => a + eng(r), 0);
  const postsCount = (rs: Row[]) => new Set(rs.map((r) => r.post_id)).size;

  const byPlat = new Map<string, { total: number; n: number }>();
  for (const r of cur) {
    const b = byPlat.get(r.platform) ?? { total: 0, n: 0 };
    b.total += eng(r); b.n++; byPlat.set(r.platform, b);
  }
  const platforms = [...byPlat].map(([id, b]) => ({ id, name: platform(id)?.name ?? id, avg: +(b.total / b.n).toFixed(1), posts: b.n }))
    .sort((a, b) => b.avg - a.avg);

  const perPost = new Map<string, { id: string; text: string; brand_id: string; published_at: string; platforms: string[]; engagement: number; likes: number; reposts: number; replies: number; url: string | null }>();
  for (const r of cur) {
    const p = perPost.get(r.post_id) ?? { id: r.post_id, text: r.text, brand_id: r.brand_id, published_at: r.published_at, platforms: [], engagement: 0, likes: 0, reposts: 0, replies: 0, url: r.url };
    p.platforms.push(r.platform); p.engagement += eng(r); p.likes += r.likes; p.reposts += r.reposts; p.replies += r.replies;
    perPost.set(r.post_id, p);
  }
  const top = [...perPost.values()].sort((a, b) => b.engagement - a.engagement).slice(0, 5);

  const day = (t: number) => iso(t).slice(0, 10);
  const fNow = await followers(ws, brand, day(end)), fStart = await followers(ws, brand, day(start));
  const curEng = sum(cur), prevEng = sum(prev), curPosts = postsCount(cur), prevPosts = postsCount(prev);
  const change = (a: number, b: number) => (b === 0 ? (a > 0 ? null : 0) : +((a / b - 1) * 100).toFixed(0));

  // Weekend vs weekday, by local weekday (Mon=0).
  let we = 0, weN = 0, wd = 0, wdN = 0;
  for (const p of perPost.values()) {
    const wday = (localDate(p.published_at, tzOffset).getUTCDay() + 6) % 7;
    if (wday >= 5) { we += p.engagement; weN++; } else { wd += p.engagement; wdN++; }
  }

  return {
    days,
    kpis: {
      engagement: { value: curEng, change: change(curEng, prevEng) },
      posts: { value: curPosts, change: change(curPosts, prevPosts) },
      perPost: { value: curPosts ? +(curEng / curPosts).toFixed(1) : 0, change: change(curPosts ? curEng / curPosts : 0, prevPosts ? prevEng / prevPosts : 0) },
      followers: { value: fNow, gained: fNow - fStart },
    },
    series, platforms, top,
    weekend: { weekendAvg: weN ? +(we / weN).toFixed(1) : null, weekdayAvg: wdN ? +(wd / wdN).toFixed(1) : null },
    bestTimes: await bestTimes(ws, brand, tzOffset),
  };
}

/** Best local posting time per weekday (Mon..Sun) from the last 90 days; sensible defaults where there's no history. */
export async function bestTimes(ws: string, brand: string | null, tzOffset: number): Promise<{ time: string; fromData: boolean }[]> {
  const rs = await rows(ws, brand, new Date(Date.now() - 90 * 864e5).toISOString(), new Date().toISOString());
  const buckets = new Map<string, { total: number; n: number }>();
  for (const r of rs) {
    const d = localDate(r.published_at, tzOffset);
    const key = ((d.getUTCDay() + 6) % 7) + ":" + d.getUTCHours();
    const b = buckets.get(key) ?? { total: 0, n: 0 };
    b.total += eng(r); b.n++; buckets.set(key, b);
  }
  return DEFAULT_BEST.map((def, wd) => {
    let best: { h: number; avg: number } | null = null;
    for (let h = 0; h < 24; h++) {
      const b = buckets.get(wd + ":" + h);
      if (b && (!best || b.total / b.n > best.avg)) best = { h, avg: b.total / b.n };
    }
    return best ? { time: String(best.h).padStart(2, "0") + ":00", fromData: true } : { time: def, fromData: false };
  });
}

type A = Awaited<ReturnType<typeof analytics>>;
/** Plain-language insights without AI, computed from the numbers. */
export function basicInsights(a: A): { headline: string; insights: { title: string; detail: string; action: string }[] } {
  const k = a.kpis, out: { title: string; detail: string; action: string }[] = [];
  if (k.posts.value === 0) {
    return { headline: `No posts were published in the last ${a.days} days`, insights: [{ title: "Nothing to measure yet", detail: "Once posts go out, LiveHQ collects likes, reposts and replies every 15 minutes.", action: "Schedule your first post" }] };
  }
  const dir = k.engagement.change === null ? "is new" : k.engagement.change >= 0 ? `is up ${k.engagement.change}%` : `is down ${Math.abs(k.engagement.change)}%`;
  const headline = `Engagement ${dir} over the last ${a.days} days, across ${k.posts.value} post${k.posts.value === 1 ? "" : "s"}`;
  if (a.top[0]) out.push({ title: "Your best post", detail: `"${a.top[0].text.slice(0, 80)}${a.top[0].text.length > 80 ? "…" : ""}" got ${a.top[0].engagement} interactions, ${k.perPost.value ? (a.top[0].engagement / k.perPost.value).toFixed(1) + "×" : "well above"} your average.`, action: "Write another post like it" });
  if (a.platforms.length > 1) out.push({ title: `${a.platforms[0].name} works best`, detail: `Posts there average ${a.platforms[0].avg} interactions, against ${a.platforms[a.platforms.length - 1].avg} on ${a.platforms[a.platforms.length - 1].name}.`, action: `Post more on ${a.platforms[0].name}` });
  const w = a.weekend;
  if (w.weekendAvg !== null && w.weekdayAvg !== null && w.weekdayAvg > 0) {
    const d = Math.round((w.weekendAvg / w.weekdayAvg - 1) * 100);
    if (Math.abs(d) >= 10) out.push({ title: d < 0 ? `Weekends are ${Math.abs(d)}% quieter` : `Weekends do ${d}% better`, detail: d < 0 ? "Posts on Saturday and Sunday get fewer interactions than weekday posts." : "Your audience engages more with weekend posts.", action: d < 0 ? "Move a weekend post to Friday" : "Schedule more weekend posts" });
  }
  return { headline, insights: out.slice(0, 3) };
}
