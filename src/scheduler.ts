import { all, get, localMedia, logActivity, newId, now, run, tx, type AccountRow, type PostRow, type Stmt, type TargetRow } from "./db.js";
import { platform } from "./platforms/index.js";
import { tiktokPostStatus } from "./platforms/social.js";
import { decrypt } from "./security.js";

const short = (s: string) => (s.length > 40 ? s.slice(0, 39) + "…" : s);

/** Publish one post to every platform it targets. Records a result per platform. */
export async function publishPost(post: PostRow): Promise<string> {
  // Claim the post so two scheduler ticks never publish it twice.
  const claimed = await run("UPDATE posts SET status='publishing', updated_at=? WHERE id=? AND status IN ('scheduled','failed','partial')", now(), post.id);
  if (claimed.changes === 0) return post.status;
  post = { ...post, media: localMedia(post.media) };
  const platforms: string[] = JSON.parse(post.platforms);
  const done = new Set((await all<TargetRow>("SELECT * FROM post_targets WHERE post_id=? AND status='published'", post.id)).map((t) => t.platform));
  await run("DELETE FROM post_targets WHERE post_id=? AND status!='published'", post.id);
  // Trying again after TikTok turned the video down: this try gets its own answer
  const again = post.media ? JSON.parse(post.media) : {};
  if (again.tiktok?.result && !done.has("tt")) { delete again.tiktok.result; await run("UPDATE posts SET media=? WHERE id=?", JSON.stringify(again), post.id); }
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

/** Asks TikTok how a Direct Post is getting on, and saves the answer once it's final. */
export async function checkTiktokPost(post: PostRow): Promise<"processing" | "live" | "failed"> {
  const media = post.media ? JSON.parse(post.media) : {};
  if (media.tiktok?.result) return media.tiktok.result;
  const t = await get<{ id: string; external_id: string; secret_enc: string }>("SELECT t.id, t.external_id, a.secret_enc FROM post_targets t JOIN accounts a ON a.id=t.account_id WHERE t.post_id=? AND t.platform='tt' AND t.status='published' AND t.external_id IS NOT NULL", post.id);
  if (media.tiktok?.mode !== "direct" || !t?.secret_enc) return "processing";
  const r = await tiktokPostStatus(decrypt(t.secret_enc), t.external_id);
  if (r.state === "processing") return r.state;
  media.tiktok.result = r.state;
  const stmts: Stmt[] = [["UPDATE posts SET media=?, updated_at=? WHERE id=?", JSON.stringify(media), now(), post.id]];
  if (r.state === "failed") {
    const others = await get("SELECT 1 FROM post_targets WHERE post_id=? AND platform!='tt' AND status='published'", post.id);
    stmts.push(["UPDATE post_targets SET status='failed', error=? WHERE id=?", r.error ?? "TikTok couldn't post this video.", t.id], ["UPDATE posts SET status=? WHERE id=?", others ? "partial" : "failed", post.id]);
  }
  await tx(stmts);
  if (r.state === "failed") await logActivity(post.workspace_id, `TikTok couldn't post "${short(post.text)}". Open it in the calendar to see why.`);
  return r.state;
}
/** Direct Posts from the last hour that TikTok hadn't finished with, a couple per run. */
async function checkTiktokPosts(limit = 2) {
  const rows = await all<PostRow>(`SELECT * FROM posts WHERE status IN ('published','partial') AND source IS NULL AND demo=0 AND published_at > ? AND media LIKE '%"mode":"direct"%' AND media NOT LIKE '%"result":%' AND platforms LIKE '%"tt"%' ORDER BY updated_at LIMIT ?`, new Date(Date.now() - 36e5).toISOString(), limit);
  for (const p of rows) {
    try { if (await checkTiktokPost(p) === "processing") await run("UPDATE posts SET updated_at=? WHERE id=?", now(), p.id); } // to the back of the line
    catch (e) { console.error("tiktok status", e); }
  }
}

/** Publishes what's due, oldest first, at most `limit` posts per run. */
export async function publishDue(limit = 20) {
  // A post left half-way (the run was stopped while publishing) is marked failed after 15 minutes, so it
  // shows in the calendar with Retry; a retry keeps the networks it already reached, so nothing goes out twice.
  const stuck = await all<PostRow>("SELECT * FROM posts WHERE status='publishing' AND updated_at < ?", new Date(Date.now() - 15 * 60_000).toISOString());
  for (const p of stuck) {
    // The run may have reached every network before it stopped; then the post did go out.
    const reached = new Set((await all<TargetRow>("SELECT * FROM post_targets WHERE post_id=? AND status='published'", p.id)).map((t) => t.platform));
    const wanted: string[] = JSON.parse(p.platforms);
    const final = wanted.every((w) => reached.has(w)) ? "published" : reached.size ? "partial" : "failed";
    await run("UPDATE posts SET status=?, published_at=CASE WHEN ?='failed' THEN published_at ELSE COALESCE(published_at, ?) END, updated_at=? WHERE id=? AND status='publishing'", final, final, p.updated_at, now(), p.id);
    if (final !== "published") await logActivity(p.workspace_id, `Publishing "${short(p.text)}" stopped half-way. Open it in the calendar to try again.`);
  }
  const due = await all<PostRow>("SELECT * FROM posts WHERE status='scheduled' AND demo=0 AND source IS NULL AND scheduled_at <= ? ORDER BY scheduled_at LIMIT ?", now(), limit);
  for (const p of due) await publishPost(p);
  await checkTiktokPosts();
}

/**
 * Brings a connected account's own recent and scheduled posts (e.g. videos scheduled in YouTube Studio)
 * into the calendar, read-only. Posts LiveHQ itself made are skipped so nothing shows twice.
 */
export async function importFromNetwork(a: AccountRow): Promise<{ total: number; scheduled: number; published: number }> {
  const adapter = platform(a.platform)?.adapter;
  if (!adapter?.importPosts || !a.secret_enc || a.demo) return { total: 0, scheduled: 0, published: 0 };
  const items = await adapter.importPosts(a.handle, decrypt(a.secret_enc));
  const ours = new Set<string>();
  for (const r of await all<{ media: string }>("SELECT media FROM posts WHERE workspace_id=? AND source IS NULL AND media IS NOT NULL", a.workspace_id)) {
    try { const m = JSON.parse(r.media); if (m?.youtube?.videoId) ours.add(m.youtube.videoId); } catch { /* ignore */ }
  }
  for (const r of await all<{ external_id: string }>("SELECT t.external_id FROM post_targets t JOIN posts p ON p.id=t.post_id WHERE p.workspace_id=? AND p.source IS NULL AND t.platform=? AND t.external_id IS NOT NULL", a.workspace_id, a.platform)) ours.add(r.external_id);
  const existing = new Map((await all<{ id: string; external_id: string }>(
    "SELECT id, external_id FROM posts WHERE workspace_id=? AND source=?", a.workspace_id, a.platform)).map((r) => [r.external_id, r.id]));
  const t = now(), stmts: Stmt[] = [];
  for (const v of items) {
    if (ours.has(v.externalId)) continue;
    const text = (v.title + (v.description ? "\n\n" + v.description : "")).slice(0, 63206);
    const media = JSON.stringify(a.platform === "yt"
      ? { youtube: { videoId: v.externalId, title: v.title, thumbnail: v.thumbnail } }
      : { remote: { id: v.externalId, title: v.title, thumbnail: v.thumbnail, url: v.url } });
    const pub = v.state === "published";
    let id = existing.get(v.externalId);
    if (id) {
      stmts.push(["UPDATE posts SET brand_id=?, text=?, platforms=?, scheduled_at=?, status=?, published_at=?, media=?, updated_at=? WHERE id=?",
        a.brand_id, text, JSON.stringify([a.platform]), v.at, v.state, pub ? v.at : null, media, t, id]);
      stmts.push(["DELETE FROM post_targets WHERE post_id=?", id]);
    } else {
      id = newId("po");
      stmts.push(["INSERT INTO posts (id, workspace_id, brand_id, text, platforms, scheduled_at, status, published_at, media, source, external_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
        id, a.workspace_id, a.brand_id, text, JSON.stringify([a.platform]), v.at, v.state, pub ? v.at : null, media, a.platform, v.externalId, t, t]);
    }
    if (pub) stmts.push(["INSERT INTO post_targets (id, post_id, platform, account_id, status, external_id, url, likes, reposts, replies, quotes, metrics_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
      newId("tg"), id, a.platform, a.id, "published", v.externalId, v.url, v.metrics.likes, v.metrics.reposts, v.metrics.replies, v.metrics.quotes, t]);
  }
  await tx(stmts);
  const scheduled = items.filter((v) => v.state === "scheduled").length;
  return { total: items.length, scheduled, published: items.length - scheduled };
}

/** Pull likes, reposts and replies for posts published in the last 30 days, and a daily follower count. */
export async function refreshMetrics(only?: AccountRow[]) {
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const accounts = only ?? await all<AccountRow>("SELECT * FROM accounts WHERE status='ok' AND demo=0 AND secret_enc IS NOT NULL");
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
        const stmts: Stmt[] = [];
        for (const t of targets) {
          const v = m.get(t.external_id!);
          if (v) stmts.push(["UPDATE post_targets SET likes=?, reposts=?, replies=?, quotes=?, metrics_at=? WHERE id=?", v.likes, v.reposts, v.replies, v.quotes, now(), t.id]);
        }
        if (stmts.length) await tx(stmts); // one trip to the database, not one per post
      }
    } catch (e) {
      await run("UPDATE accounts SET last_error=? WHERE id=?", e instanceof Error ? e.message : String(e), a.id);
    }
  }
}

/** Saves the account's latest comments. The first time, nothing counts as new. */
export async function refreshComments(a: AccountRow) {
  const adapter = platform(a.platform)?.adapter;
  if (!adapter?.comments || !a.secret_enc || a.demo) return;
  const list = await adapter.comments(a.handle, decrypt(a.secret_enc));
  await run("UPDATE accounts SET comments=?, comments_seen_at=COALESCE(comments_seen_at, ?) WHERE id=?", JSON.stringify(list), now(), a.id);
}

/** Every 5 minutes: bring in new and changed videos and the latest comments for each channel. */
export async function refreshChannels(only?: AccountRow[]) {
  const accounts = only ?? await all<AccountRow>("SELECT * FROM accounts WHERE status='ok' AND demo=0 AND secret_enc IS NOT NULL");
  for (const a of accounts) {
    const adapter = platform(a.platform)?.adapter;
    if (!adapter || !a.secret_enc) continue;
    // Videos and comments are separate, so a comments problem never stops videos from syncing.
    const errors: string[] = [];
    try { if (adapter.importPosts) await importFromNetwork(a); } catch (e) { errors.push(e instanceof Error ? e.message : String(e)); }
    try { await refreshComments(a); } catch (e) { errors.push(e instanceof Error ? e.message : String(e)); }
    await run("UPDATE accounts SET last_error=? WHERE id=?", errors.length ? errors.join(" ") : null, a.id);
  }
}

let busy = false;
/** One scheduler pass: publish everything that's due. Safe to call often; overlapping calls are skipped. */
export async function tick(limit = 20) {
  if (busy) return;
  busy = true;
  try { await publishDue(limit); } catch (e) { console.error("publish tick failed", e); } finally { busy = false; }
}

let started = false;
export function startScheduler() {
  if (started) return;
  started = true;
  setInterval(tick, 30_000).unref();
  setInterval(() => refreshMetrics().catch((e) => console.error("metrics refresh failed", e)), 15 * 60_000).unref();
  setTimeout(tick, 2_000).unref();
  setTimeout(() => refreshMetrics().catch(() => {}), 10_000).unref();
  setInterval(() => refreshChannels().catch((e) => console.error("channel refresh failed", e)), 5 * 60_000).unref();
  setTimeout(() => refreshChannels().catch(() => {}), 20_000).unref();
}
