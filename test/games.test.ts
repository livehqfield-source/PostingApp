import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_PATH = ":memory:";
process.env.LIVEHQ_NO_LISTEN = "1";
delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;
const { parseGameUrl, helperUrls, buildPromptOf } = await import("../src/games.ts");
const { app } = await import("../src/server.ts");

test("parseGameUrl accepts game links", () => {
  assert.equal(parseGameUrl("https://store.steampowered.com/app/1145360/Hades/"), "https://store.steampowered.com/app/1145360/Hades/");
  assert.equal(parseGameUrl("someone.itch.io/my-game#comments"), "https://someone.itch.io/my-game");
  assert.equal(parseGameUrl("https://play.google.com/store/apps/details?id=com.x.game"), "https://play.google.com/store/apps/details?id=com.x.game");
  assert.equal(parseGameUrl("not a link"), null);
  assert.equal(parseGameUrl("javascript:alert(1)"), null);
  assert.equal(parseGameUrl("http://localhost:3000/x"), null);
  assert.equal(parseGameUrl("http://10.0.0.1/x"), null);
});

test("helperUrls adds Steam store data", () => {
  const h = helperUrls("https://store.steampowered.com/app/1145360/Hades/");
  assert.equal(h.length, 3);
  assert.match(h[0], /appdetails\?appids=1145360/);
  assert.deepEqual(helperUrls("https://someone.itch.io/my-game"), []);
});

test("buildPromptOf takes the fenced block under Build Prompt", () => {
  const spec = "# Blob — Game Spec\n\n## 13. Open Questions\nNone.\n\n## 14. Build Prompt\n\n```text\nBuild a platformer.\nGOAL\nJump.\n```\n";
  assert.equal(buildPromptOf(spec), "Build a platformer.\nGOAL\nJump.");
  assert.equal(buildPromptOf("# No prompt here"), "");
});

test("games API needs a login and Claude", async () => {
  const call = async (method: string, path: string, body?: unknown, cookie = "") => {
    const res = await app.fetch(new Request("http://localhost" + path, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) }));
    return { status: res.status, json: await res.json().catch(() => null), cookie: res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ") };
  };
  assert.equal((await call("GET", "/api/games")).status, 401);
  const s = await call("POST", "/api/auth/signup", { name: "Gia", email: "gia@example.com", password: "correct horse" });
  assert.equal(s.status, 200);
  const list = await call("GET", "/api/games", undefined, s.cookie);
  assert.equal(list.status, 200);
  assert.deepEqual(list.json, []);
  const post = await call("POST", "/api/games", { url: "https://someone.itch.io/my-game" }, s.cookie);
  assert.equal(post.status, 400);
  assert.match(post.json.error, /ANTHROPIC_API_KEY|AI features/);
  assert.equal((await call("GET", "/api/games/gm_nope", undefined, s.cookie)).status, 404);
});
