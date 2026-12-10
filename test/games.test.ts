import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_PATH = ":memory:";
process.env.LIVEHQ_NO_LISTEN = "1";
delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;
const { parseGameUrl, helperUrls, buildPromptOf, robloxPromptOf, titleOf } = await import("../src/games.ts");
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
  assert.equal(h.length, 2);
  assert.match(h[0], /appdetails\?appids=1145360/);
  assert.deepEqual(helperUrls("https://someone.itch.io/my-game"), []);
  assert.deepEqual(helperUrls("https://apps.apple.com/us/app/some-game/id1508490923"), ["https://itunes.apple.com/lookup?id=1508490923&country=us"]);
});

test("buildPromptOf takes the fenced block under Build Prompt", () => {
  const spec = "# Blob — Game Spec\n\n## 13. Open Questions\nNone.\n\n## 14. Build Prompt\n\n```text\nBuild a platformer.\nGOAL\nJump.\n```\n";
  assert.equal(buildPromptOf(spec), "Build a platformer.\nGOAL\nJump.");
  assert.equal(buildPromptOf("# No prompt here"), "");
  // The Build Prompt heading must not swallow the Roblox one
  const both = spec + "\n## 14. Roblox Build Prompt\n```text\nBuild it in Roblox.\n```\n";
  assert.equal(buildPromptOf(both), "Build a platformer.\nGOAL\nJump.");
  assert.equal(robloxPromptOf(both, "x"), "Build it in Roblox.");
  assert.match(robloxPromptOf(spec, "Build a platformer."), /Roblox Studio[\s\S]*Build a platformer\.$/);
  assert.equal(robloxPromptOf("# none", ""), "");
});

test("games queue: add a link, Claude claims it and posts the breakdown", async () => {
  const call = async (method: string, path: string, body?: unknown, cookie = "") => {
    const res = await app.fetch(new Request("http://localhost" + path, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) }));
    return { status: res.status, json: await res.json().catch(() => null), cookie: res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ") };
  };
  assert.equal((await call("GET", "/api/games")).status, 401);
  const s = await call("POST", "/api/auth/signup", { name: "Gia", email: "gia@example.com", password: "correct horse" });
  assert.equal(s.status, 200);
  const k = s.cookie;
  assert.equal((await call("POST", "/api/games", { url: "not a link" }, k)).status, 400);
  const add = await call("POST", "/api/games", { url: "https://apps.apple.com/us/app/some-game/id1508490923", note: "how it makes money" }, k);
  assert.equal(add.status, 200);
  assert.equal(add.json.status, "queued");
  const q = await call("GET", "/api/games/queue", undefined, k);
  assert.equal(q.json.length, 1);
  assert.equal(q.json[0].note, "how it makes money");
  assert.equal(q.json[0].helperLinks.length, 1);
  assert.match((await call("GET", "/api/games/guide", undefined, k)).json.guide, /Build Prompt/);
  const id = q.json[0].id;
  assert.equal((await call("POST", `/api/games/${id}/claim`, {}, k)).status, 200);
  assert.equal((await call("POST", `/api/games/${id}/claim`, {}, k)).status, 409); // only once
  assert.equal((await call("GET", "/api/games/queue", undefined, k)).json.length, 0);
  const report = "# Jail Boss — Game Breakdown\n> Run a jail.\n\n## 1. Genre\nIdle tycoon. " + "Details. ".repeat(40) + "\n\n## 13. Build Prompt\n```text\nBuild an original idle tycoon.\n```\n";
  assert.equal((await call("POST", `/api/games/${id}/result`, { report }, k)).status, 200);
  const g = await call("GET", `/api/games/${id}`, undefined, k);
  assert.equal(g.json.status, "done");
  assert.equal(g.json.title, "Jail Boss");
  assert.equal(g.json.prompt, "Build an original idle tycoon.");
  assert.match(g.json.roblox, /Roblox Studio/);
  const add2 = await call("POST", "/api/games", { url: "someone.itch.io/x" }, k);
  await call("POST", `/api/games/${add2.json.id}/claim`, {}, k);
  await call("POST", `/api/games/${add2.json.id}/result`, { error: "Couldn't find the game." }, k);
  assert.equal((await call("GET", `/api/games/${add2.json.id}`, undefined, k)).json.status, "failed");
  await call("POST", `/api/games/${add2.json.id}/retry`, {}, k);
  assert.equal((await call("GET", "/api/games/queue", undefined, k)).json.length, 1);
  assert.equal((await call("GET", "/api/games/gm_nope", undefined, k)).status, 404);
});

import { parseRobloxLink, placeFileName, starterPlace } from "../src/games.js";
test("roblox links and starter place", () => {
  assert.deepEqual(parseRobloxLink("https://www.roblox.com/games/920587237/Adopt-Me"), { placeId: "920587237", universeId: "" });
  assert.deepEqual(parseRobloxLink("https://create.roblox.com/dashboard/creations/experiences/383310974/places/920587237/configure"), { placeId: "920587237", universeId: "383310974" });
  assert.deepEqual(parseRobloxLink("https://create.roblox.com/dashboard/creations/experiences/10783784981/overview"), { placeId: "", universeId: "10783784981" });
  assert.deepEqual(parseRobloxLink("920587237"), { placeId: "920587237", universeId: "" });
  assert.equal(parseRobloxLink("https://example.com/x"), null);
  const x = starterPlace("Moonlock <Menagerie>", "build it ]] ]=] ]]> now");
  assert.match(x, /<Item class="ModuleScript"/);
  assert.match(x, /return \[==\[/);
  assert.ok(!x.includes("]]> now"));
  assert.equal(placeFileName("Moonlock: Menagerie!"), "Moonlock-Menagerie.rbxlx");
});
