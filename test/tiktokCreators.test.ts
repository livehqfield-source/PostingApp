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

test("invite links start a 7-day pass on first click, and LIVE stats show on the Creators page", async () => {
  const owner = client(), guest = client();
  await owner("POST", "/api/auth/signup", { name: "Owner", email: "owner@example.com", password: "correct horse" });
  const made = await owner("POST", "/api/tiktok/invites", { label: "Lerato" });
  assert.equal(made.status, 200);
  const code = made.json.code;
  let list = await owner("GET", "/api/tiktok/creators");
  assert.equal(list.json.invites.find((i: any) => i.code === code).opened_at, null);

  assert.equal((await guest("POST", "/api/tiktok/invite/open", { code: "deadbeef" })).status, 404);
  const first = await guest("POST", "/api/tiktok/invite/open", { code });
  assert.equal(first.status, 200);
  const days = (Date.parse(first.json.expires) - Date.parse(first.json.opened)) / 864e5;
  assert.ok(Math.abs(days - 7) < 0.01);
  const again = await guest("POST", "/api/tiktok/invite/open", { code });
  assert.equal(again.json.expires, first.json.expires, "a second click doesn't restart the clock");

  const t = await guest("POST", "/api/tiktok/trial", { username: "@Lerato.Live", name: "Lerato", email: "l@example.com", invite: code });
  assert.equal(t.status, 200);
  assert.equal(t.json.expires, first.json.expires);
  assert.equal((await guest("POST", "/api/tiktok/trial", { username: "someoneelse", name: "X", email: "x@example.com", invite: code })).status, 409);

  // heartbeats: unknown usernames are ignored, known ones make a LIVE row
  assert.equal((await guest("POST", "/api/tiktok/beat", { user: "nobody", game: "goal-rush", sid: "abcdefgh1234" })).status, 404);
  assert.equal((await guest("POST", "/api/tiktok/beat", { user: "lerato.live", game: "goal-rush", sid: "abcdefgh1234", viewers: 40, likes: 900, gifts: 3, diamonds: 150 })).status, 200);

  list = await owner("GET", "/api/tiktok/creators");
  const inv = list.json.invites.find((i: any) => i.code === code);
  assert.equal(inv.username, "lerato.live");
  assert.equal(inv.clicks, 2);
  assert.equal(list.json.streamers[0].plan, "invite");
  assert.equal((await guest("GET", "/api/tiktok/creators")).status, 401);

  const ext = await owner("POST", "/api/tiktok/streamers/lerato.live/extend", { days: 30 });
  assert.ok(Date.parse(ext.json.expires) > Date.parse(first.json.expires) + 29 * 864e5);

  // A one-game invite: the pass only unlocks that game
  const z = await owner("POST", "/api/tiktok/invites", { label: "Zola", game: "zombie-party" });
  const opened = await guest("POST", "/api/tiktok/invite/open", { code: z.json.code });
  assert.equal(opened.json.game, "zombie-party");
  const zt = await guest("POST", "/api/tiktok/trial", { username: "zola", name: "Zola", email: "z@example.com", invite: z.json.code });
  assert.deepEqual(zt.json.games, ["zombie-party"]);
  assert.equal((await guest("GET", "/api/tiktok/token?user=zola&game=snow-day")).status, 403);
  assert.notEqual((await guest("GET", "/api/tiktok/token?user=zola&game=zombie-party")).status, 403);

  // Feedback: only from known creators, and it shows on the Creators page
  assert.equal((await guest("POST", "/api/tiktok/feedback", { username: "stranger", rating: 5 })).status, 404);
  assert.equal((await guest("POST", "/api/tiktok/feedback", { username: "zola", game: "zombie-party", rating: 4, liked: "names on zombies", improve: "more bosses", would_pay: "Yes" })).status, 200);
  list = await owner("GET", "/api/tiktok/creators");
  assert.equal(list.json.feedback[0].improve, "more bosses");

  // A shared link: one code for a group, each creator gets their own 7 days from signing up, capped at max_uses
  const g = await owner("POST", "/api/tiktok/invites", { label: "Zombie group", game: "zombie-party", max_uses: 2 });
  const go = await guest("POST", "/api/tiktok/invite/open", { code: g.json.code });
  assert.equal(go.json.shared, true);
  assert.equal(go.json.full, false);
  const a1 = await guest("POST", "/api/tiktok/trial", { username: "amy", name: "Amy", email: "a@example.com", invite: g.json.code });
  const a2 = await guest("POST", "/api/tiktok/trial", { username: "bo", name: "Bo", email: "b@example.com", invite: g.json.code });
  assert.deepEqual(a1.json.games, ["zombie-party"]);
  assert.ok(Math.abs((Date.parse(a2.json.expires) - Date.now()) / 864e5 - 7) < 0.01);
  assert.equal((await guest("POST", "/api/tiktok/trial", { username: "cy", name: "Cy", email: "c@example.com", invite: g.json.code })).status, 409);
  const again2 = await guest("POST", "/api/tiktok/trial", { username: "amy", name: "Amy", email: "a@example.com", invite: g.json.code });
  assert.equal(again2.json.expires, a1.json.expires, "coming back doesn't restart the clock");
  assert.equal((await guest("POST", "/api/tiktok/invite/open", { code: g.json.code })).json.full, true);
  assert.equal((await guest("GET", "/api/tiktok/token?user=amy&game=goal-rush")).status, 403);
  list = await owner("GET", "/api/tiktok/creators");
  assert.equal(list.json.streamers.filter((x: any) => x.invite === g.json.code).length, 2);
});
