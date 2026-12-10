import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_PATH = ":memory:";
process.env.LIVEHQ_NO_LISTEN = "1";
delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;
const { parseRepo, buildPromptOf } = await import("../src/games.ts");
const { app } = await import("../src/server.ts");

test("parseRepo accepts owner/repo and GitHub links", () => {
  assert.deepEqual(parseRepo("me/space-game"), { owner: "me", repo: "space-game" });
  assert.deepEqual(parseRepo("https://github.com/me/space-game.git"), { owner: "me", repo: "space-game" });
  assert.deepEqual(parseRepo("github.com/me/space_game/tree/main/src"), { owner: "me", repo: "space_game" });
  assert.deepEqual(parseRepo(" https://www.github.com/Me/Game?tab=readme "), { owner: "Me", repo: "Game" });
  assert.equal(parseRepo("not a repo"), null);
  assert.equal(parseRepo("https://evil.com/me/game"), null);
  assert.equal(parseRepo("me/.."), null);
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
  const post = await call("POST", "/api/games", { repo: "me/game" }, s.cookie);
  assert.equal(post.status, 400);
  assert.match(post.json.error, /ANTHROPIC_API_KEY|AI features/);
  assert.equal((await call("GET", "/api/games/gm_nope", undefined, s.cookie)).status, 404);
});
