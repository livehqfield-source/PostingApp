import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_PATH = ":memory:";
process.env.LIVEHQ_NO_LISTEN = "1";
const { app } = await import("../src/server.ts");
const { db } = await import("../src/db.ts");
// Count database calls: on Cloudflare one request may make at most 50 (each call is one network request).
let calls = 0;
for (const k of ["execute", "batch", "executeMultiple"] as const) { const f = (db as any)[k].bind(db); (db as any)[k] = (...a: unknown[]) => { calls++; return f(...a); }; }

// A tiny browser: keeps its own cookie.
function phone(ip: string) {
  let cookie = "";
  return async (method: string, path: string, body?: unknown) => {
    const res = await app.fetch(new Request("http://localhost/api/stockly/home" + path, { method, headers: { "content-type": "application/json", "x-forwarded-for": ip, cookie }, body: body === undefined ? undefined : JSON.stringify(body) }));
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: res.status, json: (await res.json().catch(() => null)) as any };
  };
}

test("a household: Sandy makes it, Johan joins, both see and change the same stock", async () => {
  const sandy = phone("10.9.0.1"), johan = phone("10.9.0.2"), stranger = phone("10.9.0.3");
  assert.equal((await sandy("GET", "/state")).status, 401, "needs a login");
  assert.equal((await sandy("POST", "/signup", { name: "Sandy", email: "sandy@example.com", password: "short" })).status, 400);
  assert.equal((await sandy("POST", "/signup", { name: "Sandy", email: "sandy@example.com", password: "goodpassword", household: "The Mare home" })).status, 200);
  let st = (await sandy("GET", "/state")).json;
  assert.equal(st.household.name, "The Mare home");
  assert.match(st.household.invite, /^[A-Z0-9]{6}$/);
  assert.ok(st.locations.includes("Cleaning Cupboard"));

  assert.equal((await johan("POST", "/signup", { name: "Johan", email: "johan@example.com", password: "goodpassword", invite: "WRONG1" })).status, 404);
  assert.equal((await johan("POST", "/signup", { name: "Johan", email: "johan@example.com", password: "goodpassword", invite: st.household.invite.toLowerCase() })).status, 200);
  assert.equal((await johan("POST", "/signup", { name: "J", email: "johan@example.com", password: "goodpassword" })).status, 409, "same email twice");

  // Sandy adds a 6-pack of long life milk: 6 units.
  const add = await sandy("POST", "/items", { brand: "Clover", name: "Long Life Milk", size: "1L", unit: "bottle", category: "Dairy", location: "Pantry", qty: 6, min_qty: 2, pack_size: 6 });
  assert.equal(add.status, 200, JSON.stringify(add.json));
  const milk = add.json.item;
  // Johan sees it.
  st = (await johan("GET", "/state")).json;
  assert.equal(st.items.length, 1);
  assert.deepEqual(st.household.members, ["Sandy", "Johan"]);
  // Nothing changed: the quick check says so.
  assert.equal((await johan("GET", "/state?v=" + st.version)).json.same, true);
  // Duplicate: same product again is caught, unless they insist.
  const dup = await johan("POST", "/items", { brand: "clover", name: "long life milk", size: "1 L", category: "Dairy", location: "Pantry" });
  assert.equal(dup.status, 409);
  assert.equal(dup.json.duplicate.id, milk.id);

  // Johan uses 4: down to 2 (= minimum), so it goes on the shopping list by itself.
  for (let i = 0; i < 4; i++) await johan("POST", `/items/${milk.id}/adjust`, { delta: -1, reason: "used" });
  st = (await sandy("GET", "/state")).json;
  assert.equal(st.items[0].qty, 2);
  assert.equal(st.shop.filter((s: any) => !s.done).length, 1);
  assert.equal(st.shop[0].auto, 1);
  assert.equal(st.shop[0].qty, 6, "a whole pack");
  assert.equal(st.activity[0].user_name, "Johan");
  assert.equal(st.activity[0].action, "used");
  // Sandy buys it: stock goes up by the 6, marked bought by Sandy.
  assert.equal((await sandy("POST", `/shop/${st.shop[0].id}/bought`, {})).status, 200);
  st = (await johan("GET", "/state")).json;
  assert.equal(st.items[0].qty, 8);
  assert.equal(st.shop[0].done, 1);
  assert.equal(st.shop[0].bought_by, "Sandy");
  // A whole pack at once (multipack counted once): +1 pack = +6.
  await johan("POST", `/items/${milk.id}/adjust`, { delta: 1, packs: true, reason: "bought" });
  assert.equal((await johan("GET", "/state")).json.items[0].qty, 14);
  // Edit, custom location, delete.
  assert.equal((await sandy("POST", "/locations", { name: "Garage" })).status, 200);
  assert.equal((await sandy("PATCH", `/items/${milk.id}`, { location: "Garage", min_qty: 3 })).json.item.location, "Garage");
  assert.equal((await sandy("PATCH", `/items/${milk.id}`, { location: "Moon" })).status, 400);
  assert.equal((await sandy("DELETE", "/locations/Garage")).status, 409, "not while products are in it");
  // A stranger in another household can't touch it.
  await stranger("POST", "/signup", { name: "Eve", email: "eve@example.com", password: "goodpassword" });
  assert.equal((await stranger("POST", `/items/${milk.id}/adjust`, { delta: -5 })).status, 404);
  assert.equal((await stranger("GET", "/state")).json.items.length, 0);
  // No links or HTML in names.
  assert.equal((await sandy("POST", "/items", { name: "<script>x</script>", location: "Pantry" })).status, 400);
  // Photos only from Open Food Facts.
  assert.equal((await sandy("POST", "/items", { name: "Jam", location: "Pantry", image: "https://evil.example/a.jpg" })).status, 400);
  assert.equal((await sandy("DELETE", `/items/${milk.id}`)).status, 200);
  // Samples: only into an empty household, low ones go on the list.
  calls = 0;
  const s = await sandy("POST", "/samples", {});
  assert.ok(calls <= 15, `loading samples made ${calls} database calls`);
  assert.equal(s.status, 200, JSON.stringify(s.json));
  st = (await sandy("GET", "/state")).json;
  assert.equal(st.items.length, s.json.added);
  assert.ok(st.shop.some((x: any) => /Peanut Butter/.test(x.name) && !x.done), "out-of-stock samples are on the list");
  assert.equal((await sandy("POST", "/samples", {})).status, 409);
  // Bringing 300 products over from the old one-phone app: one batch, not hundreds of calls.
  calls = 0;
  const imp = await johan("POST", "/import", { items: Array.from({ length: 300 }, (_, i) => ({ name: "Old thing " + i, location: i % 2 ? "Fridge" : "Nowhere", qty: i % 3, min_qty: 1, category: "Other" })) });
  assert.equal(imp.json.added, 300);
  assert.ok(calls <= 15, `importing made ${calls} database calls`);
  calls = 0;
  st = (await johan("GET", "/state")).json;
  assert.ok(calls <= 15, `state made ${calls} calls`);
  assert.equal(st.items.find((i: any) => i.name === "Old thing 0").location, "Pantry", "unknown location → Pantry");
  // Log in and out.
  await sandy("POST", "/logout", {});
  assert.equal((await sandy("GET", "/state")).status, 401);
  assert.equal((await sandy("POST", "/login", { email: "SANDY@example.com", password: "nope" })).status, 401);
  assert.equal((await sandy("POST", "/login", { email: "SANDY@example.com", password: "goodpassword" })).status, 200);
  assert.equal((await sandy("GET", "/state")).status, 200);
});

test("taking a photo for everyone: name and photo go to Open Food Facts with Stockly's account", async () => {
  const p = phone("10.9.0.9");
  await p("POST", "/signup", { name: "Jayden", email: "jayden@example.com", password: "goodpassword" });
  assert.equal((await p("GET", "/state")).json.canAddPhotos, false);
  assert.equal((await p("POST", "/contribute", { barcode: "6001234567890", name: "Rusks", photo: "data:image/jpeg;base64,AAAA" })).status, 403, "off until the account is set");
  process.env.OFF_USER = "stockly-test"; process.env.OFF_PASSWORD = "secret-pass";
  const sent: { url: string; body: string }[] = [];
  let photoUp = false;
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: any, init?: any) => {
    const u = String(url);
    if (!/open(food|beauty|products|petfood)facts\.org/.test(u)) return real(url, init);
    if (u.includes("/cgi/product_jqm2.pl")) { sent.push({ url: u, body: String(init.body) }); return Response.json({ status: 1, status_verbose: "fields saved" }); }
    if (u.includes("/cgi/product_image_upload.pl")) { const f = init.body as FormData; sent.push({ url: u, body: [...f.keys()].join(",") }); photoUp = f.get("imgupload_front_en") instanceof Blob; return Response.json({ status: "status ok" }); }
    if (u.includes("openfoodfacts") && u.includes("/api/v2/product/6001234567890") && photoUp) return Response.json({ status: 1, product: { product_name: "Rusks", brands: "Ouma", image_front_small_url: "https://images.openfoodfacts.org/images/products/600/123/456/7890/front_en.3.200.jpg" } });
    return Response.json({ status: 0 }, { status: 404 });
  }) as typeof fetch;
  try {
    const st = (await p("GET", "/state")).json;
    assert.equal(st.canAddPhotos, true);
    assert.ok(!JSON.stringify(st).includes("secret-pass"), "the password never goes to phones");
    assert.equal((await p("POST", "/contribute", { barcode: "", name: "Rusks", photo: "data:image/jpeg;base64,AAAA" })).status, 400, "needs a barcode");
    const r = await p("POST", "/contribute", { barcode: "6001234567890", name: "Rusks", brand: "Ouma", size: "500g", photo: "data:image/jpeg;base64,/9j/AAAA" });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.match(r.json.image, /^https:\/\/images\.openfoodfacts\.org\//);
    assert.match(sent[0].body, /product_name=Rusks/);
    assert.match(sent[0].body, /brands=Ouma/);
    assert.match(sent[0].body, /countries=South\+Africa/);
    assert.match(sent[1].body, /imgupload_front_en/);
    assert.ok(photoUp);
    assert.equal((await p("GET", "/state")).json.activity[0].action, "added a photo to Open Food Facts for");
  } finally { globalThis.fetch = real; delete process.env.OFF_USER; delete process.env.OFF_PASSWORD; }
});
