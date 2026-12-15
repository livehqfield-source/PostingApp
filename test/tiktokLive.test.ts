import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_PATH = ":memory:";
process.env.LIVEHQ_NO_LISTEN = "1";
process.env.ALLOW_SIGNUP = "1";
const { app } = await import("../src/server.ts");
const { cleanTikTokUser, tokenAllowed } = await import("../src/tiktokLive.ts");

function client() {
  let cookie = "";
  return async (method: string, path: string, body?: unknown) => {
    const res = await app.fetch(new Request("http://localhost" + path, {
      method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body),
    }));
    for (const set of res.headers.getSetCookie()) { const [kv] = set.split(";"), name = kv.split("=")[0]; cookie = [...cookie.split("; ").filter((c) => c && !c.startsWith(name + "=")), kv].join("; "); }
    const text = await res.text();
    let json: any = null; try { json = JSON.parse(text); } catch { /* html */ }
    return { status: res.status, json };
  };
}

// Euler Stream's API, faked: records what HQ sends
const calls: { url: string; init?: RequestInit }[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.startsWith("https://api.eulerstream.com/")) return realFetch(input, init);
  calls.push({ url, init });
  const key = new Headers(init?.headers).get("x-api-key");
  if (key !== "good-key") return Response.json({ code: 401, message: "The provided API Key is invalid." }, { status: 401 });
  if (url.endsWith("/accounts/me")) return Response.json({ code: 200, account: { id: 4242, name: "hq" } });
  if (url.endsWith("/accounts/4242/jwt/create")) return Response.json({ code: 200, token: "jwt-for-test" });
  return Response.json({ code: 404 }, { status: 404 });
}) as typeof fetch;

test("TikTok usernames are cleaned", () => {
  assert.equal(cleanTikTokUser("@TheSportsGame"), "thesportsgame");
  assert.equal(cleanTikTokUser("https://www.tiktok.com/@the.sports_game/live"), "the.sports_game");
  assert.equal(cleanTikTokUser("no spaces please"), null);
  assert.equal(cleanTikTokUser(""), null);
});

test("token requests are limited per username", () => {
  for (let i = 0; i < 3; i++) assert.equal(tokenAllowed("limited", 3), true);
  assert.equal(tokenAllowed("limited", 3), false);
  assert.equal(tokenAllowed("someone_else", 3), true);
});

test("cloud connection: settings, key check and tokens for the saved username only", async () => {
  const a = client(), b = client(), anon = client();
  await a("POST", "/api/auth/signup", { name: "Ana", email: "ana@example.com", password: "correct horse" });
  await b("POST", "/api/auth/signup", { name: "Ben", email: "ben@example.com", password: "correct horse" });

  assert.equal((await anon("GET", "/api/tiktok/settings")).status, 401);
  assert.deepEqual((await a("GET", "/api/tiktok/settings")).json, { username: "", hasKey: false, keyHint: "", updatedAt: null });
  assert.equal((await a("PUT", "/api/tiktok/settings", { username: "not a name!" })).status, 400);
  assert.equal((await a("PUT", "/api/tiktok/settings", { username: "@AnaLive", eulerKey: "bad-key" })).status, 400);

  // username without a key: the token route says so
  assert.equal((await a("PUT", "/api/tiktok/settings", { username: "@AnaLive" })).status, 200);
  assert.equal((await anon("GET", "/api/tiktok/token?user=analive")).status, 409);
  assert.equal((await anon("GET", "/api/tiktok/token?user=nobody")).status, 404);

  const saved = await a("PUT", "/api/tiktok/settings", { username: "analive", eulerKey: "good-key" });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.hasKey, true);
  const st = (await a("GET", "/api/tiktok/settings")).json;
  assert.equal(st.username, "analive");
  assert.equal(st.keyHint, "…-key");
  assert.equal(JSON.stringify(st).includes("good-key"), false);

  // another workspace can't take the same username
  assert.equal((await b("PUT", "/api/tiktok/settings", { username: "analive" })).status, 409);

  // anyone (a LIVE Studio page) gets a token, for that username only, locked to it
  calls.length = 0;
  const tok = await anon("GET", "/api/tiktok/token?user=@AnaLive");
  assert.equal(tok.status, 200);
  assert.equal(tok.json.token, "jwt-for-test");
  const body = JSON.parse(String(calls[0].init?.body));
  assert.deepEqual(body.websockets.config, { allowedCreators: ["analive"], maxWebSockets: 1 });
  assert.equal(body.metadata.version, "v2");

  // saving without a new key keeps the old one
  assert.equal((await a("PUT", "/api/tiktok/settings", { username: "analive" })).json.hasKey, true);
});
