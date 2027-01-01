import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_PATH = ":memory:";
process.env.LIVEHQ_NO_LISTEN = "1";
process.env.ALLOW_SIGNUP = "1"; // tests make several accounts
delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;
const { app } = await import("../src/server.ts");

function client() {
  let cookie = "";
  return async (method: string, path: string, body?: unknown) => {
    const res = await app.fetch(new Request("http://localhost" + path, {
      method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body),
    }));
    for (const set of res.headers.getSetCookie()) { // keep every cookie, by name
      const [kv] = set.split(";"), name = kv.split("=")[0];
      cookie = [...cookie.split("; ").filter((c) => c && !c.startsWith(name + "=")), kv].join("; ");
    }
    const text = await res.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { /* html */ }
    return { status: res.status, json, text };
  };
}
const inDays = (d: number) => new Date(Date.now() + d * 864e5).toISOString();

test("signup, login and workspace isolation", async () => {
  const a = client(), b = client();
  assert.equal((await a("GET", "/api/me")).status, 401);
  assert.equal((await a("POST", "/api/auth/signup", { name: "Ana", email: "ana@example.com", password: "short" })).status, 400);
  assert.equal((await a("POST", "/api/auth/signup", { name: "Ana", email: "ana@example.com", password: "correct horse" })).status, 200);
  assert.equal((await b("POST", "/api/auth/signup", { name: "Ben", email: "ana@example.com", password: "correct horse" })).status, 409);
  const me = await a("GET", "/api/me");
  assert.equal(me.json.user.name, "Ana");
  assert.equal(me.json.ai.claude, false);
  const brand = await a("POST", "/api/brands", { name: "Harbor" });
  await b("POST", "/api/auth/signup", { name: "Ben", email: "ben@example.com", password: "correct horse" });
  assert.equal((await b("GET", "/api/brands")).json.length, 0);
  assert.equal((await b("POST", "/api/posts", { brandId: brand.json.id, text: "hi", platforms: ["bs"], scheduledAt: inDays(1) })).status, 404);
  await a("POST", "/api/auth/logout", {});
  assert.equal((await a("GET", "/api/me")).status, 401);
  assert.equal((await a("POST", "/api/auth/login", { email: "ana@example.com", password: "nope nope" })).status, 401);
  assert.equal((await a("POST", "/api/auth/login", { email: "ANA@example.com", password: "correct horse" })).status, 200);
});

test("rejects non-JSON writes (CSRF guard)", async () => {
  const res = await app.fetch(new Request("http://localhost/api/auth/login", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "email=x" }));
  assert.equal(res.status, 400);
});

test("posts, approvals by link, and publishing results", async () => {
  const a = client();
  await a("POST", "/api/auth/signup", { name: "Cy", email: "cy@example.com", password: "correct horse" });
  const brandId = (await a("POST", "/api/brands", { name: "Studio" })).json.id;
  assert.equal((await a("POST", "/api/posts", { brandId, text: "", platforms: ["bs"], scheduledAt: inDays(1) })).status, 400);
  const p = (await a("POST", "/api/posts", { brandId, text: "Hello world", platforms: ["bs", "ig"], scheduledAt: inDays(1) })).json;
  assert.equal(p.status, "scheduled");
  const list = await a("GET", `/api/posts?from=${encodeURIComponent(inDays(0))}&to=${encodeURIComponent(inDays(7))}`);
  assert.equal(list.json.length, 1);

  const link = (await a("POST", `/api/posts/${p.id}/request-approval`, {})).json.url as string;
  const token = link.split("/review/")[1];
  const anon = client();
  const view = await anon("GET", "/api/review/" + token);
  assert.equal(view.json.text, "Hello world");
  assert.equal((await anon("POST", "/api/review/" + token, { action: "changes", comment: "" })).status, 400);
  assert.equal((await anon("POST", "/api/review/" + token, { action: "changes", comment: "Add the date" })).status, 200);
  let post = (await a("GET", "/api/posts")).json[0];
  assert.equal(post.status, "changes");
  assert.equal(post.note, "Add the date");
  assert.equal((await anon("POST", "/api/review/bogus", { action: "approve" })).status, 404);
  const page = await anon("GET", "/review/" + token);
  assert.equal(page.status, 200);
  assert.match(page.text, /<!DOCTYPE html>/i);

  await a("POST", `/api/posts/${p.id}/approve`, {});
  // No accounts connected: publishing records a clear reason per platform instead of crashing.
  const pub = (await a("POST", `/api/posts/${p.id}/publish-now`, {})).json;
  assert.equal(pub.status, "failed");
  assert.match(pub.targets.find((t: any) => t.platform === "bs").error, /No Bluesky account/);
  assert.match(pub.targets.find((t: any) => t.platform === "ig").error, /No Instagram account connected/);
  // A failed post can be fixed and rescheduled.
  const edited = (await a("PATCH", `/api/posts/${p.id}`, { platforms: ["bs"], scheduledAt: inDays(2) })).json;
  assert.equal(edited.status, "scheduled");
  const act = (await a("GET", "/api/activity")).json.map((x: any) => x.message).join("\n");
  assert.match(act, /Client asked for changes/);
});

test("AI is optional: basic drafts without Claude, and can be switched off", async () => {
  const a = client();
  await a("POST", "/api/auth/signup", { name: "Di", email: "di@example.com", password: "correct horse" });
  const brandId = (await a("POST", "/api/brands", { name: "Cafe" })).json.id;
  const source = "This winter we are launching a seasonal menu with a gingerbread latte. Everything is made in-house. The menu runs until January 31.";
  const r = await a("POST", "/api/ai/drafts", { source, platforms: ["x", "bs", "ig"], tone: "Friendly", brandId });
  assert.equal(r.status, 200);
  assert.equal(r.json.engine, "basic");
  assert.equal(r.json.drafts.length, 3);
  assert.ok(r.json.drafts.find((d: any) => d.platform === "x").text.length <= 280);
  assert.ok(r.json.drafts.find((d: any) => d.platform === "bs").text.length <= 300);
  await a("PATCH", "/api/settings", { aiEnabled: false });
  assert.equal((await a("GET", "/api/me")).json.workspace.aiEnabled, false);
  assert.equal((await a("POST", "/api/ai/drafts", { source, platforms: ["x"], brandId })).status, 403);
  // Posting by hand still works with AI off.
  assert.equal((await a("POST", "/api/posts", { brandId, text: "Written by hand", platforms: ["bs"], scheduledAt: inDays(1) })).status, 200);
});

test("sample data powers analytics and can be removed", async () => {
  const a = client();
  await a("POST", "/api/auth/signup", { name: "Ed", email: "ed@example.com", password: "correct horse" });
  const empty = (await a("GET", "/api/analytics?days=30&tz=0")).json;
  assert.equal(empty.kpis.posts.value, 0);
  assert.match(empty.explanation.headline, /No posts/);
  assert.equal((await a("POST", "/api/demo", {})).status, 200);
  assert.equal((await a("POST", "/api/demo", {})).status, 409);
  const an = (await a("GET", "/api/analytics?days=30&tz=0")).json;
  assert.ok(an.kpis.posts.value > 10, "has published sample posts");
  assert.ok(an.kpis.engagement.value > 0);
  assert.ok(an.kpis.followers.value > 0);
  assert.equal(an.series.length, 30);
  assert.equal(an.bestTimes.length, 7);
  assert.ok(an.explanation.insights.length >= 1);
  const sampleScheduled = (await a("GET", "/api/posts")).json.find((p: any) => p.status === "scheduled" && p.demo);
  assert.equal((await a("POST", `/api/posts/${sampleScheduled.id}/publish-now`, {})).status, 400);
  await a("DELETE", "/api/demo");
  assert.equal((await a("GET", "/api/brands")).json.length, 0);
  assert.equal((await a("GET", "/api/analytics?days=30")).json.kpis.posts.value, 0);
});

test("networks that use sign-in are refused on the password form, with a reason", async () => {
  const a = client();
  await a("POST", "/api/auth/signup", { name: "Fi", email: "fi@example.com", password: "correct horse" });
  const brandId = (await a("POST", "/api/brands", { name: "B" })).json.id;
  const r = await a("POST", "/api/accounts", { brandId, platform: "ig", handle: "x", secret: "y" });
  assert.equal(r.status, 400);
  assert.match(r.json.error, /Sign in/);
});

test("ping endpoint works without logging in, for keep-alive", async () => {
  const res = await app.fetch(new Request("http://localhost/api/ping"));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).ok, true);
});

test("keep-alive pings the public address, never localhost", async () => {
  const { keepAliveUrl } = await import("../src/keepalive.ts");
  const saved = { ...process.env };
  try {
    delete process.env.KEEP_ALIVE_URL; delete process.env.RENDER_EXTERNAL_URL; delete process.env.PUBLIC_URL;
    assert.equal(keepAliveUrl(), null);
    process.env.PUBLIC_URL = "http://localhost:3000";
    assert.equal(keepAliveUrl(), null);
    process.env.RENDER_EXTERNAL_URL = "https://livehq.onrender.com/";
    assert.equal(keepAliveUrl(), "https://livehq.onrender.com/api/ping");
    process.env.KEEP_ALIVE = "off";
    assert.equal(keepAliveUrl(), null);
  } finally {
    process.env = saved;
  }
});

test("website enquiries land in the owner's Leads", async () => {
  const pub = client(), owner = client();
  await owner("POST", "/api/auth/login", { email: "ana@example.com", password: "correct horse" }); // the first account owns the website
  assert.equal((await pub("POST", "/api/leads", { name: "", email: "x@example.com" })).status, 400);
  assert.equal((await pub("POST", "/api/leads", { name: "Sam", email: "not-an-email" })).status, 400);
  const ok = await pub("POST", "/api/leads", { name: "Sam", business: "Sam's Diner", email: "Sam@Example.com", phone: "082 123 4567", services: ["Paid ads"], message: "Help!" });
  assert.equal(ok.status, 200);
  assert.equal((await pub("POST", "/api/leads", { name: "Bot", email: "bot@example.com", website: "spam.example" })).status, 200);
  assert.equal((await pub("GET", "/api/leads")).status, 401);
  const all = (await owner("GET", "/api/leads")).json as any[];
  const mine = all.filter((l) => l.name === "Sam" || l.name === "Bot");
  assert.equal(mine.length, 1);
  assert.equal(mine[0].email, "sam@example.com");
  assert.equal(mine[0].services, "Paid ads");
  assert.equal((await owner("PATCH", `/api/leads/${mine[0].id}`, { status: "won" })).status, 200);
  assert.equal(((await owner("GET", "/api/leads")).json as any[]).find((l) => l.id === mine[0].id).status, "won");
});

test("the website's pages load at clean addresses, and unknown ones say not found", async () => {
  const pub = client();
  for (const p of ["/", "/services", "/how-we-work", "/client-portal", "/packages", "/faq", "/contact"]) {
    const r = await pub("GET", p);
    assert.equal(r.status, 200, p);
    assert.match(r.text, /Backend Login/, p);
  }
  assert.equal((await pub("GET", "/services.html")).status, 301);
  assert.match((await pub("GET", "/contact")).text, /value="Website design"/);
  const map = (await pub("GET", "/sitemap.xml")).text;
  assert.match(map, /<loc>http:\/\/localhost\/services<\/loc>/);
  assert.doesNotMatch(map, /\/app/);
  assert.match((await pub("GET", "/robots.txt")).text, /Disallow: \/app/);
  const nf = await pub("GET", "/no-such-page");
  assert.equal(nf.status, 404);
  assert.match(nf.text, /This page doesn't exist/);
  // The backend doesn't load without logging in
  const res = await app.fetch(new Request("http://localhost/app"));
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "/login");
  assert.equal((await pub("GET", "/app.js")).status, 401);
  assert.equal((await pub("GET", "/app.html")).status, 302);
  assert.match((await pub("GET", "/login")).text, /This area is private/);
  await pub("POST", "/api/auth/signup", { name: "Web", email: "web@example.com", password: "correct horse" });
  assert.match((await pub("GET", "/app")).text, /app\.js/);
  assert.equal((await pub("GET", "/app.js")).status, 200);
  assert.equal((await pub("GET", "/login")).status, 302);
});

test("only the owner gets in: sign-ups close once an account exists, and the password can be changed", async () => {
  const stranger = client(), owner = client();
  delete process.env.ALLOW_SIGNUP;
  try {
    assert.equal((await stranger("GET", "/api/auth/status")).json.signupOpen, false);
    const r = await stranger("POST", "/api/auth/signup", { name: "Eve", email: "eve@example.com", password: "correct horse" });
    assert.equal(r.status, 403);
    assert.equal((await stranger("GET", "/api/brands")).status, 401);
    assert.equal((await stranger("GET", "/api/leads")).status, 401);
  } finally { process.env.ALLOW_SIGNUP = "1"; }

  const other = client();
  await owner("POST", "/api/auth/signup", { name: "Pat", email: "pat@example.com", password: "first password" });
  await other("POST", "/api/auth/login", { email: "pat@example.com", password: "first password" });
  assert.equal((await owner("POST", "/api/account/password", { current: "wrong one", next: "second password" })).status, 400);
  assert.equal((await owner("POST", "/api/account/password", { current: "first password", next: "short" })).status, 400);
  assert.equal((await owner("POST", "/api/account/password", { current: "first password", next: "second password" })).status, 200);
  assert.equal((await owner("GET", "/api/brands")).status, 200); // this device stays logged in
  assert.equal((await other("GET", "/api/brands")).status, 401); // other devices are logged out
  assert.equal((await other("POST", "/api/auth/login", { email: "pat@example.com", password: "first password" })).status, 401);
  assert.equal((await other("POST", "/api/auth/login", { email: "pat@example.com", password: "second password" })).status, 200);
});

test("each website enquiry is emailed to the owner when alerts are switched on", async () => {
  const owner = client(), pub = client();
  await owner("POST", "/api/auth/login", { email: "ana@example.com", password: "correct horse" });
  assert.equal((await owner("GET", "/api/leads/alerts")).json.on, false);
  const sent: any[] = [], realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: any, init: any) => {
    if (String(url) === "https://api.resend.com/emails") { sent.push({ auth: init.headers.authorization, ...JSON.parse(init.body) }); return new Response(JSON.stringify({ id: "em_1" }), { status: 200 }); }
    return realFetch(url, init);
  }) as typeof fetch;
  process.env.RESEND_API_KEY = "re_test";
  try {
    const al = (await owner("GET", "/api/leads/alerts")).json;
    assert.equal(al.on, true);
    assert.equal(al.to, "ana@example.com");
    assert.equal((await pub("POST", "/api/leads", { name: "Zoe <b>", business: "Zoe's Bakery", email: "zoe@example.com", phone: "067 000 0000", services: ["Website design"], message: "Need a site" })).status, 200);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(sent.length, 2);
    // the client gets a confirmation, replies go to the owner
    assert.deepEqual(sent[0].to, ["zoe@example.com"]);
    assert.equal(sent[0].reply_to, "ana@example.com");
    assert.match(sent[0].text, /HQ Live/);
    const o = sent[1];
    assert.deepEqual(o.to, ["ana@example.com"]);
    assert.equal(o.reply_to, "zoe@example.com");
    assert.equal(o.auth, "Bearer re_test");
    assert.match(o.subject, /New enquiry: Zoe <b> \(Zoe's Bakery\)/);
    assert.match(o.html, /Zoe &lt;b&gt;/);
    assert.match(o.html, /wa\.me\/27670000000/);
    assert.match(o.html, /Sent zoe@example\.com their confirmation email/);
    process.env.LEADS_EMAIL = "alerts@example.com";
    const t = await owner("POST", "/api/leads/alerts/test", {});
    assert.equal(t.status, 200);
    assert.deepEqual(sent[2].to, ["alerts@example.com"]);
  } finally { globalThis.fetch = realFetch; delete process.env.RESEND_API_KEY; delete process.env.LEADS_EMAIL; }
  assert.equal((await owner("POST", "/api/leads/alerts/test", {})).status, 400);
});

test("API keys let a helper use the backend, and can be switched off", async () => {
  const owner = client();
  await owner("POST", "/api/auth/login", { email: "ana@example.com", password: "correct horse" });
  const k = (await owner("POST", "/api/keys", { name: "Claude" })).json;
  assert.match(k.key, /^lhq_[\w-]{40,}$/);
  const list = (await owner("GET", "/api/keys")).json;
  assert.equal(list[0].name, "Claude");
  assert.equal(list[0].key, undefined); // never shown again
  const withKey = (method: string, path: string, key: string, body?: unknown) => app.fetch(new Request("http://localhost" + path, {
    method, headers: { "content-type": "application/json", authorization: "Bearer " + key }, body: body === undefined ? undefined : JSON.stringify(body) }));
  const brands = await withKey("GET", "/api/brands", k.key);
  assert.equal(brands.status, 200);
  assert.ok(((await brands.json()) as any[]).length >= 1);
  assert.equal((await withKey("GET", "/api/brands", "lhq_" + "x".repeat(43))).status, 401);
  assert.equal((await withKey("POST", "/api/keys", k.key, { name: "more" })).status, 403); // a key can't make keys
  assert.equal((await withKey("POST", "/api/account/password", k.key, { current: "correct horse", next: "new password" })).status, 403);
  assert.ok((await owner("GET", "/api/keys")).json[0].last_used_at);
  assert.equal((await owner("DELETE", `/api/keys/${k.id}`)).status, 200);
  assert.equal((await withKey("GET", "/api/brands", k.key)).status, 401);
});

test("website visits are counted for the owner's Website page, without bots or the owner's own devices", async () => {
  const send = (body: unknown, headers: Record<string, string> = {}) => app.fetch(new Request("http://localhost/api/hit", {
    method: "POST", headers: { "content-type": "application/json", "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile", "x-forwarded-for": "10.0.0.9", ...headers }, body: JSON.stringify(body) }));
  assert.equal((await send({ kind: "view", path: "/", referrer: "https://l.facebook.com/" })).status, 204);
  await send({ kind: "view", path: "/services.html", referrer: "http://localhost/" });
  await send({ kind: "view", path: "/contact", referrer: "", utm: "tiktok" }, { "x-forwarded-for": "10.0.0.10", "user-agent": "Mozilla/5.0 (Windows NT 10.0)" });
  await send({ kind: "whatsapp", path: "/contact" });
  await send({ kind: "view", path: "/" }, { "user-agent": "Googlebot/2.1" }); // bot
  await send({ kind: "view", path: "/" }, { cookie: "lhq_dev=1" }); // owner
  await send({ kind: "nope", path: "/" }); // ignored
  const a = client();
  assert.equal((await a("GET", "/api/site-stats")).status, 401);
  await a("POST", "/api/auth/login", { email: "ana@example.com", password: "correct horse" });
  const s = (await a("GET", "/api/site-stats?days=7&tz=Africa/Johannesburg")).json;
  assert.equal(s.kpis.views.value, 3);
  assert.equal(s.kpis.visitors.value, 2);
  assert.equal(s.kpis.whatsapp.value, 1);
  assert.equal(s.daily.length, 7);
  assert.deepEqual(s.sources.map((x: any) => x.name).sort(), ["Direct", "Facebook", "TikTok"]);
  assert.deepEqual(s.pages.map((x: any) => x.name).sort(), ["Contact", "Home", "Services"]);
  assert.deepEqual(s.devices.map((x: any) => x.name).sort(), ["Computer", "Phone"]);
  // The games and overlays site (HQ Live Games) is counted on its own, not in the agency website's numbers
  await send({ kind: "view", path: "/hub/overlays", referrer: "https://www.tiktok.com/" });
  await send({ kind: "view", path: "/tiktok-games" });
  await send({ kind: "whatsapp", path: "/hub/overlays" });
  assert.equal((await a("GET", "/api/site-stats?days=7")).json.kpis.views.value, 3);
  const g = (await a("GET", "/api/site-stats?site=games&days=7")).json;
  assert.equal(g.site, "games");
  assert.equal(g.kpis.views.value, 2);
  assert.equal(g.kpis.whatsapp.value, 1);
  assert.equal(g.kpis.leads.value, 0);
  assert.deepEqual(g.pages.map((x: any) => x.name).sort(), ["Overlays", "TikTok LIVE games page"]);
  assert.ok(g.sources.some((x: any) => x.name === "TikTok"));
  // Another workspace can't see the agency's website stats
  const b = client();
  await b("POST", "/api/auth/login", { email: "ben@example.com", password: "correct horse" });
  assert.equal((await b("GET", "/api/site-stats")).status, 403);
});

test("pages carry search-engine details: canonical link, structured data and dated sitemap", async () => {
  const home = await app.fetch(new Request("http://localhost/"));
  const html = await home.text();
  assert.match(html, /<link rel="canonical" href="[^"]+\/">/);
  assert.match(html, /"@type":"ProfessionalService"/);
  const faq = await (await app.fetch(new Request("http://localhost/faq"))).text();
  assert.match(faq, /"@type":"FAQPage"/);
  for (const p of ["/guides", "/guides/how-often-to-post", "/guides/get-more-reviews", "/free-page-check", "/og/guide-get-more-reviews.jpg", "/fonts/inter-latin.woff2"]) assert.equal((await app.fetch(new Request("http://localhost" + p))).status, 200, p);
  assert.match(await (await app.fetch(new Request("http://localhost/guides/how-often-to-post"))).text(), /"@type":"Article"/);
  assert.equal((await app.fetch(new Request("http://localhost/guides/nope"))).status, 404);
  const map = await (await app.fetch(new Request("http://localhost/sitemap.xml"))).text();
  assert.match(map, /\/guides\/how-often-to-post<\/loc>/);
  assert.match(map, /<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
  assert.equal((await app.fetch(new Request("http://localhost/google0123abcd.html"))).status, 404);
  process.env.GOOGLE_SITE_VERIFICATION = "google0123abcd.html";
  assert.equal(await (await app.fetch(new Request("http://localhost/google0123abcd.html"))).text(), "google-site-verification: google0123abcd.html");
  process.env.GOOGLE_SITE_VERIFICATION = " google-site-verification: google0123abcd.html ";
  assert.equal((await app.fetch(new Request("http://localhost/google0123abcd.html"))).status, 200);
  process.env.GOOGLE_SITE_VERIFICATION = "google0123abcd";
  assert.equal((await app.fetch(new Request("http://localhost/google0123abcd.html"))).status, 200);
  delete process.env.GOOGLE_SITE_VERIFICATION;
});
