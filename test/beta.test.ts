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
