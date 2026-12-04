import { all, get, logActivity, newId, now, run, type AccountRow, type PostRow, type TargetRow } from "./db.js";
import { platform } from "./platforms/index.js";
import { decrypt } from "./security.js";

const short = (s: string) => (s.length > 40 ? s.slice(0, 39) + "…" : s);

/** Publish one post to every platform it targets. Records a result per platform. */
export async function publishPost(post: PostRow): Promise<string> {
  // Claim the post so two scheduler ticks never publish it twice.
  const claimed = await run("UPDATE posts SET status='publishing', updated_at=? WHERE id=? AND status IN ('scheduled','failed','partial')", now(), post.id);
  if (claimed.changes === 0) return post.status;
  const platforms: string[] = JSON.parse(post.platforms);
  const done = new Set((await all<TargetRow>("SELECT * FROM post_targets WHERE post_id=? AND status='published'", post.id)).map((t) => t.platform));
  await run("DELETE FROM post_targets WHERE post_id=? AND status!='published'", post.id);
  let ok = done.size, failed = 0;
  for (const pid of platforms) {
    if (done.has(pid)) continue;
    const info = platform(pid);
    const acct = await get<AccountRow>("SELECT * FROM accounts WHERE brand_id=? AND platform=? AND status='ok' ORDER BY created_at LIMIT 1", post.brand_id, pid);
    let status = "failed", externalId: string | null = null, url: string | null = null, error: string | null = null;
    if (!info?.adapter) error = `${info?.name ?? pid} publishing isn't available yet. ${info?.note ?? ""}`.trim();
    else if (!acct) error = `No ${info.name} account connected for this brand.`;
    else if (acct.demo || !acct.secret_enc) error = "This is a sample account and can't publish.";
    else {
      try {
        const r = await info.adapter.publish(acct.handle, decrypt(acct.secret_enc), post.text, post);
        status = "published"; externalId = r.externalId; url = r.url;
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
      }
    }
    await run("INSERT INTO post_targets (id, post_id, platform, account_id, status, external_id, url, error) VALUES (?,?,?,?,?,?,?,?)",
      newId("tg"), post.id, pid, acct?.id ?? null, status, externalId, url, error);
    if (status === "published") ok++; else failed++;
  }
  const final = failed === 0 ? "published" : ok > 0 ? "partial" : "failed";
  await run("UPDATE posts SET status=?, published_at=COALESCE(published_at, CASE WHEN ? > 0 THEN ? END), updated_at=? WHERE id=?", final, ok, now(), now(), post.id);
  await logActivity(post.workspace_id, final === "published" ? `Published "${short(post.text)}"` : final === "partial" ? `Published "${short(post.text)}" to some platforms; others failed` : `Couldn't publish "${short(post.text)}"`);
  return final;
}

export async function publishDue() {
  const due = await all<PostRow>("SELECT * FROM posts WHERE status='scheduled' AND demo=0 AND scheduled_at <= ? ORDER BY scheduled_at LIMIT 20", now());
  for (const p of due) await publishPost(p);
}

/** Pull likes, reposts and replies for posts published in the last 30 days, and a daily follower count. */
export async function refreshMetrics() {
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const accounts = await all<AccountRow>("SELECT * FROM accounts WHERE status='ok' AND demo=0 AND secret_enc IS NOT NULL");
  const day = now().slice(0, 10);
  for (const a of accounts) {
    const adapter = platform(a.platform)?.adapter;
    if (!adapter || !a.secret_enc) continue;
    const secret = decrypt(a.secret_enc);
    try {
      if (adapter.profile) {
        const p = await adapter.profile(a.handle, secret);
        await run("UPDATE accounts SET profile=?, handle=COALESCE(?, handle), last_error=NULL WHERE id=?", JSON.stringify(p), typeof p.title === "string" ? p.title : null, a.id);
      }
      if (adapter.followers) {
        const f = await adapter.followers(a.handle, secret);
        await run("INSERT INTO follower_snapshots (account_id, day, followers) VALUES (?,?,?) ON CONFLICT(account_id, day) DO UPDATE SET followers=excluded.followers", a.id, day, f);
      }
      if (adapter.metrics) {
        const targets = await all<TargetRow>(
          "SELECT t.* FROM post_targets t JOIN posts p ON p.id=t.post_id WHERE t.account_id=? AND t.status='published' AND t.external_id IS NOT NULL AND p.published_at >= ?",
          a.id, since);
        if (!targets.length) continue;
        const m = await adapter.metrics(a.handle, secret, targets.map((t) => t.external_id!));
        for (const t of targets) {
          const v = m.get(t.external_id!);
          if (v) await run("UPDATE post_targets SET likes=?, reposts=?, replies=?, quotes=?, metrics_at=? WHERE id=?", v.likes, v.reposts, v.replies, v.quotes, now(), t.id);
        }
      }
    } catch (e) {
      await run("UPDATE accounts SET last_error=? WHERE id=?", e instanceof Error ? e.message : String(e), a.id);
    }
  }
}

let busy = false;
/** One scheduler pass: publish everything that's due. Safe to call often; overlapping calls are skipped. */
export async function tick() {
  if (busy) return;
  busy = true;
  try { await publishDue(); } catch (e) { console.error("publish tick failed", e); } finally { busy = false; }
}

let started = false;
export function startScheduler() {
  if (started) return;
  started = true;
  setInterval(tick, 30_000).unref();
  setInterval(() => refreshMetrics().catch((e) => console.error("metrics refresh failed", e)), 15 * 60_000).unref();
  setTimeout(tick, 2_000).unref();
  setTimeout(() => refreshMetrics().catch(() => {}), 10_000).unref();
}
