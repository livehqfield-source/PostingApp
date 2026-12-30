// Bugs found by testing Stockly end to end: each one stays fixed.
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_PATH = ":memory:";
process.env.LIVEHQ_NO_LISTEN = "1";
const { app } = await import("../src/server.ts");
const { categoryFromTags } = await import("../src/stockly.ts");

let ip = 0;
async function household() {
  let cookie = "";
  const from = `10.8.0.${++ip}`;
  const call = async (method: string, path: string, body?: unknown, base = "/api/stockly/home") => {
    const res = await app.fetch(new Request("http://localhost" + base + path, { method, headers: { "content-type": "application/json", "x-forwarded-for": from, cookie }, body: body === undefined ? undefined : JSON.stringify(body) }));
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: res.status, json: (await res.json().catch(() => null)) as any };
  };
  assert.equal((await call("POST", "/signup", { name: "Sandy", email: `bug${ip}@example.com`, password: "goodpassword" })).status, 200);
  const add = async (x: object) => { const r = await call("POST", "/items", { category: "Dairy", location: "Fridge", ...x }); assert.equal(r.status, 200, JSON.stringify(r.json)); return r.json.item; };
  const state = async () => (await call("GET", "/state")).json;
  return { call, add, state };
}

test("quick taps, or two people at once, all count", async () => {
  const h = await household(), it = await h.add({ name: "Milk", qty: 10, min_qty: 8 });
  await Promise.all(Array.from({ length: 6 }, () => h.call("POST", `/items/${it.id}/adjust`, { delta: -1 })));
  const s = await h.state();
  assert.equal(s.items[0].qty, 4);
  assert.equal(s.shop.length, 1, "on the shopping list once");
});

test("undoing 'bought' takes the stock back out, once", async () => {
  const h = await household(), it = await h.add({ name: "Milk", qty: 0, min_qty: 1, pack_size: 6 });
  const id = (await h.state()).shop[0].id;
  await h.call("POST", `/shop/${id}/bought`, {});
  assert.equal((await h.state()).items[0].qty, 6);
  await Promise.all([h.call("POST", `/shop/${id}/undo`, {}), h.call("POST", `/shop/${id}/undo`, {})]);
  assert.equal((await h.state()).items[0].qty, 0);
  await Promise.all([h.call("POST", `/shop/${id}/bought`, {}), h.call("POST", `/shop/${id}/bought`, {})]);
  const s = await h.state();
  assert.equal(s.items.find((x: any) => x.id === it.id).qty, 6);
});

test("changing one detail leaves the rest alone", async () => {
  const h = await household(), it = await h.add({ name: "Milk", brand: "Clover", qty: 7, min_qty: 3, pack_size: 6, notes: "blue top" });
  const r = (await h.call("PATCH", `/items/${it.id}`, { notes: "green top" })).json.item;
  assert.deepEqual([r.brand, r.qty, r.min_qty, r.pack_size, r.notes, r.category], ["Clover", 7, 3, 6, "green top", "Dairy"]);
});

test("a product with a long name can go on the shopping list", async () => {
  const h = await household(), it = await h.add({ brand: "B".repeat(38), name: "N".repeat(58), size: "1L", qty: 5 });
  assert.equal((await h.call("POST", "/shop", { name: `${it.brand} ${it.name} ${it.size}`, item_id: it.id })).status, 200);
});

test("buying enough takes Stockly's own low-stock entry off the list too", async () => {
  const h = await household(), it = await h.add({ name: "Milk", qty: 0, min_qty: 1 });
  const mine = (await h.call("POST", "/shop", { name: "Milk", item_id: it.id, qty: 4 })).json.id;
  await h.call("POST", `/shop/${mine}/bought`, {});
  assert.equal((await h.state()).shop.filter((s: any) => !s.done).length, 0);
});

test("locations: a % in the name can be removed, and built-in ones aren't doubled", async () => {
  const h = await household();
  await h.call("POST", "/locations", { name: "50% shelf" });
  assert.equal((await h.call("DELETE", "/locations/" + encodeURIComponent("50% shelf"))).status, 200);
  assert.equal((await h.call("POST", "/locations", { name: "fridge" })).status, 409);
});

test("Open Food Facts' 'plant-based foods and beverages' isn't a drink", () => {
  assert.equal(categoryFromTags(["en:plant-based-foods-and-beverages", "en:plant-based-foods", "en:canned-foods", "en:baked-beans"]), "Pantry");
  assert.equal(categoryFromTags(["en:plant-based-foods-and-beverages", "en:spreads", "en:nut-butters", "en:peanut-butters"]), "Sauces & Spreads");
  assert.equal(categoryFromTags(["en:snacks", "en:sweet-snacks", "en:chocolates", "en:milk-chocolates"]), "Snacks");
  assert.equal(categoryFromTags(["en:beverages", "en:fruit-based-beverages", "en:fruit-juices"]), "Drinks");
  assert.equal(categoryFromTags(["en:dairies", "en:milks", "en:whole-milks"]), "Dairy");
});

test("the same product with a second barcode keeps the barcode that was scanned", async () => {
  const h = await household(), p = { name: "Two Codes", brand: "Test", size: "1L", category: "Drinks" };
  await h.call("POST", "/products", { ...p, barcode: "6001000000001" }, "/api/stockly");
  const real = globalThis.fetch;
  globalThis.fetch = (async () => Response.json({ status: 1, product: { product_name: "Two Codes", brands: "Test", quantity: "1L" } })) as typeof fetch;
  try { assert.equal((await h.call("GET", "/barcode/6001000000002", undefined, "/api/stockly")).json.product.barcode, "6001000000002"); }
  finally { globalThis.fetch = real; }
});
