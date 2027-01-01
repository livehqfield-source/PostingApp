import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_PATH = ":memory:";
process.env.LIVEHQ_NO_LISTEN = "1";
process.env.ALLOW_SIGNUP = "1";
process.env.PUBLIC_URL = "https://hq.example";
process.env.GMAIL_SCRIPT_URL = "https://script.example/exec";
process.env.GMAIL_SCRIPT_KEY = "k";
const { app } = await import("../src/server.ts");
const { runtime } = await import("../src/runtime.ts");
const { checkProspects, draftEmail } = await import("../src/prospects.ts");

// OpenStreetMap and the Gmail script, faked.
const sent: { to: string; subject: string }[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.includes("overpass")) {
    return Response.json({ elements: [
      { type: "node", id: 1, tags: { shop: "hairdresser", name: "Glow Hair", website: "glowhair.example", "addr:suburb": "Hatfield" } },
      { type: "node", id: 2, tags: { shop: "hairdresser", name: "Chain Cuts", brand: "Chain Cuts", website: "https://chain.example" } },
      { type: "way", id: 3, tags: { shop: "hairdresser", name: "Mia's Salon", email: "mia@gmail.com", phone: "012 345 6789" } },
      { type: "node", id: 4, tags: { shop: "hairdresser", name: "Top Style", website: "https://topstyle.example" } },
      { type: "node", id: 5, tags: { shop: "hairdresser", name: "Quiet Cuts", website: "https://quiet.example" } },
    ] });
  }
  if (url.startsWith("https://script.example")) { const b = JSON.parse(String(init!.body)); sent.push({ to: b.to, subject: b.subject }); return Response.json({ ok: true }); }
  return realFetch(input, init);
}) as typeof fetch;
// The page checker, faked: Glow Hair is weak with an address on its site, Top Style is strong, Quiet Cuts has no address.
runtime.ratePresence = async (i: { website?: string }) => {
  const weak = { overall: 2.1, verdict: "Very weak, almost invisible online", website: { score: 2, url: i.website, checks: [{ label: "Mobile", ok: false, tip: "The site isn't built for phones." }] }, socials: [{ platform: "instagram", label: "Instagram", found: false, score: 1, verified: false, details: [] }] };
  if (i.website?.includes("glowhair")) return { ...weak, emails: ["info@glowhair.example", "owner@gmail.com"] };
  if (i.website?.includes("topstyle")) return { ...weak, overall: 4.5, verdict: "Strong online presence", emails: ["hi@topstyle.example"] };
  return { ...weak, emails: [] };
};

let cookie = "";
const call = async (method: string, path: string, body?: unknown) => {
  const res = await app.fetch(new Request("http://localhost" + path, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) }));
  const c = res.headers.getSetCookie()[0]; if (c) cookie = c.split(";")[0];
  return { status: res.status, json: await res.json().catch(() => null) as any };
};

test("draft: no prices, no calls, monthly posting service, signed HQ Live, a way to say no", () => {
  const d = draftEmail({ name: "Glow Hair", kind: "hair", town: "Pretoria", area: "Hatfield" },
    { overall: 2.1, verdict: "Weak", website: null, socials: [] } as never, "https://hq.example");
  assert.match(d.subject, /Glow Hair/);
  assert.match(d.body, /hair salons in Hatfield, Pretoria/);
  assert.match(d.body, /monthly posting service/);
  assert.match(d.body, /HQ Live\nhttps:\/\/hq\.example/);
  assert.match(d.body, /no thanks/);
  assert.doesNotMatch(d.body, /R\s?\d|\bprice|\bcall\b/i);
});

test("find, check, send once, never twice", async () => {
  await call("POST", "/api/auth/signup", { name: "Jo", email: "jo@example.com", password: "correct horse" });
  const f = await call("POST", "/api/prospects/find", { town: "Pretoria", kind: "hair", radius: 6 });
  assert.deepEqual(f.json, { found: 4, added: 4 }); // the chain is left out
  assert.deepEqual((await call("POST", "/api/prospects/find", { town: "Pretoria", kind: "hair" })).json, { found: 4, added: 0 });
  assert.equal((await call("POST", "/api/prospects/find", { town: "Atlantis", kind: "hair" })).status, 409);

  await checkProspects(runtime.ratePresence!, 10, "https://hq.example");
  const list = (await call("GET", "/api/prospects")).json;
  const by = (n: string) => list.prospects.find((p: any) => p.name === n);
  assert.equal(by("Glow Hair").status, "ready");
  assert.equal(by("Glow Hair").email, "info@glowhair.example"); // the business's own domain wins
  assert.equal(by("Mia's Salon").status, "ready"); // no website, but OpenStreetMap lists an address
  assert.match(by("Mia's Salon").body, /couldn't find a website/);
  assert.equal(by("Top Style").status, "strong");
  assert.equal(by("Quiet Cuts").status, "no_email");
  assert.equal(list.sender, "gmail");

  const id = by("Glow Hair").id;
  assert.equal((await call("POST", `/api/prospects/${id}/send`, { subject: "Hi", body: "short" })).status, 400);
  const s = await call("POST", `/api/prospects/${id}/send`, { subject: by("Glow Hair").subject, body: by("Glow Hair").body });
  assert.equal(s.status, 200);
  assert.equal(s.json.sentToday, 1);
  assert.deepEqual(sent.map((x) => x.to), ["info@glowhair.example"]);
  assert.equal((await call("POST", `/api/prospects/${id}/send`, { subject: "Again", body: by("Glow Hair").body })).status, 409);
  assert.equal(sent.length, 1);

  // Asked not to be contacted: anyone else at that address is skipped, not emailed.
  assert.equal((await call("PATCH", `/api/prospects/${id}`, { status: "optout" })).status, 200);
  const mia = by("Mia's Salon").id;
  assert.equal((await call("PATCH", `/api/prospects/${mia}`, { body: "Edited " + by("Mia's Salon").body })).status, 200);
  assert.match((await call("GET", "/api/prospects")).json.prospects.find((p: any) => p.id === mia).body, /^Edited/);
});

test("all kinds: one search, each place gets its own kind", async () => {
  const r = await call("POST", "/api/prospects/find", { town: "Durban", kind: "all", radius: 6 });
  assert.deepEqual(r.json, { found: 4, added: 0 }); // the same places, already in the list
  const kinds = (await call("GET", "/api/prospects")).json.prospects.map((p: any) => p.kind);
  assert.ok(kinds.every((k: string) => k === "hair salons"));
});

test("a website the check couldn't read: no score and no claims about it", () => {
  const d = draftEmail({ name: "Soma", kind: "beauty", town: "Cape Town", area: "Sea Point, Cape Town" }, null, "https://hq.example", true);
  assert.match(d.body, /beauty salons in Sea Point, Cape Town\./);
  assert.doesNotMatch(d.body, /scored|isn't loading|couldn't find a website/);
  assert.match(d.body, /monthly posting service/);
  assert.match(d.body, /no thanks/);
});

test("no empty list in an email when there's nothing to fix, and a test email goes to the owner only", async () => {
  const fine = { overall: 3.8, verdict: "Decent", website: { score: 4, url: "x", checks: [] }, socials: [] };
  const e = draftEmail({ name: "Fine Cafe", kind: "cafe", town: "Pretoria", area: "" }, fine, "https://hq.example");
  assert.ok(!e.body.includes("What stood out") && !e.body.includes("quick wins") && e.body.includes("monthly posting service"));
  const before = sent.length, r = await call("POST", "/api/prospects/test-email", {});
  assert.equal(r.status, 200);
  assert.equal(sent.length, before + 1);
  assert.equal(sent.at(-1)!.to, r.json.to);
});
