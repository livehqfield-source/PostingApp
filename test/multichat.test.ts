import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_PATH = ":memory:";
process.env.LIVEHQ_NO_LISTEN = "1";
const { app } = await import("../src/server.ts");
const { run } = await import("../src/db.ts");
const { encrypt } = await import("../src/security.ts");

const call = async (method: string, path: string, body?: unknown, ip = "10.1.0.1", cookie = "") => {
  const res = await app.fetch(new Request("http://localhost" + path, { method, headers: { "content-type": "application/json", "x-forwarded-for": ip, "cf-connecting-ip": ip, cookie }, body: body === undefined ? undefined : JSON.stringify(body) }));
  return { status: res.status, json: (await res.json().catch(() => null)) as any, cookie: res.headers.get("set-cookie")?.split(";")[0] ?? "" };
};
const signup = (n: number, extra: Record<string, unknown> = {}) => call("POST", "/api/multichat/beta", { name: "Streamer " + n, handle: "@s" + n, platforms: ["TikTok", "Twitch"], contact: `s${n}@example.com`, note: "Fortnite", ...extra }, "10.2.0." + n);

test("Multi-chat beta: codes for everyone (no spot limit); codes unlock TikTok", async () => {
  assert.deepEqual((await call("GET", "/api/multichat/beta")).json, { betaDay: "2027-01-04" });
  assert.equal((await call("POST", "/api/multichat/beta", { name: "X", platforms: [], contact: "x@example.com" }, "10.3.0.1")).status, 400);
  assert.equal((await call("POST", "/api/multichat/beta", { name: "<b>X</b>", platforms: ["Kick"], contact: "x@example.com" }, "10.3.0.2")).status, 400);
  assert.equal((await call("POST", "/api/multichat/beta", { name: "Bot", platforms: ["Kick"], contact: "bot@example.com", website: "spam" }, "10.3.0.3")).status, 400);

  const codes: string[] = [];
  for (let i = 1; i <= 10; i++) { const r = await signup(i); assert.equal(r.status, 200); assert.equal(r.json.waitlist, false); assert.match(r.json.code, /^MC-[A-Z0-9]{8}$/); codes.push(r.json.code); }
  assert.equal(new Set(codes).size, 10);
  // Signing up again with the same contact gives the same code back, not a second spot
  const again = await call("POST", "/api/multichat/beta", { name: "Streamer 1", platforms: ["TikTok"], contact: "S1@example.com" }, "10.4.0.1");
  assert.equal(again.json.again, true); assert.equal(again.json.code, codes[0]);
  const late = await signup(11);
  assert.equal(late.json.waitlist, false); assert.match(late.json.code, /^MC-/); // the eleventh still gets in

  // The setup's code check
  assert.equal((await call("GET", "/api/multichat/check?code=" + codes[3])).json.name, "Streamer 4");
  assert.equal((await call("GET", "/api/multichat/check?code=MC-NOPE1234")).status, 404);

  // TikTok: with the owner's Euler key saved, a tester code gets a token request; no code, or a bad one, doesn't
  await run("INSERT INTO tiktok_live (workspace_id, username, euler_key_enc, euler_account, updated_at) VALUES ('ws_owner','ownername',?,1,?)", encrypt("euler-test-key"), new Date().toISOString());
  const realFetch = globalThis.fetch; let asked = "";
  globalThis.fetch = (async (u: string | URL | Request, i?: RequestInit) => { const url = String(u instanceof Request ? u.url : u); if (url.includes("eulerstream")) { asked = String(i?.body ?? ""); return new Response(JSON.stringify({ token: "jwt-123" }), { headers: { "content-type": "application/json" } }); } return realFetch(u as any, i); }) as typeof fetch;
  try {
    assert.equal((await call("GET", "/api/tiktok/token?user=somestreamer&game=multichat")).status, 404);
    assert.equal((await call("GET", "/api/tiktok/token?user=somestreamer&game=multichat&code=MC-WRONG123")).status, 404);
    const ok = await call("GET", `/api/tiktok/token?user=somestreamer&game=multichat&code=${codes[0]}`);
    assert.equal(ok.status, 200); assert.equal(ok.json.token, "jwt-123");
    assert.match(asked, /somestreamer/); // the token only works for that tester's own username
  } finally { globalThis.fetch = realFetch; }
  // The owner's list needs the backend login
  assert.equal((await call("GET", "/api/mc-testers")).status, 401);
});

test("Multi-chat: owner can remove and let in testers", async () => {
  // Someone left on the waiting list from before beta day
  await run("INSERT INTO mc_testers (id, name, contact, code, waitlist, created_at) VALUES ('mct_old','Streamer W','w@example.com',NULL,1,?)", new Date().toISOString());
  const su = await call("POST", "/api/auth/signup", { name: "Owner", email: "owner@example.com", password: "correct horse battery" }, "10.9.0.1");
  assert.equal(su.status, 200);
  const list = await call("GET", "/api/mc-testers", undefined, "10.9.0.1", su.cookie);
  assert.equal(list.status, 200);
  const first = list.json.testers.find((t: any) => t.name === "Streamer 1"), waiting = list.json.testers.find((t: any) => t.waitlist);
  assert.equal((await call("POST", `/api/mc-testers/${first.id}/revoke`, {}, "10.9.0.1", su.cookie)).status, 200);
  assert.equal((await call("GET", "/api/multichat/check?code=" + first.code)).status, 404);
  const inn = await call("POST", `/api/mc-testers/${waiting.id}/accept`, {}, "10.9.0.1", su.cookie);
  assert.match(inn.json.code, /^MC-/);
  assert.equal((await call("GET", "/api/multichat/check?code=" + inn.json.code)).json.name, "Streamer W");
});

test("Multi-chat: show-on-stream relay from the dock to the overlay", async () => {
  const room = "abcdefghij0123456";
  assert.deepEqual((await call("GET", `/api/multichat/pin/${room}`)).json, { id: null });
  assert.equal((await call("POST", `/api/multichat/pin/${room}`, { platform: "kick", name: "Zee", text: "hello stream", color: "#53fc18" })).status, 200);
  const got = (await call("GET", `/api/multichat/pin/${room}`)).json;
  assert.equal(got.name, "Zee"); assert.equal(got.text, "hello stream"); assert.equal(got.platform, "kick"); assert.ok(got.id); assert.ok(got.at);
  await call("POST", `/api/multichat/pin/${room}`, { platform: "twitch", name: "Ann", text: "second", kind: "gift" });
  const two = (await call("GET", `/api/multichat/pin/${room}`)).json;
  assert.equal(two.name, "Ann"); assert.notEqual(two.id, got.id);
  assert.equal((await call("POST", `/api/multichat/pin/BAD`, { platform: "kick", name: "x", text: "y" })).status, 400);
  assert.equal((await call("POST", `/api/multichat/pin/${room}`, { platform: "myspace", name: "x", text: "y" })).status, 400);
});
