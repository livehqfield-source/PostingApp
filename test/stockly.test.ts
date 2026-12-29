import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_PATH = ":memory:";
process.env.LIVEHQ_NO_LISTEN = "1";
const { app } = await import("../src/server.ts");
const { matchScore, categoryFromTags } = await import("../src/stockly.ts");

const call = async (method: string, path: string, body?: unknown, ip = "10.1.1.1") => {
  const res = await app.fetch(new Request("http://localhost" + path, { method, headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: body === undefined ? undefined : JSON.stringify(body) }));
  return { status: res.status, json: await res.json().catch(() => null) as any };
};

// A fake Open Food Facts: one known barcode, and a search.
let offCalls = 0, lastUA = "";
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: any, init?: any) => {
  const u = String(url instanceof URL ? url.href : url instanceof Request ? url.url : url);
  if (/^https:\/\/world\.open(beauty|products|petfood)facts\.org\//.test(u)) {
    if (u.includes("openbeautyfacts") && u.includes("/6001087340000.json")) return Response.json({ status: 1, product: { product_name: "Toothpaste Cavity Protection", brands: "Colgate", quantity: "100 ml", image_front_small_url: "https://images.openbeautyfacts.org/images/products/600/108/734/0000/front_en.5.200.jpg", categories_tags: [] } });
    return Response.json({ status: 0 }, { status: 404 });
  }
  if (!u.startsWith("https://world.openfoodfacts.org/")) return realFetch(url, init);
  offCalls++; lastUA = init?.headers?.["user-agent"] ?? "";
  if (u.includes("/api/v2/product/6001299000017.json")) return Response.json({ status: 1, product: { product_name: "Long Life Full Cream Milk", brands: "Clover,Clover SA", quantity: "1 L", image_front_small_url: "https://images.openfoodfacts.org/images/products/600/129/900/0017/front_en.3.200.jpg", categories_tags: ["en:dairies", "en:milks"] } });
  if (u.includes("/api/v2/product/")) return Response.json({ status: 0 }, { status: 404 });
  if (u.includes("/cgi/search.pl")) return Response.json({ products: [{ code: "6009000000001", product_name: "Rooibos Tea", brands: "Freshpak", quantity: "80 bags", image_front_small_url: "https://evil.example/x.jpg", categories_tags: ["en:beverages", "en:teas"] }] });
  return new Response("no", { status: 500 });
}) as typeof fetch;

test("spelling-tolerant matching and categories", () => {
  const milk = { brand: "Clover", name: "Long Life Milk", size: "1L" };
  assert.ok(matchScore("clovr lng life", milk) >= 0.62, "typos still match");
  assert.ok(matchScore("clover milk", milk) > 0.9);
  assert.ok(matchScore("boerewors", milk) < 0.5, "unrelated words don't");
  assert.equal(categoryFromTags(["en:dairies"]), "Dairy");
  assert.equal(categoryFromTags(["en:frozen-foods", "en:meats"]), "Frozen");
  assert.equal(categoryFromTags([]), "Pantry");
});

test("Stockly's shared catalogue: anyone adds, everyone finds, barcodes come from Open Food Facts", async () => {
  const add = await call("POST", "/api/stockly/products", { name: "Long Life Milk", brand: "Clover", size: "1L", category: "Dairy" });
  assert.equal(add.status, 200, JSON.stringify(add.json));
  assert.equal(add.json.product.uses, 1);
  // Someone else, with a typo, finds it.
  const found = await call("GET", "/api/stockly/products?q=" + encodeURIComponent("clovr long lif"), undefined, "10.2.2.2");
  assert.equal(found.json.products[0]?.name, "Long Life Milk");
  // Adding the same product again counts a use, it doesn't duplicate.
  const again = await call("POST", "/api/stockly/products", { name: "long life milk", brand: "CLOVER", size: "1 L", category: "Dairy" }, "10.2.2.2");
  assert.equal(again.json.product.id, add.json.product.id);
  assert.equal(again.json.product.uses, 2);

  assert.equal((await call("POST", "/api/stockly/products", { name: "Buy now http://spam.example", category: "Dairy" })).status, 400, "no links");
  assert.equal((await call("POST", "/api/stockly/products", { name: "Milk", category: "Cars" })).status, 400, "only our categories");
  assert.equal((await call("POST", "/api/stockly/products", { name: "Milk", category: "Dairy", image: "https://evil.example/x.jpg" })).status, 400, "photos only from Open Food Facts");

  // A barcode we don't know: looked up on Open Food Facts, then saved for everyone.
  const bc = await call("GET", "/api/stockly/barcode/6001299000017");
  assert.equal(bc.status, 200);
  assert.equal(bc.json.product.brand, "Clover");
  assert.equal(bc.json.product.category, "Dairy");
  assert.match(bc.json.product.image, /^https:\/\/images\.openfoodfacts\.org\//);
  assert.match(lastUA, /Stockly/, "we identify ourselves to Open Food Facts");
  const before = offCalls;
  assert.equal((await call("GET", "/api/stockly/barcode/6001299000017")).json.product.name, "Long Life Full Cream Milk");
  assert.equal(offCalls, before, "the second time it comes from our catalogue");
  assert.equal((await call("GET", "/api/stockly/barcode/1234567890123")).status, 404);
  // Toiletries, cleaning and household goods: Open Food Facts' sister databases.
  const paste = await call("GET", "/api/stockly/barcode/6001087340000");
  assert.equal(paste.status, 200);
  assert.equal(paste.json.product.brand, "Colgate");
  assert.equal(paste.json.product.category, "Personal Care");
  assert.match(paste.json.product.image, /^https:\/\/images\.openbeautyfacts\.org\//);
  assert.equal((await call("GET", "/api/stockly/barcode/12ab")).status, 400);

  // Online search only when asked; a photo from anywhere else is dropped.
  const typed = await call("GET", "/api/stockly/products?q=rooibos");
  assert.equal(typed.json.products.length, 0);
  const online = await call("GET", "/api/stockly/products?q=rooibos&online=1");
  assert.equal(online.json.products[0].name, "Rooibos Tea");
  assert.equal(online.json.products[0].image, "");
  assert.equal(online.json.products[0].category, "Drinks");
});
