import { test } from "node:test";
import assert from "node:assert/strict";
process.env.DATABASE_PATH = ":memory:";
process.env.LIVEHQ_NO_LISTEN = "1";
process.env.ALLOW_SIGNUP = "1";
delete process.env.ANTHROPIC_API_KEY;
const { app } = await import("../src/server.ts");
const { runtime } = await import("../src/runtime.ts");
const { usefulLinks, pageText } = await import("../src/briefs.ts");
const { onlyKnownFacts, jsonIn } = await import("../src/textAi.ts");

const HOME = `<title>Glow Hair</title><script>var x="secret"</script><p>${"We cut and colour hair in Hatfield, Pretoria. ".repeat(8)}</p><a href="/about-us">About us</a><a href="/services">Services</a><a href="https://other.example/about">Other</a>`;
const read: string[] = [];
runtime.readPage = async (url) => { read.push(url); if (url.includes("down")) throw new Error("it answered 500"); return { url, html: url.includes("about") ? "<p>Owner: Zanele Dube</p>" : HOME }; };
runtime.ratePresence = async () => ({ overall: 2.4, verdict: "Weak", website: { score: 2, url: "https://glow.example", checks: [{ label: "Mobile", ok: false, tip: "Not built for phones." }] }, socials: [] });
let asked = "", answer: string | null = null;
runtime.textAi = async (q) => { asked = q.system + q.user; return answer; };

function client() {
  let cookie = "";
  return async (method: string, path: string, body?: unknown) => {
    const r = await app.fetch(new Request("http://localhost" + path, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) }));
    for (const c of r.headers.getSetCookie()) if (c.startsWith("lhq=")) cookie = c.split(";")[0];
    return { status: r.status, json: (await r.json().catch(() => null)) as any };
  };
}

test("made-up prices, times and links are caught", () => {
  const facts = "Mon-Fri 08:00-17:00. Haircut R150; Colour from R1,650. https://glow.example/book";
  assert.ok(onlyKnownFacts("A haircut is R150 and we close at 5pm.", facts));
  assert.ok(onlyKnownFacts("Colour starts at R1650.", facts));
  assert.ok(!onlyKnownFacts("A haircut is R15.", facts), "part of a real price isn't the price");
  assert.ok(!onlyKnownFacts("We're open until 19:00.", facts));
  assert.ok(!onlyKnownFacts("See https://evil.example", facts));
  assert.deepEqual(jsonIn('Sure! ```json\n{"a":1}\n```'), { a: 1 });
  assert.equal(jsonIn("no"), null);
});

test("a brief reads the website's own pages and keeps facts apart from what the AI wrote", async () => {
  assert.deepEqual(usefulLinks(HOME, "https://glow.example/"), ["https://glow.example/about-us", "https://glow.example/services"]);
  assert.ok(!pageText(HOME).includes("secret"));
  const a = client();
  await a("POST", "/api/auth/signup", { name: "A", email: "a@example.com", password: "correct horse" });
  answer = JSON.stringify({ summary: "Glow Hair is a salon in Hatfield.", customers: "Locals", people: ["Zanele Dube, owner"], lead_sells: ["Cuts", "Booking apps", "Colour"], already_has: ["a website"], needs: [{ need: "A booking app", proof: "Not built for phones", why: "Hard to book from a phone." }, { need: "A call centre", proof: "We miss many calls", why: "Made up." }, { need: "A website", proof: "cut and colour hair", why: "They have one." }, { bad: 1 }], opener: "I saw you do colour in Hatfield.", questions: ["How do people book?"] });
  const b = (await a("POST", "/api/briefs", { name: "Glow Hair", website: "glow.example", selling: "Booking apps" })).json;
  assert.equal(b.written, "ai");
  assert.deepEqual(b.offers, ["Cuts", "Colour"], "not what the seller offers");
  assert.equal(b.needs[0].need, "A booking app", "only needs with real proof, and not what they already have");
  assert.equal(b.needs[0].why, "Seen: “Not built for phones”", "the quote, not the AI's reading of it");
  assert.deepEqual([b.people[0], b.needs.length, b.score, b.pages.length], ["Zanele Dube, owner", 1, 2.4, 3]);
  assert.ok(asked.includes("Booking apps") && asked.includes("Zanele Dube") && !asked.includes("secret"));
  assert.ok(read.every((u) => u.startsWith("https://glow.example")), "only their own website");

  answer = null; // the AI is used up for today, and the website is down
  const c = (await a("POST", "/api/briefs", { name: "Down Co", website: "https://down.example" })).json;
  assert.equal(c.written, "checks");
  assert.match(c.note, /couldn't be read/);
  assert.equal(c.gaps[0], "Not built for phones.");
  assert.equal((await a("GET", "/api/briefs")).json.briefs.length, 2);

  const other = client();
  await other("POST", "/api/auth/signup", { name: "B", email: "b@example.com", password: "correct horse" });
  assert.equal((await other("GET", "/api/briefs/" + b.id)).status, 404, "another workspace can't read it");
  assert.equal((await a("DELETE", "/api/briefs/" + b.id)).status, 200);
  assert.equal((await client()("GET", "/api/briefs")).status, 401);
});
