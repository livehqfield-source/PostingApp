// Find clients: a Sellbird-style outreach pipeline that runs on Cloudflare's free plan.
// 1. Find: local businesses near a South African town, from OpenStreetMap (free, no account). Only ones
//    that list a website or an email address, and no chains (they have their own marketing teams).
// 2. Check: a timer runs the free page checker on each one's website (a few a run), and takes the email
//    address the business publishes on its own website. Addresses are never guessed.
// 3. Write: one short email per business, from the check's results. No prices, no call requests,
//    mentions the monthly posting service, signed HQ Live, with a way to say no.
// 4. Nothing sends until the owner presses Send in Leads > Find clients. One email per business, never a
//    follow-up sequence (South Africa's POPIA allows one approach for consent), and never to anyone
//    who said no, already got one, or already sent an enquiry.
import { all, get, logActivity, newId, now, run, tx, type Stmt } from "./db.js";
import { fixes, type Rating } from "./leadRating.js";

export const DAILY_CAP = 20;

/** Towns, as [label, latitude, longitude]. */
export const TOWNS: [string, number, number][] = [
  ["Johannesburg", -26.2041, 28.0473], ["Sandton", -26.1076, 28.0567], ["Randburg", -26.0936, 28.0064], ["Roodepoort", -26.1625, 27.8725],
  ["Midrand", -25.9992, 28.1262], ["Soweto", -26.2485, 27.854], ["Kempton Park", -26.0956, 28.229], ["Benoni", -26.1885, 28.3207],
  ["Boksburg", -26.2125, 28.2595], ["Germiston", -26.2309, 28.1677], ["Krugersdorp", -26.0855, 27.7748], ["Vereeniging", -26.6731, 27.9261],
  ["Pretoria", -25.7479, 28.2293], ["Centurion", -25.8603, 28.1894], ["Cape Town", -33.9249, 18.4241], ["Bellville", -33.9022, 18.6292],
  ["Stellenbosch", -33.9321, 18.8602], ["Paarl", -33.7342, 18.9621], ["Somerset West", -34.0757, 18.8433], ["Hermanus", -34.4187, 19.2345],
  ["Durban", -29.8587, 31.0218], ["Umhlanga", -29.7256, 31.0849], ["Ballito", -29.539, 31.2144], ["Pietermaritzburg", -29.6006, 30.3794],
  ["Gqeberha", -33.9608, 25.6022], ["East London", -33.0153, 27.9116], ["George", -33.963, 22.4617], ["Knysna", -34.0363, 23.0471],
  ["Bloemfontein", -29.0852, 26.1596], ["Kimberley", -28.7282, 24.7499], ["Polokwane", -23.9045, 29.4689], ["Mbombela", -25.4753, 30.9694],
  ["eMalahleni", -25.8713, 29.2332], ["Rustenburg", -25.6676, 27.2421], ["Potchefstroom", -26.7145, 27.097],
];

/** Kinds of business, as id: [label (plural), OpenStreetMap tag key, value]. */
export const KINDS: Record<string, [string, string, string]> = {
  hair: ["hair salons", "shop", "hairdresser"], beauty: ["beauty salons", "shop", "beauty"], restaurant: ["restaurants", "amenity", "restaurant"],
  cafe: ["coffee shops", "amenity", "cafe"], gym: ["gyms", "leisure", "fitness_centre"], dentist: ["dentists", "amenity", "dentist"],
  vet: ["vets", "amenity", "veterinary"], physio: ["physiotherapists", "healthcare", "physiotherapist"], estate: ["estate agents", "office", "estate_agent"],
  guesthouse: ["guesthouses", "tourism", "guest_house"], cars: ["car dealers", "shop", "car"], carrepair: ["car repair shops", "shop", "car_repair"],
  clothes: ["clothing shops", "shop", "clothes"], florist: ["florists", "shop", "florist"], bakery: ["bakeries", "shop", "bakery"],
  furniture: ["furniture shops", "shop", "furniture"], lawyer: ["law firms", "office", "lawyer"], accountant: ["accountants", "office", "accountant"],
};

const ALL: [string, string, string] = ["local businesses", "", ""];
/** Which of KINDS a found place is. */
const kindOf = (t: Record<string, string>) => Object.entries(KINDS).find(([, [, k, v]]) => t[k] === v)?.[0];

export interface ProspectRow {
  id: string; workspace_id: string; osm_id: string; name: string; kind: string; town: string; area: string; website: string; email: string;
  phone: string; status: string; overall: number | null; rating: string | null; subject: string; body: string; error: string | null;
  created_at: string; checked_at: string | null; sent_at: string | null;
}

const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter"];
const firstOf = (t: Record<string, string>, keys: string[]) => keys.map((k) => (t[k] || "").split(";")[0].trim()).find(Boolean) || "";
const domainOf = (u: string) => { try { return new URL(/^https?:/i.test(u) ? u : "https://" + u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };
const FREE_MAIL = /@(gmail|yahoo|outlook|hotmail|live|icloud|webmail|mweb|telkomsa|vodamail|absamail|iafrica)\./i;

/** Finds businesses of one kind around a town and adds the new ones. Returns how many were found and added. */
export async function findProspects(workspaceId: string, townName: string, kindId: string, radiusKm: number) {
  const town = TOWNS.find((t) => t[0] === townName), kind = kindId === "all" ? ALL : KINDS[kindId];
  if (!town || !kind) throw new Error("Pick a town and a kind of business.");
  const r = Math.round(Math.min(Math.max(radiusKm, 2), 20) * 1000);
  // Every kind at once: one search a tag key, with the values as a list.
  const byKey = new Map<string, string[]>();
  for (const [, k, v] of kindId === "all" ? Object.values(KINDS) : [kind]) byKey.set(k, [...(byKey.get(k) ?? []), v]);
  const parts = [...byKey].map(([k, vs]) => `nwr["${k}"~"^(${vs.join("|")})$"](around:${r},${town[1]},${town[2]});`).join("");
  const q = `[out:json][timeout:40];(${parts});out tags 800;`;
  let data: { elements?: { type: string; id: number; tags?: Record<string, string> }[] } | null = null, last = "";
  // The free servers are often busy: two rounds over all three.
  for (const url of [...OVERPASS, ...OVERPASS]) {
    try {
      const res = await fetch(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "HQ Live lead finder" }, body: "data=" + encodeURIComponent(q), signal: AbortSignal.timeout(30_000) });
      const text = await res.text();
      try { if (res.ok) { data = JSON.parse(text); break; } } catch { /* an error page */ }
      last += (last ? " | " : "") + `${new URL(url).hostname} answered ${res.status}: ${text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160)}`;
    } catch (e) { last += (last ? " | " : "") + `${new URL(url).hostname}: ${(e as Error).message}`; }
  }
  if (!data) throw new Error(`Couldn't search OpenStreetMap right now (${last}). Try again in a minute.`);
  const rows: Stmt[] = [];
  let found = 0;
  // A website shared by two or more places is a chain or franchise.
  const sites = new Map<string, number>();
  for (const el of data.elements ?? []) { const d = domainOf(firstOf(el.tags ?? {}, ["website", "contact:website", "url"])); if (d) sites.set(d, (sites.get(d) ?? 0) + 1); }
  for (const el of data.elements ?? []) {
    const t = el.tags ?? {};
    if (!t.name || t.brand || t["brand:wikidata"]) continue; // no name, or a chain
    let website = firstOf(t, ["website", "contact:website", "url"]);
    if (!website && !firstOf(t, ["email", "contact:email"])) continue; // no way to write to them
    const kid = kindOf(t); if (!kid) continue;
    if (website && ((sites.get(domainOf(website)) ?? 0) > 1 || /\/(stores?|branch(es)?|locations?|outlets?)\//i.test(website))) continue; // a chain
    found++;
    if (website && !/^https?:\/\//i.test(website)) website = "https://" + website;
    if (/facebook\.com|instagram\.com/i.test(website)) website = ""; // a social page, not a website
    const email = firstOf(t, ["email", "contact:email"]).toLowerCase();
    rows.push(["INSERT INTO prospects (id, workspace_id, osm_id, name, kind, town, area, website, email, phone, status, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,'new',?) ON CONFLICT(workspace_id, osm_id) DO NOTHING",
      newId("pr"), workspaceId, `${el.type}/${el.id}`, t.name.slice(0, 120), kid, town[0], (t["addr:suburb"] || t["addr:city"] || "").slice(0, 80),
      website.slice(0, 300), /^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(email) ? email : "", firstOf(t, ["phone", "contact:phone", "contact:mobile"]).slice(0, 40), now()]);
  }
  const before = (await get<{ n: number }>("SELECT COUNT(*) AS n FROM prospects WHERE workspace_id=?", workspaceId))!.n;
  if (rows.length) await tx(rows);
  const added = (await get<{ n: number }>("SELECT COUNT(*) AS n FROM prospects WHERE workspace_id=?", workspaceId))!.n - before;
  if (added) await logActivity(workspaceId, `Find clients: ${added} new ${kind[0]} near ${town[0]}`);
  return { found, added };
}

/** Picks the address to write to: one on the business's own domain, then any other published address. */
function pickEmail(found: string[], website: string) {
  const d = domainOf(website);
  const list = [...new Set(found.map((e) => e.toLowerCase()))].filter((e) => !/^(no-?reply|donotreply|privacy|abuse|webmaster|postmaster)@/.test(e));
  return list.find((e) => d && e.endsWith("@" + d)) || list.find((e) => !FREE_MAIL.test(e)) || list[0] || "";
}

/** The email for one business, from its check. Plain text; the owner can edit it before sending. */
export function draftEmail(p: Pick<ProspectRow, "name" | "kind" | "town" | "area">, rating: Rating | null, siteUrl: string, unreadable = false) {
  const kind = KINDS[p.kind]?.[0] ?? "businesses", where = !p.area ? p.town : p.area.includes(p.town) ? p.area : `${p.area}, ${p.town}`;
  const close = [
    `If you'd like the full report, or to hear how this would work for ${p.name}, just reply to this email.`, "",
    "Kind regards,", "HQ Live", siteUrl, "",
    "This is a once-off email. If you'd rather not hear from us, reply \"no thanks\" and we won't contact you again.",
  ];
  if (unreadable) { // the check couldn't read the website properly, so the email makes no claims about it
    return {
      subject: `${p.name}: more customers from your social pages`,
      body: [`Hi ${p.name} team,`, "",
        `I came across ${p.name} while looking at ${kind} in ${where}.`, "",
        "HQ Live helps local businesses stay visible online. Our monthly posting service plans, writes and posts on your social pages every week, so they stay active and bring in customers while you run the business.", "",
        `We also do a free check of your website and social pages, with a list of quick fixes. If you'd like yours, or to hear how the posting service would work for ${p.name}, just reply to this email.`, "",
        ...close.slice(2)].join("\n"),
    };
  }
  if (!rating) {
    return {
      subject: `${p.name}: customers can't find a website`,
      body: [`Hi ${p.name} team,`, "",
        `I came across ${p.name} while looking at ${kind} in ${where}, and couldn't find a website for the business. When people search online, they mostly find the places that have one.`, "",
        "HQ Live builds simple, fast websites for local businesses, and our monthly posting service keeps your social pages active every week, so new customers find you while you run the business.", "",
        ...close].join("\n"),
    };
  }
  const fx = fixes(rating, true).slice(0, 3).map((f) => f.trim().replace(/[.!]?$/, "."));
  return {
    subject: `${p.name}: your online presence scored ${rating.overall}/5`,
    body: [`Hi ${p.name} team,`, "",
      `I came across ${p.name} while looking at ${kind} in ${where}, and ran our free online presence check on your business. It scored ${rating.overall} out of 5 (${rating.verdict.toLowerCase()}).`, "",
      ...(fx.length ? ["What stood out:", ...fx.map((f, i) => `${i + 1}. ${f}`), ""] : []),
      `${fx.length ? "These are quick wins. HQ Live helps local businesses with exactly this" : "HQ Live helps local businesses get more out of their social pages"}: our monthly posting service plans, writes and posts on your social pages every week, so they stay active and bring in customers.`, "",
      ...close].join("\n"),
  };
}

type Rate = (input: { name: string; website?: string }) => Promise<unknown>;

/** Checks the next few new businesses: rates the website, finds the published email, writes the draft. */
export async function checkProspects(rate: Rate, n: number, siteUrl: string) {
  // Picked up but never finished (the run was stopped): try again after 10 minutes.
  await run("UPDATE prospects SET status='new' WHERE status='checking' AND checked_at < ?", new Date(Date.now() - 10 * 60_000).toISOString());
  const next = await all<ProspectRow>("SELECT * FROM prospects WHERE status='new' ORDER BY created_at LIMIT ?", n);
  for (const p of next) {
    const claimed = await run("UPDATE prospects SET status='checking', checked_at=? WHERE id=? AND status='new'", now(), p.id);
    if (!claimed.changes) continue;
    let rating: Rating | null = null, emails: string[] = p.email ? [p.email] : [], error: string | null = null;
    if (p.website) {
      try {
        const r = await Promise.race([rate({ name: p.name, website: p.website }) as Promise<Rating & { emails?: string[] }>,
          new Promise<never>((_, no) => setTimeout(() => no(new Error("the website took too long")), 45_000))]);
        rating = r;
        emails = [...(r.emails ?? []), ...emails];
        if (r.website && r.website.checks.length === 1 && !r.website.checks[0].ok) error = "The check couldn't load the website.";
        // A page with no title, no phone layout and no contact details is almost always one built by scripts
        // that the check can't read, not a bad website: don't quote its score.
        else if (r.website && ["Mobile friendly", "Has a page title", "Shows contact details"].every((l) => r.website!.checks.some((c) => c.label === l && !c.ok))) error = "The check couldn't read this website properly.";
      } catch (e) { error = (e as Error).message; }
    }
    const email = pickEmail(emails, p.website);
    let status: string, draft = { subject: "", body: "" };
    if (!email) status = "no_email";
    else if (rating && rating.overall >= 4.2) status = "strong"; // already doing well: not who we're looking for
    else { status = "ready"; draft = draftEmail(p, error ? null : rating, siteUrl, !!(error && p.website)); }
    if (error && p.website) rating = null; // its numbers aren't reliable
    await run("UPDATE prospects SET status=?, email=?, overall=?, rating=?, subject=?, body=?, error=?, checked_at=? WHERE id=?",
      status, email, rating?.overall ?? null, rating ? JSON.stringify(rating) : null, draft.subject, draft.body, error, now(), p.id);
  }
  return next.length;
}

/** Why this address mustn't be emailed, or null when it's fine. */
export async function blocked(workspaceId: string, p: ProspectRow): Promise<string | null> {
  const d = p.email.split("@")[1] || "", site = domainOf(p.website);
  const done = await get<{ name: string; status: string }>(
    `SELECT name, status FROM prospects WHERE workspace_id=? AND id<>? AND status IN ('sent','replied','won','not_interested','optout')
     AND (email=? ${FREE_MAIL.test(p.email) ? "" : "OR email LIKE ?"} ${site ? "OR website LIKE ?" : ""}) LIMIT 1`,
    workspaceId, p.id, p.email, ...(FREE_MAIL.test(p.email) ? [] : ["%@" + d]), ...(site ? ["%" + site + "%"] : []));
  if (done) return done.status === "optout" ? `${done.name} asked not to be contacted, and shares this address.` : `${done.name} at the same address was already emailed.`;
  const lead = await get<{ name: string }>("SELECT name FROM leads WHERE workspace_id=? AND lower(email)=? LIMIT 1", workspaceId, p.email);
  if (lead) return `${lead.name} already sent you an enquiry from this address. Reply from Enquiries instead.`;
  return null;
}

export async function sentToday(workspaceId: string) {
  const start = new Date(); start.setUTCHours(0, 0, 0, 0);
  return (await get<{ n: number }>("SELECT COUNT(*) AS n FROM prospects WHERE workspace_id=? AND sent_at >= ?", workspaceId, start.toISOString()))!.n;
}

/** The email as simple HTML: paragraphs, line breaks and clickable links. */
export function textToHtml(text: string) {
  const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
  return `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#14161A;max-width:600px">${text.trim().split(/\n{2,}/)
    .map((para) => `<p>${esc(para).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}">${u}</a>`).replace(/\n/g, "<br>")}</p>`).join("")}</div>`;
}
