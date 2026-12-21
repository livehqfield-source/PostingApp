// Makes sample social media posts (1080x1350 PNG) for a business, as a free sample for outreach
// and for paying Post Pack clients.
// Usage: node tools/postpack.mjs input.json outDir
// input.json: [{ slug, name, niche, city, contact?, accent?, sample?: true }]
// niche: hair | barber | beauty | nails | fitness | food | cleaning | trades | general
// Text is written so it makes no claims about the business (no prices, awards or offers it didn't make).
import { createRequire } from "node:module";
import { readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright"); // the globally installed Playwright

const THEMES = {
  hair:     { bg: "#2b1d22", fg: "#fbf3f1", acc: "#d98ba0", font: "'Playfair Display', Georgia, serif" },
  barber:   { bg: "#14110f", fg: "#f3ede4", acc: "#c9a227", font: "Oswald, Impact, sans-serif" },
  beauty:   { bg: "#2a1f2d", fg: "#fbf5f8", acc: "#c98bb9", font: "'Playfair Display', Georgia, serif" },
  nails:    { bg: "#3a1530", fg: "#fff4fa", acc: "#ff7eb6", font: "'Playfair Display', Georgia, serif" },
  fitness:  { bg: "#0e1116", fg: "#eef2f6", acc: "#e4572e", font: "'Archivo Black', Impact, sans-serif" },
  food:     { bg: "#1d1a16", fg: "#f7f1e6", acc: "#e0a64a", font: "'Playfair Display', Georgia, serif" },
  cleaning: { bg: "#0f2a3a", fg: "#f1f8fb", acc: "#4cc3d9", font: "'Archivo Black', Impact, sans-serif" },
  trades:   { bg: "#1b1f24", fg: "#f4f4f2", acc: "#f2b632", font: "'Archivo Black', Impact, sans-serif" },
  general:  { bg: "#151a2e", fg: "#f3f4fa", acc: "#6c8cff", font: "'Archivo Black', Impact, sans-serif" },
};

const COPY = {
  hair: [
    { kick: "New year, new hair", head: "Start the year with a fresh look", sub: "January slots are open. Book yours before they fill up." },
    { kick: "Hair tip", head: "Heat protection, every time", sub: "A heat protectant before blow-drying or straightening keeps your colour brighter and your ends healthier." },
    { kick: "Book in 30 seconds", head: "Cuts · Colour · Styling", sub: "Message us to book your next appointment." },
  ],
  barber: [
    { kick: "New year, fresh cut", head: "Walk into the new year sharp", sub: "January chairs are filling up. Book your cut today." },
    { kick: "Barber tip", head: "Fade looking fuzzy?", sub: "A clean-up every 2–3 weeks keeps a fade crisp. Book your touch-up before it grows out." },
    { kick: "Book your chair", head: "Cuts · Fades · Beards", sub: "Message us to lock in your time." },
  ],
  beauty: [
    { kick: "New year glow", head: "Treat yourself to a fresh start", sub: "January bookings are open. Message us for your slot." },
    { kick: "Skin tip", head: "SPF is the best anti-ageing step", sub: "Wear sunscreen every day, even when it's cloudy. Your skin will thank you." },
    { kick: "Your time to relax", head: "Facials · Brows · Lashes", sub: "Message us to book your treatment." },
  ],
  nails: [
    { kick: "New year nails", head: "Start the year polished", sub: "January bookings are open. Grab your slot early." },
    { kick: "Nail tip", head: "Make your manicure last", sub: "Cuticle oil every night and gloves for washing up help your nails stay perfect for longer." },
    { kick: "Book your set", head: "Gel · Acrylic · Nail art", sub: "Message us to book your next set." },
  ],
  fitness: [
    { kick: "New year, stronger you", head: "Your goals start in January", sub: "Ready to start? Message us and we'll help you get going." },
    { kick: "Training tip", head: "Consistency beats intensity", sub: "Three steady sessions a week will take you further than one hard week and a month off." },
    { kick: "Start today", head: "Train with people who care", sub: "Message us to book your first session." },
  ],
  food: [
    { kick: "Cheers to the new year", head: "Your new favourite table", sub: "Book a table or pop in. We'd love to see you." },
    { kick: "Did you know?", head: "Booking ahead saves the wait", sub: "Weekends get busy. Message us to reserve your table." },
    { kick: "Come hungry", head: "Fresh food, good company", sub: "Message us to book your table." },
  ],
  cleaning: [
    { kick: "New year, clean slate", head: "Start the year spotless", sub: "Book your January clean and walk into a fresh home." },
    { kick: "Cleaning tip", head: "Top to bottom, always", sub: "Dust high surfaces first and do floors last, so dust doesn't land on what you've already cleaned." },
    { kick: "Free up your weekend", head: "Homes · Offices · Deep cleans", sub: "Message us for a quote." },
  ],
  trades: [
    { kick: "New year, sorted", head: "Get those jobs done in January", sub: "Message us now to book your job in early." },
    { kick: "Pro tip", head: "Small problems get expensive", sub: "Fixing a small leak or fault early costs far less than repairing the damage later." },
    { kick: "Reliable and on time", head: "Quotes · Repairs · Installs", sub: "Message us for a quote." },
  ],
  general: [
    { kick: "Happy new year", head: "Thank you for an amazing year", sub: "We can't wait to see you in the new year." },
    { kick: "Good to know", head: "We're here to help", sub: "Questions? Send us a message any time and we'll get back to you." },
    { kick: "Get in touch", head: "Let's make this year great", sub: "Message us to get started." },
  ],
};

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function page(b, c, i) {
  const t = { ...THEMES[b.niche] || THEMES.general };
  if (b.accent) t.acc = b.accent;
  const layouts = [
    // 1: big headline, accent band
    `<div class="p one"><div class="kick">${esc(c.kick)}</div><h1>${esc(c.head)}</h1><p>${esc(c.sub)}</p><div class="band"></div></div>`,
    // 2: tip card
    `<div class="p two"><div class="card"><div class="kick">${esc(c.kick)}</div><h1>${esc(c.head)}</h1><p>${esc(c.sub)}</p></div></div>`,
    // 3: split with big accent block
    `<div class="p three"><div class="blk"><h1>${esc(c.head).split(' · ').join('<br>')}</h1></div><div class="kick">${esc(c.kick)}</div><p>${esc(c.sub)}</p></div>`,
  ];
  return `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@600;700&family=Oswald:wght@500;700&family=Archivo+Black&family=Inter:wght@400;600;700&display=swap" rel="stylesheet">
<style>
*{box-sizing:border-box;margin:0}body{width:1080px;height:1350px;overflow:hidden;background:${t.bg};color:${t.fg};font-family:Inter,system-ui,sans-serif}
.p{position:absolute;inset:0;padding:110px 96px 0}
h1{font-family:${t.font};font-size:112px;line-height:1.02;letter-spacing:-.5px;margin:28px 0 36px}
p{font-size:42px;line-height:1.4;opacity:.92;max-width:860px}
.kick{display:inline-block;font-weight:700;font-size:30px;letter-spacing:3px;text-transform:uppercase;color:${t.bg};background:${t.acc};padding:12px 22px;border-radius:999px}
.one{padding-top:230px}.one h1{font-size:128px}.one .band{position:absolute;left:0;right:0;bottom:250px;height:16px;background:${t.acc}}
.two{display:flex;align-items:center;justify-content:center;padding:96px}
.two .card{background:${t.fg};color:${t.bg};border-radius:48px;padding:80px 72px;box-shadow:0 30px 80px rgba(0,0,0,.35)}
.two h1{font-size:96px}.two .kick{background:${t.acc}}
.three{padding:0}.three .blk{background:${t.acc};color:${t.bg};padding:150px 96px 90px;min-height:640px;display:flex;align-items:flex-end}
.three h1{margin:0}.three .kick{margin:70px 96px 0;background:${t.fg};color:${t.bg}}.three p{margin:34px 96px 0}
.foot{position:absolute;left:96px;right:96px;bottom:84px;display:flex;justify-content:space-between;align-items:flex-end;gap:30px}
.name{font-family:${t.font};font-size:52px;line-height:1.1}.where{font-size:28px;opacity:.75;margin-top:8px}
.contact{font-size:30px;font-weight:600;text-align:right;color:${t.acc}}
.two~.foot .name{color:${t.fg}}
.wm{position:absolute;top:34px;right:40px;font-size:22px;letter-spacing:1px;opacity:.6;mix-blend-mode:difference;color:#fff}
</style></head><body>${layouts[i]}
<div class="foot"><div><div class="name">${esc(b.name)}</div>${b.city ? `<div class="where">${esc(b.city)}</div>` : ""}</div>${b.contact ? `<div class="contact">${esc(b.contact)}</div>` : ""}</div>
${b.sample !== false ? `<div class="wm">Sample design by HQ Live</div>` : ""}
</body></html>`;
}

const [, , input, outDir] = process.argv;
const list = JSON.parse(readFileSync(input, "utf8"));
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 });
const pg = await ctx.newPage();
for (const b of list) {
  const dir = join(outDir, b.slug);
  mkdirSync(dir, { recursive: true });
  const copy = COPY[b.niche] || COPY.general;
  for (let i = 0; i < 3; i++) {
    await pg.setContent(page(b, copy[i], i), { waitUntil: "networkidle" }).catch(() => {});
    await pg.evaluate(() => document.fonts.ready);
    await pg.screenshot({ path: join(dir, `post-${i + 1}.png`), type: "png" });
  }
  console.log("made", b.slug);
}
await browser.close();
