// Rates the website and social links someone puts in an enquiry, for the two enquiry emails:
// the owner's (every check and what to improve) and the client's (their scores and top fixes).

export type Links = { website?: string; facebook?: string; instagram?: string; tiktok?: string };
type Check = { label: string; ok: boolean; tip: string };
type Social = { platform: string; label: string; found: boolean; score: number; verified: boolean; details: string[] };
export type Rating = { overall: number; verdict: string; website: { score: number; url: string; checks: Check[] } | null; socials: Social[] };

const SKIP = /(^|\.)(google\.|goo\.gl|wa\.me|whatsapp\.com|youtube\.com|youtu\.be|linkedin\.com|twitter\.com|x\.com|pinterest\.|onrender\.com|livehq)/i;

/** Pulls the website, Facebook, Instagram and TikTok links out of free text. */
export function findLinks(text: string): Links {
  const out: Links = {};
  const found = [...text.matchAll(/\b(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s<>"')]*)?/gi)]
    .filter((m) => !/[@\w.-]/.test(text[m.index! - 1] || " ")).map((m) => m[0]); // not the domain of an email address
  for (let raw of found) {
    raw = raw.replace(/[.,;:!?]+$/, "");
    if (/@/.test(raw) || /^\d+(\.\d+)+$/.test(raw)) continue;
    const url = /^https?:\/\//i.test(raw) ? raw : "https://" + raw;
    let host: string;
    try { host = new URL(url).hostname.toLowerCase(); } catch { continue; }
    if (/(^|\.)(facebook\.com|fb\.com|fb\.me)$/.test(host)) out.facebook ??= url;
    else if (/(^|\.)instagram\.com$/.test(host)) out.instagram ??= url;
    else if (/(^|\.)tiktok\.com$/.test(host)) out.tiktok ??= url;
    else if (!SKIP.test(host) && /\.[a-z]{2,}$/.test(host) && !/\.(png|jpe?g|gif|pdf)$/i.test(url)) out.website ??= url;
  }
  return out;
}

/** Rates the links, or returns null when there are none or the check fails. Never throws. */
export async function rateLinks(name: string, links: Links, rate: (input: { name: string } & Links) => Promise<unknown>, ms = 60_000): Promise<{ rating: Rating | null; error?: string }> {
  if (!links.website && !links.facebook && !links.instagram && !links.tiktok) return { rating: null };
  try {
    const rating = await Promise.race([
      rate({ name, ...links }) as Promise<Rating>,
      new Promise<never>((_, no) => setTimeout(() => no(new Error("the check took too long")), ms)),
    ]);
    return { rating };
  } catch (e) {
    return { rating: null, error: (e as Error).message };
  }
}

/** What to improve, most important first. */
export function fixes(r: Rating, forClient = false): string[] {
  const list: string[] = [];
  if (r.website) r.website.checks.filter((c) => !c.ok).forEach((c) => list.push(c.tip));
  else list.push("No website: people who search for the business can't find much. A simple one-page site would fix this.");
  for (const s of r.socials) {
    if (!s.found) list.push(`No ${s.label} account found: set one up and post regularly.`);
    else if (!s.verified) { if (!forClient) list.push(`${s.label}: the numbers are hidden from automatic checks, so check the page by hand (followers, last post) before replying.`); }
    else if (s.score <= 2) list.push(`${s.label} looks inactive or has a small following: post 3 to 4 times a week.`);
    else if (s.score === 3) list.push(`${s.label} is OK but could grow: post more often and keep it up to date.`);
  }
  return list;
}

const tone = (n: number) => (n >= 4 ? "#15803D" : n >= 3 ? "#B45309" : "#B91C1C");
const esc = (s: string) => String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

/** One row a platform: name, score, and what the check saw. */
export function scoreRows(r: Rating, links: Links) {
  const rows: { label: string; score: number; url: string; detail: string }[] = [];
  rows.push(r.website
    ? { label: "Website", score: r.website.score, url: r.website.url, detail: `${r.website.checks.filter((c) => c.ok).length} of ${r.website.checks.length} checks passed` }
    : { label: "Website", score: 1, url: "", detail: links.website ? "Couldn't load the website" : "No website given" });
  const given: Record<string, string | undefined> = { facebook: links.facebook, instagram: links.instagram, tiktok: links.tiktok };
  for (const s of r.socials) rows.push({ label: s.label, score: s.score, url: given[s.platform] || "", detail: s.found ? s.details.join(" · ") : "No account found" });
  return rows;
}

export function ratingHtml(r: Rating, links: Links, opts: { allChecks: boolean; fixCount: number }) {
  const rows = scoreRows(r, links);
  const fx = fixes(r, !opts.allChecks).slice(0, opts.fixCount);
  const td = "padding:8px 10px;border-bottom:1px solid #E5E7EB;vertical-align:top";
  return `<div style="background:#F6F7F4;border-radius:12px;padding:16px 18px;margin:16px 0">
<p style="margin:0 0 6px;font-size:13px;color:#555">Online presence rating</p>
<p style="margin:0 0 12px"><b style="font-size:30px;color:${tone(r.overall)}">${r.overall}/5</b> &nbsp;<span>${esc(r.verdict)}</span></p>
<table style="border-collapse:collapse;width:100%;font-size:14px;background:#fff;border-radius:8px">
${rows.map((x) => `<tr><td style="${td}"><b>${esc(x.label)}</b>${x.url ? `<br><a href="${esc(x.url)}" style="color:#555;font-size:12px;word-break:break-all">${esc(x.url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 60))}</a>` : ""}</td><td style="${td};white-space:nowrap"><b style="color:${tone(x.score)}">${x.score}/5</b></td><td style="${td};color:#444">${esc(x.detail)}</td></tr>`).join("\n")}
</table>
${opts.allChecks && r.website ? `<p style="margin:14px 0 6px"><b>Website checks</b></p><ul style="margin:0;padding-left:18px;font-size:14px">${r.website.checks.map((c) => `<li>${c.ok ? "✅" : "❌"} ${esc(c.label)}${c.ok ? "" : ` <span style="color:#B91C1C">(${esc(c.tip)})</span>`}</li>`).join("")}</ul>` : ""}
${fx.length ? `<p style="margin:14px 0 6px"><b>${opts.allChecks ? "What we must improve" : "What to fix first"}</b></p><ol style="margin:0;padding-left:20px;font-size:14px">${fx.map((t) => `<li style="margin:3px 0">${esc(t)}</li>`).join("")}</ol>` : `<p style="margin:14px 0 0">Everything we can check automatically looks good.</p>`}
</div>`;
}

export function ratingText(r: Rating, links: Links, opts: { allChecks: boolean; fixCount: number }) {
  const lines = [`Online presence rating: ${r.overall}/5 (${r.verdict})`, ""];
  for (const x of scoreRows(r, links)) lines.push(`${x.label}: ${x.score}/5 - ${x.detail}${x.url ? " (" + x.url + ")" : ""}`);
  if (opts.allChecks && r.website) { lines.push("", "Website checks:"); r.website.checks.forEach((c) => lines.push(`${c.ok ? "[ok]" : "[x] "} ${c.label}${c.ok ? "" : " - " + c.tip}`)); }
  const fx = fixes(r, !opts.allChecks).slice(0, opts.fixCount);
  if (fx.length) { lines.push("", opts.allChecks ? "What we must improve:" : "What to fix first:"); fx.forEach((t, i) => lines.push(`${i + 1}. ${t}`)); }
  return lines.join("\n");
}

/** The email to the person who sent the enquiry. No prices, no calls; signed HQ Live. */
export function clientEmail(name: string, business: string, links: Links, rating: Rating | null) {
  const first = esc(name.split(/\s+/)[0] || name);
  const biz = business || name;
  const intro = rating
    ? `Thanks for asking HQ Live for a free page check. Here is a quick automatic rating of ${biz}'s online presence, from 1 (needs work) to 5 (great):`
    : `Thanks for asking HQ Live for a free page check. We've got your message.`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#14161A;max-width:600px">
<p>Hi ${first},</p>
<p>${esc(intro)}</p>
${rating ? ratingHtml(rating, links, { allChecks: false, fixCount: 3 }) : ""}
<p>${rating ? "Social media sites hide some details from automatic checks, so we'll also look at your pages by hand. " : ""}We'll reply within one working day with your full list of fixes and how we can help, including keeping your pages active with our monthly posting service.</p>
<p>If you'd like to add anything, just reply to this email.</p>
<p>Kind regards,<br><b>HQ Live</b></p>
</div>`;
  const text = `Hi ${name.split(/\s+/)[0] || name},\n\n${intro}\n\n${rating ? ratingText(rating, links, { allChecks: false, fixCount: 3 }) + "\n\n" : ""}We'll reply within one working day with your full list of fixes and how we can help, including keeping your pages active with our monthly posting service.\n\nIf you'd like to add anything, just reply to this email.\n\nKind regards,\nHQ Live`;
  return { subject: rating ? `Your free page check: ${biz} scored ${rating.overall}/5` : "We've got your request - HQ Live", html, text };
}
