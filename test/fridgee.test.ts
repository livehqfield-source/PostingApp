import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_PATH = ":memory:";
process.env.LIVEHQ_NO_LISTEN = "1";
process.env.ALLOW_SIGNUP = "1";
delete process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_AUTH_TOKEN;
const { app } = await import("../src/server.ts");

function client(ip = "10.0.0.1") {
  let cookie = "";
  return async (method: string, path: string, body?: unknown) => {
    const res = await app.fetch(new Request("http://localhost" + path, { method, headers: { "content-type": "application/json", cookie, "x-forwarded-for": ip }, body: body === undefined ? undefined : JSON.stringify(body) }));
    for (const set of res.headers.getSetCookie()) { const [kv] = set.split(";"), name = kv.split("=")[0]; cookie = [...cookie.split("; ").filter((c) => c && !c.startsWith(name + "=")), kv].join("; "); }
    const text = await res.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* */ }
    return { status: res.status, json };
  };
}

// A fake Claude that answers with fixed JSON, and records what it was sent.
let sent: any = null;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: any, init?: any) => {
  const u = String(url instanceof Request ? url.url : url);
  if (!u.startsWith("https://api.anthropic.com/")) return realFetch(url, init);
  sent = JSON.parse(init.body);
  const isScan = sent.messages[0].content[0]?.type === "image";
  const out = isScan
    ? { items: [{ name: "Milk", qty: "2L", where: "Fridge", keepsDays: 4 }, { name: "Eggs", qty: "6 eggs", where: "Fridge", keepsDays: 21 }] }
    : { meals: [{ title: "Cheese omelette", minutes: 10, uses: ["Eggs", "Cheddar cheese"], missing: [], steps: ["Beat the eggs", "Cook", "Add cheese"] }] };
  return Response.json({ id: "msg_1", type: "message", role: "assistant", model: "x", content: [{ type: "text", text: JSON.stringify(out) }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } });
}) as typeof fetch;

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";

test("Fridgee: photo scan and meal ideas are public, with a daily limit per visitor", async () => {
  const owner = client("10.0.0.1"), visitor = client("10.0.0.2");
  await owner("POST", "/api/auth/signup", { name: "Owner", email: "owner@example.com", password: "correct horse" });
  const noKey = await visitor("POST", "/api/fridgee/scan", { image: PNG });
  assert.equal(noKey.status, 503, "no key yet: a clear message");
  assert.match(noKey.json.error, /isn't switched on yet/);

  process.env.ANTHROPIC_API_KEY = "sk-test";
  assert.equal((await visitor("POST", "/api/fridgee/scan", { image: "data:text/html;base64,PGI+" })).status, 400, "only photos");
  const scan = await visitor("POST", "/api/fridgee/scan", { image: PNG });
  assert.equal(scan.status, 200, "no login needed");
  assert.deepEqual(scan.json.items.map((i: any) => i.name), ["Milk", "Eggs"]);
  assert.equal(sent.messages[0].content[0].source.media_type, "image/png");

  const meals = await visitor("POST", "/api/fridgee/meals", { items: [{ name: "Eggs", days: 3 }, { name: "Cheddar cheese", days: null }] });
  assert.equal(meals.status, 200);
  assert.equal(meals.json.meals[0].title, "Cheese omelette");
  assert.match(sent.messages[0].content, /Eggs \(use within 3 days\)/);
  assert.equal((await visitor("POST", "/api/fridgee/meals", { items: [] })).status, 400);

  // 2 used so far; the visitor gets 10 a day, then a polite no.
  for (let i = 0; i < 8; i++) assert.equal((await visitor("POST", "/api/fridgee/scan", { image: PNG })).status, 200, "use " + (i + 3));
  const over = await visitor("POST", "/api/fridgee/scan", { image: PNG });
  assert.equal(over.status, 429);
  assert.equal((await owner("POST", "/api/fridgee/scan", { image: PNG })).status, 200, "another visitor (here the logged-in owner) isn't affected");
  delete process.env.ANTHROPIC_API_KEY;
});
