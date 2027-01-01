import { test } from "node:test";
import assert from "node:assert/strict";
process.env.DATABASE_PATH = ":memory:"; process.env.LIVEHQ_NO_LISTEN = "1"; process.env.ALLOW_SIGNUP = "1"; delete process.env.ANTHROPIC_API_KEY;
const { app } = await import("../src/server.ts");
const { commentHelperRun } = await import("../src/app.ts");
const { runtime } = await import("../src/runtime.ts");
const { run, get } = await import("../src/db.ts");
const { safePost } = await import("../src/team.ts");
const { publishDue } = await import("../src/scheduler.ts");
let asked: string[] = [], answer: (user: string) => string | null = () => null;
runtime.textAi = async (q) => { asked.push(q.system + "\n" + q.user); return answer(q.user); };
function client() {
  let cookie = "";
  return async (method: string, path: string, body?: unknown) => {
    const r = await app.fetch(new Request("http://localhost" + path, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) }));
    for (const c of r.headers.getSetCookie()) if (c.startsWith("lhq=")) cookie = c.split(";")[0];
    return { status: r.status, json: (await r.json().catch(() => null)) as any };
  };
}
const a = client();

test("the content writer only makes drafts, from what it was told about the brand", async () => {
  assert.ok(safePost("3 tips for shiny hair", "") && safePost("Cuts are R150", "Haircut R150"));
  assert.ok(!safePost("Only R99 this week", "Haircut R150") && !safePost("Save 20%", "") && !safePost("Call 082 123 4567", "") && !safePost("See www.x.example", ""));
  await a("POST", "/api/auth/signup", { name: "A", email: "a@example.com", password: "correct horse" });
  const brandId = (await a("POST", "/api/brands", { name: "Glow" })).json.id, ask = (o = {}) => a("POST", "/api/team/content", { brandId, count: 4, platform: "fb", ...o });
  assert.match((await ask()).json.error, /what Glow is about/);
  await a("PUT", "/api/team/notes", { role: "brand", key: brandId, notes: "A hair salon in Hatfield. A haircut is R150." });
  await a("PUT", "/api/team/notes", { role: "content", notes: "Never use emojis" });
  answer = () => JSON.stringify({ posts: ["A fresh haircut for R150. Who's in?", "Haircuts only R99 today, hurry!", "Hi [name], come see us soon.", "Three ways to keep colour bright."] });
  assert.deepEqual((await ask()).json, { written: 2, asked: 4 }, "the made-up price and the placeholder are dropped");
  assert.ok(asked.at(-1)!.includes("Never use emojis") && asked.at(-1)!.includes("Hatfield"));
  const posts = (await a("GET", "/api/posts")).json;
  assert.deepEqual(posts.map((p: any) => p.status), ["draft", "draft"]);
  await run("UPDATE posts SET scheduled_at='2020-01-01T00:00:00Z'"); await publishDue();
  assert.deepEqual((await a("GET", "/api/posts")).json.map((p: any) => p.status), ["draft", "draft"], "drafts never go out, even when their time has passed");
  const t = (await a("GET", "/api/team")).json;
  assert.deepEqual([t.n.drafts, t.drafts.length], [2, 2]);
  await a("DELETE", "/api/posts/" + posts[0].id);
  assert.equal((await a("GET", "/api/team")).json.n.drafts, 1);
});

test("the comment helper suggests replies, leaves the hard ones, and never posts", async () => {
  const me = (await get<{ workspace_id: string }>("SELECT workspace_id FROM users WHERE email='a@example.com'"))!.workspace_id, brand = (await get<{ id: string }>("SELECT id FROM brands WHERE workspace_id=?", me))!.id;
  const c = (id: string, text: string, at: string) => ({ id, author: "Fan", text, at, likes: 0, replies: 0, url: "https://youtu.be/x" });
  await run("INSERT INTO accounts (id, workspace_id, brand_id, platform, handle, secret_enc, comments, created_at) VALUES ('ac1',?,?,'yt','Glow','x',?,'2027-01-01')", me, brand, JSON.stringify([c("c1", "Love this!", "2027-01-01T10:00:00Z"), c("c2", "You ruined my hair, I want my money back", "2027-01-01T11:00:00Z"), c("c3", "How much is colour?", "2027-01-01T12:00:00Z")]));
  answer = (u) => (u.includes("Love this") ? "Thank you so much, that made our day!" : u.includes("ruined") ? "PASS" : "Colour is R650!");
  assert.deepEqual((await a("POST", "/api/team/replies", {})).json, { written: 1, left: 2, more: false }, "the complaint and the made-up price are left");
  const list = (await a("GET", "/api/comments")).json[0].comments;
  assert.equal(list.length, 3, "nothing was answered by itself");
  assert.deepEqual(Object.fromEntries(list.map((x: any) => [x.id, x.suggestion])), { c1: "Thank you so much, that made our day!", c2: "", c3: "" });
  const before = asked.length; await a("POST", "/api/team/replies", {}); assert.equal(asked.length, before, "doesn't write twice");
  await a("POST", "/api/accounts/ac1/comments/c1/done", {});
  assert.deepEqual([(await a("GET", "/api/team")).json.n.comments, (await a("GET", "/api/team")).json.n.replies], [2, 0]);

  // By itself only when switched on, and not when AI is off
  await run("DELETE FROM team_replies"); answer = () => "Thanks for asking!";
  await commentHelperRun(1); assert.equal(asked.length, before, "off until the owner switches it on");
  await a("PUT", "/api/team/notes", { role: "comments_auto", notes: "1" });
  await a("PATCH", "/api/settings", { aiEnabled: false }); await commentHelperRun(1); assert.equal(asked.length, before);
  assert.equal((await a("POST", "/api/team/replies", {})).status, 403);
  await a("PATCH", "/api/settings", { aiEnabled: true }); await commentHelperRun(1); assert.equal(asked.length, before + 1);

  const b = client(); await b("POST", "/api/auth/signup", { name: "B", email: "b@example.com", password: "correct horse" });
  const t = (await b("GET", "/api/team")).json; assert.deepEqual([t.n.drafts, t.n.comments, t.drafts.length], [0, 0, 0], "another workspace sees nothing of it");
  assert.equal((await b("PUT", "/api/team/notes", { role: "brand", key: brand, notes: "x" })).status, 404);
});
