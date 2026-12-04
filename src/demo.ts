import { all, newId, now, tx, type Stmt } from "./db.js";

// Sample data so a new workspace can be explored before connecting real accounts.
// Everything is flagged demo=1, never publishes, and is removed in one click.
const PAST = [
  ["Monday starts with a cortado. Our new winter blend is on bar all week.", 0],
  ["60 seconds behind the bar: how we steam oat milk without the bubbles.", 0],
  ["Pour-over class every Wednesday. 6 seats, beans included.", 0],
  ["Rainy day, warm cup. We're open until 6.", 0],
  ["Meet Sam, our newest barista. Ask about the cold brew.", 0],
  ["6am crew showed up in the snow. Respect.", 1],
  ["3 mobility moves for desk workers. Do them before your 3pm slump.", 1],
  ["Saturday open gym 9 to 12. Bring a friend free this month.", 1],
  ["Form check Friday: the hip hinge, explained in one post.", 1],
] as const;

export async function seedDemo(ws: string) {
  const q: Stmt[] = [];
  const run = (sql: string, ...a: (string | number | null)[]) => q.push([sql, ...a]);
  {
    const t = now();
    const brands = [
      { id: newId("br"), name: "Harbor Coffee Co. (sample)", color: "#b5651d", handle: "harborcoffee.sample", base: 140 },
      { id: newId("br"), name: "Northfield Fitness (sample)", color: "#1d4ed8", handle: "northfieldfit.sample", base: 410 },
    ];
    let s = 42;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (const b of brands) {
      run("INSERT INTO brands (id, workspace_id, name, color, demo, created_at) VALUES (?,?,?,?,1,?)", b.id, ws, b.name, b.color, t);
      const acct = newId("ac");
      run("INSERT INTO accounts (id, workspace_id, brand_id, platform, handle, secret_enc, status, demo, created_at) VALUES (?,?,?,?,?,NULL,'ok',1,?)", acct, ws, b.id, "yt", b.handle, t);
      for (let d = 60; d >= 0; d--) {
        const day = new Date(Date.now() - d * 864e5).toISOString().slice(0, 10);
        run("INSERT INTO follower_snapshots (account_id, day, followers) VALUES (?,?,?)", acct, day, Math.round(b.base + (60 - d) * (1.2 + rnd())));
      }
      (b as typeof b & { acct: string }).acct = acct;
    }
    // ~45 days of published history, a post every 2-3 days per brand.
    let i = 0;
    for (let d = 44; d >= 1; d -= 2 + (i % 2)) {
      for (const [bi, b] of brands.entries()) {
        const choices = PAST.filter((p) => p[1] === bi);
        const text = choices[(i + bi) % choices.length][0];
        const at = new Date(Date.now() - d * 864e5);
        at.setUTCHours(bi ? 17 : 12, 30, 0, 0);
        const weekend = at.getUTCDay() === 0 || at.getUTCDay() === 6;
        const boost = (1 + (44 - d) / 50) * (weekend ? 0.75 : 1) * (bi ? 1.6 : 1);
        const pid = newId("po");
        run("INSERT INTO posts (id, workspace_id, brand_id, text, platforms, scheduled_at, status, demo, published_at, created_at, updated_at) VALUES (?,?,?,?,?,?,'published',1,?,?,?)",
          pid, ws, b.id, text, JSON.stringify(["yt"]), at.toISOString(), at.toISOString(), t, t);
        run("INSERT INTO post_targets (id, post_id, platform, account_id, status, likes, reposts, replies, quotes, metrics_at) VALUES (?,?,?,?, 'published', ?,?,?,?,?)",
          newId("tg"), pid, "yt", (b as typeof b & { acct: string }).acct,
          Math.round((8 + rnd() * 18) * boost), Math.round((1 + rnd() * 5) * boost), Math.round(rnd() * 6 * boost), Math.round(rnd() * 2), t);
      }
      i++;
    }
    // Upcoming work: scheduled, waiting on a client, and changes requested.
    const up = (days: number, h: number, m: number) => { const x = new Date(Date.now() + days * 864e5); x.setHours(h, m, 0, 0); return x.toISOString(); };
    const next: [number, string, string[], string, string, number, number, string?][] = [
      [0, "Gingerbread latte is back. Real ginger, molasses, no syrup pumps.", ["yt", "ig"], "scheduled", "", 1, 7],
      [1, "New year, no resolutions. Just 3 classes a week. January memberships open now.", ["yt", "ig", "tt"], "changes", "Can we mention the free trial week? Otherwise looks great.", 2, 18],
      [0, "Holiday gift boxes: two bags of beans, a ceramic mug and a handwritten card. Order by Dec 18.", ["yt", "ig", "fb"], "approval", "", 2, 11],
      [0, "Staff picks: what our team orders when nobody is watching.", ["yt"], "draft", "", 3, 12],
      [1, "Saturday open gym 9 to 12. Bring a friend free this month.", ["yt", "fb"], "scheduled", "", 4, 9],
    ];
    for (const [bi, text, plats, status, note, days, h] of next) {
      run("INSERT INTO posts (id, workspace_id, brand_id, text, platforms, scheduled_at, status, note, demo, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,1,?,?)",
        newId("po"), ws, brands[bi].id, text, JSON.stringify(plats), up(days, h, 30), status, note, t, t);
    }
    run("INSERT INTO activity (workspace_id, at, message) VALUES (?,?,?)", ws, t, "Sample data added");
  }
  await tx(q);
}

export function clearDemo(ws: string) {
  return deleteBrands("workspace_id=? AND demo=1", ws);
}

/** Deletes brands and everything that belongs to them, without relying on foreign-key cascades. */
export async function deleteBrands(where: string, ...params: string[]) {
  const ids = (await all<{ id: string }>(`SELECT id FROM brands WHERE ${where}`, ...params)).map((b) => b.id);
  const q: Stmt[] = [];
  for (const id of ids) {
    q.push(
      ["DELETE FROM post_targets WHERE post_id IN (SELECT id FROM posts WHERE brand_id=?)", id],
      ["DELETE FROM reviews WHERE post_id IN (SELECT id FROM posts WHERE brand_id=?)", id],
      ["DELETE FROM posts WHERE brand_id=?", id],
      ["DELETE FROM follower_snapshots WHERE account_id IN (SELECT id FROM accounts WHERE brand_id=?)", id],
      ["DELETE FROM accounts WHERE brand_id=?", id],
      ["DELETE FROM brands WHERE id=?", id],
    );
  }
  if (q.length) await tx(q);
}
