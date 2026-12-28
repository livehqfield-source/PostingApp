import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_PATH = ":memory:";
process.env.LIVEHQ_NO_LISTEN = "1";
process.env.ALLOW_SIGNUP = "1";
delete process.env.RESEND_API_KEY;
const { app } = await import("../src/server.ts");

function client() {
  let cookie = "";
  return async (method: string, path: string, body?: unknown) => {
    const res = await app.fetch(new Request("http://localhost" + path, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) }));
    for (const set of res.headers.getSetCookie()) { const [kv] = set.split(";"), name = kv.split("=")[0]; cookie = [...cookie.split("; ").filter((c) => c && !c.startsWith(name + "=")), kv].join("; "); }
    const text = await res.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* */ }
    return { status: res.status, json };
  };
}

// A fake Gumroad: two good keys, one refunded key.
const GOOD = "AAAAAAAA-BBBBBBBB-CCCCCCCC-DDDDDDDD", BUNDLE = "11111111-22222222-33333333-44444444", REFUNDED = "99999999-88888888-77777777-66666666";
const realFetch = globalThis.fetch;
let calls = 0;
globalThis.fetch = (async (url: any, init?: any) => {
  const u = String(url instanceof Request ? url.url : url);
  if (u.startsWith("https://api.eulerstream.com/")) {   // Euler Stream, faked
    if (u.endsWith("/accounts/me")) return Response.json({ code: 200, account: { id: 4242, name: "hq" } });
    if (u.endsWith("/jwt/create")) return Response.json({ code: 200, token: "jwt-for-test" });
    return Response.json({ code: 404 }, { status: 404 });
  }
  if (u !== "https://api.gumroad.com/v2/licenses/verify") return realFetch(url, init);
  calls++;
  const f = new URLSearchParams(init.body), pid = f.get("product_id"), key = f.get("license_key");
  assert.equal(f.get("increment_uses_count"), "false");
  const ok = (pid === "prod-neon" && key === GOOD) || (pid === "prod-all" && key === BUNDLE) || (pid === "prod-neon" && key === REFUNDED);
  return new Response(JSON.stringify(ok ? { success: true, purchase: { email: "buyer@example.com", refunded: key === REFUNDED } } : { success: false }), { status: ok ? 200 : 404 });
}) as typeof fetch;

test("Gumroad license keys unlock Advanced themes, bundles unlock any theme, refunds don't", async () => {
  const owner = client(), viewer = client();
  await owner("POST", "/api/auth/signup", { name: "Owner", email: "owner@example.com", password: "correct horse" });
  assert.equal((await viewer("POST", "/api/overlays/gumroad", { product_id: "prod-neon", theme: "neon" })).status, 401, "linking products needs a login");
  assert.equal((await owner("POST", "/api/overlays/gumroad", { product_id: "prod-x", theme: "nope" })).status, 400);
  assert.equal((await owner("POST", "/api/overlays/gumroad", { product_id: "prod-x", theme: "neon", url: "https://evil.example/x" })).status, 400);
  assert.equal((await owner("POST", "/api/overlays/gumroad", { product_id: "prod-neon", theme: "neon", url: "https://hqlive.gumroad.com/l/neon" })).status, 200);
  assert.equal((await owner("POST", "/api/overlays/gumroad", { product_id: "prod-all", theme: "*" })).status, 200);

  const store = await viewer("GET", "/api/overlays/store");
  assert.deepEqual(store.json.card, { neon: "https://hqlive.gumroad.com/l/neon" });

  const k = (key: string, theme: string) => viewer("GET", `/api/overlays/key?k=${key}&theme=${theme}`);
  let r = await k(GOOD, "neon");
  assert.equal(r.json.ok, true); assert.equal(r.json.theme, "neon");
  const before = calls;
  assert.equal((await k(GOOD, "neon")).json.ok, true);
  assert.equal(calls, before, "a checked key is remembered, not re-checked every load");
  assert.equal((await k(GOOD, "arcade")).json.ok, false, "a Neon key doesn't unlock Arcade");

  r = await k(BUNDLE, "arcade");
  assert.equal(r.json.ok, true); assert.equal(r.json.theme, "arcade");
  assert.equal((await k(BUNDLE, "frontline-mp")).json.ok, true, "the bundle unlocks every theme");

  assert.equal((await k(REFUNDED, "neon")).json.ok, false, "refunded purchases don't unlock");
  assert.equal((await k("12345678-12345678-12345678-12345678", "neon")).json.ok, false);

  // a paid key switches on live events for a username that never signed up
  assert.equal((await owner("PUT", "/api/tiktok/settings", { username: "hqowner", eulerKey: "good-key" })).status, 200);
  assert.equal((await viewer("GET", "/api/tiktok/token?user=newbuyer&game=overlay-scene")).status, 404);
  assert.equal((await viewer("GET", `/api/tiktok/token?user=newbuyer&game=overlay-scene&key=${GOOD}`)).status, 200);
  assert.equal((await viewer("GET", `/api/tiktok/token?user=newbuyer&game=last-stand&key=${GOOD}`)).status, 404, "theme keys don't unlock the games");
  assert.equal((await viewer("GET", `/api/tiktok/token?user=newbuyer&game=overlay-scene&key=${REFUNDED}`)).status, 404);

  // HQ keys made by hand still work
  const made = await owner("POST", "/api/overlays/keys", { theme: "midnight", buyer: "Thabo" });
  assert.equal((await k(made.json.code, "midnight")).json.ok, true);
});
