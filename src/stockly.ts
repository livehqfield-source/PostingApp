// Stockly's shared product catalogue: what one person adds (name, brand, size, category, barcode, photo),
// everyone can pick. Product details and photos for barcodes come from Open Food Facts
// (openfoodfacts.org, an open database; its data and images are free to reuse with credit).

export const CATEGORIES = ["Dairy", "Meat & Fish", "Fruit & Veg", "Bakery", "Drinks", "Frozen", "Pantry", "Snacks", "Sauces & Spreads", "Cleaning", "Personal Care", "Baby & Pets", "Household", "Other"] as const;
export type Category = (typeof CATEGORIES)[number];

export interface Product { id?: string; name: string; brand: string; size: string; category: Category; barcode: string; image: string; source: "user" | "off"; uses?: number }

const OFF = "https://world.openfoodfacts.org";
const OFF_UA = "HQLive-Stockly/1.0 (https://hqlive.hq-live-639.workers.dev/apps/stockly/)";
// Open Food Facts and its sister databases (same open licence, same API): food, toiletries, cleaning and other goods, pet food.
const SISTERS = ["https://world.openbeautyfacts.org", "https://world.openproductsfacts.org", "https://world.openpetfoodfacts.org"];
export const OFF_IMAGE = /^https:\/\/(images|static)\.open(food|beauty|products|petfood)facts\.org\/images\/products\/[\w/.-]+\.(jpg|jpeg|png|webp)$/;

/** Lower case, letters and digits only, single spaces, "1 L" = "1l": "Clover  Long-Life MILK! 1 L" -> "clover long life milk 1l". */
export const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").replace(/(\d) (?=(ml|l|g|kg|s|pk|pack|x)\b)/g, "$1").trim();
export const productKey = (p: { brand: string; name: string; size: string }) => norm(`${p.brand} ${p.name} ${p.size}`);

export function lev(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/** How well a typed query matches a product, 0..1. Each typed word finds its best word in the product
 *  (a word the product word starts with counts fully, otherwise by spelling distance), then they're averaged. */
export function matchScore(query: string, p: { brand: string; name: string; size: string }): number {
  const q = norm(query).split(" ").filter(Boolean);
  const words = productKey(p).split(" ").filter(Boolean);
  if (!q.length || !words.length) return 0;
  let total = 0;
  for (const t of q) {
    let best = 0;
    for (const w of words) {
      const s = w.startsWith(t) && t.length >= 2 ? 1 : 1 - lev(t, w.slice(0, Math.max(t.length, Math.min(w.length, t.length + 2)))) / Math.max(t.length, w.length, 1);
      if (s > best) best = s;
    }
    total += best;
  }
  return total / q.length;
}

/** Map Open Food Facts category tags onto Stockly's categories. */
export function categoryFromTags(tags: string[] = []): Category {
  // Nearly every plant food carries "plant-based-foods-and-beverages": that doesn't make it a drink.
  const t = tags.filter((x) => !/foods-and-beverages/.test(x)).join(" ");
  const has = (re: RegExp) => re.test(t);
  if (has(/frozen/)) return "Frozen";
  if (has(/chocolate|candies|confection/) && !has(/beverage|drink|spread/)) return "Snacks";
  if (has(/nut-butter|peanut-butter|jams|ketchup|mayonnaise|chocolate-spread/)) return "Sauces & Spreads";
  if (has(/dair|milk|chees|yog|butter|cream/)) return "Dairy";
  if (has(/meat|poultr|chicken|beef|pork|sausage|fish|seafood/)) return "Meat & Fish";
  if (has(/juice|(^| |:)beverages/)) return "Drinks";
  if (has(/fruit|vegetable|salad/)) return "Fruit & Veg";
  if (has(/bread|bakery|biscuit|cake|pastr/)) return "Bakery";
  if (has(/beverage|drink|juice|water|soda|coffee|tea|beer|wine/)) return "Drinks";
  if (has(/snack|sweet|chocolate|crisp|chip|candy|confection/)) return "Snacks";
  if (has(/sauce|spread|condiment|jam|honey|mayonnaise|ketchup/)) return "Sauces & Spreads";
  return "Pantry";
}

interface OffProduct { code?: string; product_name?: string; product_name_en?: string; brands?: string; quantity?: string; image_front_small_url?: string; image_front_url?: string; categories_tags?: string[] }
function fromOff(o: OffProduct, code?: string): Product | null {
  const name = (o.product_name_en || o.product_name || "").trim().slice(0, 60);
  if (!name) return null;
  const img = o.image_front_small_url || o.image_front_url || "";
  return {
    name, brand: (o.brands || "").split(",")[0].trim().slice(0, 40), size: (o.quantity || "").trim().slice(0, 20),
    category: categoryFromTags(o.categories_tags), barcode: (code || o.code || "").replace(/\D/g, "").slice(0, 14),
    image: OFF_IMAGE.test(img) ? img : "", source: "off",
  };
}
const FIELDS = "code,product_name,product_name_en,brands,quantity,image_front_small_url,image_front_url,categories_tags";

/** Look a barcode up on Open Food Facts, then its sister databases (toiletries, cleaning and household goods, pet food).
 *  null when none of them has it. */
export async function offBarcode(code: string): Promise<Product | null> {
  let answered = 0;
  for (const base of [OFF, ...SISTERS]) {
    let r: Response;
    try { r = await fetch(`${base}/api/v2/product/${encodeURIComponent(code)}.json?fields=${FIELDS}`, { headers: { "user-agent": OFF_UA } }); } catch { continue; }
    if (r.status === 404) { answered++; continue; }
    if (!r.ok) continue;
    answered++;
    const j = (await r.json().catch(() => ({}))) as { status?: number; product?: OffProduct };
    const p = j.status === 1 && j.product ? fromOff(j.product, code) : null;
    if (p) return base === OFF || p.category !== "Pantry" ? p : { ...p, category: base.includes("beauty") ? "Personal Care" : base.includes("pet") ? "Baby & Pets" : "Household" };
  }
  if (!answered) throw new Error("Open Food Facts didn't answer. Try again in a moment.");
  return null;
}

/** Search Open Food Facts by name (South African products first). Their search allows ~10 a minute, so it's only
 *  used when someone asks to search online, never while typing. */
export async function offSearch(q: string): Promise<Product[]> {
  const go = async (sa: boolean) => {
    const u = new URL(`${OFF}/cgi/search.pl`);
    u.search = new URLSearchParams({ search_terms: q, search_simple: "1", action: "process", json: "1", page_size: "12", fields: FIELDS, ...(sa ? { tagtype_0: "countries", tag_contains_0: "contains", tag_0: "south-africa" } : {}) }).toString();
    const r = await fetch(u, { headers: { "user-agent": OFF_UA } });
    if (!r.ok) throw new Error("Open Food Facts search is busy. Try again in a minute.");
    return (((await r.json()) as { products?: OffProduct[] }).products ?? []).map((o) => fromOff(o)).filter((p): p is Product => !!p);
  };
  // Their search sometimes says no for a moment: try each search twice, and accept whichever half worked.
  const tryTwice = async (sa: boolean) => { try { return await go(sa); } catch { await new Promise((r) => setTimeout(r, 1200)); return go(sa); } };
  const key = norm(q), hit = searchCache.get(key);
  if (hit && hit.at > Date.now() - 6 * 3600e3) return hit.list;
  let out: Product[] = [], failed = 0;
  try { out = await tryTwice(true); } catch { failed++; }
  if (out.length < 4) { try { out = [...out, ...(await tryTwice(false))]; } catch { failed++; } }
  if (!out.length && failed) throw new Error("Open Food Facts search is busy. Try again in a minute.");
  const seen = new Set<string>();
  const list = out.filter((p) => { const k = p.barcode || productKey(p); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 10);
  if (searchCache.size > 500) searchCache.clear();
  searchCache.set(key, { at: Date.now(), list });
  return list;
}
const searchCache = new Map<string, { at: number; list: Product[] }>();
/** For tests. */
export const clearSearchCache = () => searchCache.clear();
