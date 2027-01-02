import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_PATH = ":memory:";
process.env.LIVEHQ_NO_LISTEN = "1";
const { app } = await import("../src/server.ts");
const { run, get } = await import("../src/db.ts");
const { betaCheckins, dueCheckin } = await import("../src/beta.ts");

const call = async (method: string, path: string, body?: unknown, ip = "10.1.0.1", cookie = "") => {
  const res = await app.fetch(new Request("http://localhost" + path, { method, headers: { "content-type": "application/json", "cf-connecting-ip": ip, cookie }, body: body === undefined ? undefined : JSON.stringify(body) }));
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
};
const ago = (days: number) => new Date(Date.now() - days * 864e5).toISOString();

test("beta check-ins fall on separate days", () => {
  assert.equal(dueCheckin(ago(0.5)), undefined);
  assert.equal(dueCheckin(ago(1.2))?.day, 1);
  assert.equal(dueCheckin(ago(4))?.day, 3);
  assert.equal(dueCheckin(ago(9))?.day, 7);
});

test("beta: signup per product, paid products wait for the owner, feedback by code", async () => {
  assert.equal((await call("GET", "/api/beta/spots")).json.betaDay, "2027-01-04");
  assert.equal((await call("POST", "/api/beta/join", { product: "nope", name: "A", contact: "a@example.com" })).status, 400);
  assert.equal((await call("POST", "/api/beta/join", { product: "games", name: "A", contact: "a@example.com" })).status, 400); // needs a TikTok username

  const rz = await call("POST", "/api/beta/join", { product: "ringza", name: "Ayesha Khan", contact: "ayesha@example.com" }, "10.2.0.1");
  assert.equal(rz.json.status, "in"); assert.match(rz.json.code, /^BT-[A-Z0-9]{8}$/);
  const again = await call("POST", "/api/beta/join", { product: "ringza", name: "Ayesha", contact: "AYESHA@example.com" }, "10.2.0.2");
  assert.equal(again.json.code, rz.json.code);
  const gm = await call("POST", "/api/beta/join", { product: "games", name: "Sipho", handle: "@Sipho.Live", contact: "0821234567" }, "10.2.0.3");
  assert.equal(gm.json.status, "pending");
  // No spot limit: the eleventh Ringza tester still gets straight in
  await run("INSERT INTO beta_testers (id, product, name, contact, code, status, created_at) SELECT 'bt_fill' || value, 'ringza', 'F', 'f' || value || '@example.com', 'BT-FILL' || value, 'in', datetime('now') FROM json_each('[1,2,3,4,5,6,7,8,9,10]')");
  assert.equal((await call("POST", "/api/beta/join", { product: "ringza", name: "Late", contact: "late@example.com" }, "10.2.0.4")).json.status, "in");

  // Feedback: day 1 once it's a day old
  await run("UPDATE beta_testers SET created_at=? WHERE code=?", ago(1.5), rz.json.code);
  const fb = await call("GET", "/api/beta/feedback/" + rz.json.code);
  assert.equal(fb.json.due, 1); assert.equal(fb.json.product, "Ringza"); assert.equal(fb.json.name, "Ayesha");
  assert.equal((await call("POST", "/api/beta/feedback/" + rz.json.code, { day: 1, answers: ["", ""] })).status, 400);
  assert.equal((await call("POST", "/api/beta/feedback/" + rz.json.code, { day: 1, answers: ["Booked a test slot", "The menu was hard to find"] })).status, 200);
  assert.deepEqual((await call("GET", "/api/beta/feedback/" + rz.json.code)).json.answered, [1]);
  assert.equal((await call("GET", "/api/beta/feedback/BT-NOPE0000")).status, 404);

  // Check-ins: a tester whose day 1 fell due shows for WhatsApp (no email sender), once
  await run("INSERT INTO beta_testers (id, product, name, contact, code, status, created_at) VALUES ('bt_x','slotza','Lee','0831112222','BT-LEE00001','in',?)", ago(1.1));
  await betaCheckins(null, "https://x.test");
  await betaCheckins(null, "https://x.test");
  assert.equal((await get<{ n: number }>("SELECT COUNT(*) AS n FROM beta_checkins WHERE tester_id='bt_x' AND day=1 AND channel='whatsapp'"))!.n, 1);

  // Owner: list, let the games tester in (30 days on their username), take them back out
  const su = await app.fetch(new Request("http://localhost/api/auth/signup", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "10.9.0.1" }, body: JSON.stringify({ name: "Owner", email: "owner@example.com", password: "correct horse battery" }) }));
  const cookie = su.headers.get("set-cookie")!.split(";")[0];
  const list = await call("GET", "/api/beta-testers", undefined, "10.9.0.1", cookie);
  assert.equal(list.json.checkins.length, 1); assert.equal(list.json.feedback.length, 1);
  const sipho = list.json.testers.find((t: any) => t.product === "games");
  assert.equal((await call("GET", "/api/beta-testers")).status, 401);
  const ok = await call("POST", `/api/beta-testers/${sipho.id}/accept`, {}, "10.9.0.1", cookie);
  assert.match(ok.json.grant, /^@sipho\.live until /);
  const s = await get<{ plan: string; expires_at: string }>("SELECT plan, expires_at FROM tiktok_streamers WHERE username='sipho.live'");
  assert.equal(s!.plan, "beta"); assert.ok(s!.expires_at > ago(-29));
  await call("POST", `/api/beta-testers/${sipho.id}/revoke`, {}, "10.9.0.1", cookie);
  assert.ok((await get<{ expires_at: string }>("SELECT expires_at FROM tiktok_streamers WHERE username='sipho.live'"))!.expires_at <= new Date().toISOString());
});

test("beta pages: an email opens access straight away; games and overlays switch on, and stop when the week ends", async () => {
  const realNow = Date.now;
  Date.now = () => Date.parse("2027-01-05T10:00:00Z"); // during the beta week
  try {
    assert.equal((await call("POST", "/api/beta/access", { product: "ringza", email: "not-an-email" }, "10.6.0.1")).status, 400);
    const rz = await call("POST", "/api/beta/access", { product: "ringza", email: "Naledi@Example.com" }, "10.6.0.1");
    assert.equal(rz.status, 200); assert.equal(rz.json.status, "in"); assert.equal(rz.json.app, "/apps/ringza/"); assert.match(rz.json.code, /^BT-/);
    const again = await call("POST", "/api/beta/access", { product: "ringza", email: "naledi@example.com" }, "10.6.0.1");
    assert.equal(again.json.code, rz.json.code); assert.equal(again.json.again, true);
    assert.equal((await call("GET", "/api/beta/access/" + rz.json.code)).json.product, "ringza");
    assert.equal((await call("GET", "/api/beta/access/BT-NOPE0000")).status, 404);

    // Overlays: an all-themes key at once
    const ov = await call("POST", "/api/beta/access", { product: "overlays", email: "thabo@example.com" }, "10.6.0.2");
    assert.match(ov.json.grant, /^HQ-/);
    const key = await get<{ theme: string; revoked: number }>("SELECT theme, revoked FROM overlay_keys WHERE code=?", ov.json.grant);
    assert.equal(key!.theme, "*"); assert.equal(key!.revoked, 0);

    // Games: in straight away, then the TikTok username switches the games on until the week ends
    const gm = await call("POST", "/api/beta/access", { product: "games", email: "lerato@example.com" }, "10.6.0.3");
    assert.equal(gm.json.needsTikTok, true);
    assert.equal((await call("POST", `/api/beta/access/${gm.json.code}/tiktok`, { handle: "not a name!" }, "10.6.0.3")).status, 400);
    const on = await call("POST", `/api/beta/access/${gm.json.code}/tiktok`, { handle: "@Lerato.Live" }, "10.6.0.3");
    assert.equal(on.json.needsTikTok, false);
    const s = await get<{ plan: string; expires_at: string }>("SELECT plan, expires_at FROM tiktok_streamers WHERE username='lerato.live'");
    assert.equal(s!.plan, "beta"); assert.equal(s!.expires_at, "2027-01-10T22:00:00.000Z");
    assert.equal((await call("POST", `/api/beta/access/${gm.json.code}/tiktok`, { handle: "other" }, "10.6.0.3")).status, 409);

    // Multi-chat: a tester code from its own programme
    const mc = await call("POST", "/api/beta/access", { product: "multichat", email: "zee@example.com" }, "10.6.0.4");
    assert.match(mc.json.code, /^MC-/); assert.equal(mc.json.app, "/plugins/multichat/");
    assert.equal((await call("GET", "/api/multichat/check?code=" + mc.json.code)).status, 200);
    assert.equal((await call("GET", "/api/beta/feedback/" + mc.json.code)).status, 200);

    // After the week: no new sign-ups, and the beta overlay keys stop working
    Date.now = () => Date.parse("2027-01-11T08:00:00Z");
    assert.equal((await call("POST", "/api/beta/access", { product: "slotza", email: "late@example.com" }, "10.6.0.5")).status, 403);
    const { betaExpire } = await import("../src/beta.ts");
    await betaExpire();
    assert.equal((await get<{ revoked: number }>("SELECT revoked FROM overlay_keys WHERE code=?", ov.json.grant))!.revoked, 1);
  } finally { Date.now = realNow; }
});

test("beta pages: the launch-news tick box is saved with its wording, and the owner can download every email as CSV", async () => {
  const realNow = Date.now;
  Date.now = () => Date.parse("2027-01-05T10:00:00Z");
  try {
    await call("POST", "/api/beta/access", { product: "slotza", email: "yes@example.com", news: true }, "10.7.0.1");
    await call("POST", "/api/beta/access", { product: "slotza", email: "no@example.com" }, "10.7.0.1");
    // A later sign-up without the tick doesn't undo a yes
    await call("POST", "/api/beta/access", { product: "slotza", email: "YES@example.com", news: false }, "10.7.0.1");
    const yes = await get<{ agreed: number; wording: string }>("SELECT agreed, wording FROM beta_consent WHERE contact='yes@example.com' AND product='slotza'");
    assert.equal(yes!.agreed, 1); assert.match(yes!.wording, /^Email me when Slotza launches/);
    assert.equal((await get<{ agreed: number }>("SELECT agreed FROM beta_consent WHERE contact='no@example.com'"))!.agreed, 0);
    await call("POST", "/api/multichat/beta", { name: "Kay", platforms: ["Kick"], contact: "kay@example.com", news: true }, "10.7.0.2");
    assert.match((await get<{ wording: string }>("SELECT wording FROM beta_consent WHERE contact='kay@example.com' AND product='multichat'"))!.wording, /^Tell me when Multi-chat launches/);
  } finally { Date.now = realNow; }

  assert.equal((await call("GET", "/api/beta-testers/export.csv")).status, 401); // owner only
  const li = await app.fetch(new Request("http://localhost/api/auth/login", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "10.9.0.2" }, body: JSON.stringify({ email: "owner@example.com", password: "correct horse battery" }) }));
  const cookie = li.headers.get("set-cookie")!.split(";")[0];
  const res = await app.fetch(new Request("http://localhost/api/beta-testers/export.csv", { headers: { cookie, "cf-connecting-ip": "10.9.0.2" } }));
  assert.equal(res.status, 200); assert.match(res.headers.get("content-type")!, /text\/csv/);
  const csv = await res.text();
  assert.match(csv, /Email or contact,Product,Name,Agreed to launch news/);
  assert.match(csv, /yes@example\.com,Slotza,yes,yes,/);
  assert.match(csv, /no@example\.com,Slotza,no,no,/);
  assert.match(csv, /kay@example\.com,Multi-chat,Kay,yes,/);
});

test("beta: testers go to the owner's Google Sheet (Apps Script), only when something changed", async () => {
  const { betaSheetSync } = await import("../src/beta.ts");
  const li = await app.fetch(new Request("http://localhost/api/auth/login", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "10.9.0.3" }, body: JSON.stringify({ email: "owner@example.com", password: "correct horse battery" }) }));
  const cookie = li.headers.get("set-cookie")!.split(";")[0];
  const owner = async (method: string, path: string, body?: unknown) => { const r = await app.fetch(new Request("http://localhost/api/beta-testers" + path, { method, headers: { "content-type": "application/json", cookie, "cf-connecting-ip": "10.9.0.3" }, body: body === undefined ? undefined : JSON.stringify(body) })); return { status: r.status, json: await r.json() as any }; };

  assert.equal((await betaSheetSync()).ok, false); // nothing connected yet
  const { sheet } = (await owner("GET", "")).json;
  assert.match(sheet.token, /^[A-Za-z0-9]{20,}$/); assert.equal(sheet.url, "");
  assert.equal((await owner("POST", "/sheet", { url: "https://evil.example.com/exec" })).status, 400);

  const URL = "https://script.google.com/macros/s/AKfycbTESTtestTESTtest12345/exec";
  const realFetch = globalThis.fetch; const sent: any[] = []; let secret = sheet.token;
  globalThis.fetch = (async (u: string | URL | Request, i?: RequestInit) => {
    if (String(u) !== URL) return realFetch(u as any, i);
    const body = JSON.parse(String(i?.body)); sent.push(body);
    return new Response(body.token === secret ? "ok" : "no");
  }) as typeof fetch;
  try {
    const saved = await owner("POST", "/sheet", { url: URL });
    assert.equal(saved.json.ok, true);
    assert.deepEqual(sent[0].rows[0], ["Email or contact", "Product", "Name", "Agreed to launch news", "Agreed at", "Status", "Signed up"]);
    assert.ok(sent[0].rows.some((r: string[]) => r[0] === "yes@example.com" && r[3] === "yes"));
    assert.equal((await betaSheetSync()).skipped, true); assert.equal(sent.length, 1); // nothing new: not sent again
    await run("INSERT INTO beta_testers (id, product, name, contact, code, status, created_at) VALUES ('bt_sheet','stockly','=HYPERLINK(1)','new@example.com','BT-SHEET01','in',?)", new Date().toISOString());
    assert.equal((await betaSheetSync()).ok, true); assert.equal(sent.length, 2);
    assert.ok(sent[1].rows.some((r: string[]) => r[2] === "'=HYPERLINK(1)")); // formulas stay text
    secret = "changed";
    const bad = await owner("POST", "/sheet/sync");
    assert.equal(bad.json.ok, false); assert.match(bad.json.error, /different secret/);
    assert.equal((await owner("GET", "")).json.sheet.last.ok, false);
  } finally { globalThis.fetch = realFetch; }
});

test("beta pages: the logged-in owner goes straight through, with no email and no tester row", async () => {
  const li = await app.fetch(new Request("http://localhost/api/auth/login", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "10.9.0.4" }, body: JSON.stringify({ email: "owner@example.com", password: "correct horse battery" }) }));
  const cookie = li.headers.get("set-cookie")!.split(";")[0];
  const req = async (path: string, c?: string, body?: unknown) => { const r = await app.fetch(new Request("http://localhost/api/beta-testers" + path, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(c ? { cookie: c } : {}), "cf-connecting-ip": "10.9.0.4" }, body: body ? JSON.stringify(body) : undefined })); return { status: r.status, json: await r.json() as any }; };
  assert.equal((await req("/preview/ringza")).status, 401); // a visitor still needs an email
  const before = (await req("", cookie)).json.testers.length;
  const r = await req("/preview/ringza", cookie);
  assert.equal(r.status, 200); assert.equal(r.json.owner, true); assert.equal(r.json.app, "/apps/ringza/");
  const o1 = (await req("/preview/overlays", cookie)).json, o2 = (await req("/preview/overlays", cookie)).json;
  assert.match(o1.grant, /^HQ-/); assert.equal(o1.grant, o2.grant); // one lasting key
  const mc = (await req("/preview/multichat", cookie)).json;
  const chk = await app.fetch(new Request("http://localhost/api/multichat/check?code=" + mc.code, { headers: { "cf-connecting-ip": "10.9.0.4" } }));
  assert.equal(chk.status, 200); // the owner's Multi-chat code works
  assert.equal((await req("/preview/games", cookie)).json.needsTikTok, true);
  const g = await req("/preview/games/tiktok", cookie, { handle: "@hq.owner" });
  assert.equal(g.status, 200); assert.match(g.json.grant, /^@hq\.owner until/);
  assert.equal((await req("/preview/games", cookie)).json.needsTikTok, false);
  assert.equal((await req("", cookie)).json.testers.length, before); // not on the tester list
  assert.equal((await req("/preview/nope", cookie)).status, 404);
});
