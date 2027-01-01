// Builds the agency website's pages into public/. Run with: npm run site
// Every page shares the header, footer, logos, public/site.css and public/site.js.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { GUIDES } from "./guides.mjs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const NAME = "HQ Live";
// How people reach you.
const FACEBOOK = "https://www.facebook.com/hqlive.agency", YOUTUBE = "https://www.youtube.com/@hqlive.agency";
// Prices are in rand. PayPal can't charge rand, so a PayPal button charges the same amount in euros
// at EUR_ZAR (update it when the rate moves: about 18.95 rand per euro on 21 Dec 2026).
const PAYPAL = "https://paypal.me/xxraichuxxza";
const EUR_ZAR = 18.95;
const toEur = (rand) => (rand / EUR_ZAR).toFixed(2);
const rands = (n) => "R" + n.toLocaleString("en-ZA").replace(/\s/g, ",");
const ppBtn = (rand, label = `Pay ${rands(rand)} with PayPal`, cls = "btn") => `<a class="${cls}" href="${PAYPAL}/${toEur(rand)}EUR" target="_blank" rel="noopener" title="PayPal charges this in euros: €${toEur(rand)}">${label}</a>`;
const PP_NOTE = `PayPal can't charge in rand, so it charges the same amount in euros at today's rate and your bank converts it back.`;
const WHATSAPP = "27674072899", WHATSAPP_SHOW = "067 407 2899", EMAIL = "livehqfield@gmail.com";
const waLink = (msg = `Hi ${NAME}, I'd like to know more about your services.`) => `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(msg)}`;
const WA_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2zm0 18.15c-1.48 0-2.93-.4-4.2-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.2 8.2 0 01-1.26-4.38c0-4.54 3.7-8.24 8.25-8.24 4.54 0 8.24 3.7 8.24 8.24 0 4.55-3.7 8.24-8.24 8.24zm4.52-6.16c-.25-.12-1.47-.72-1.69-.81-.23-.08-.39-.12-.56.12-.16.25-.64.81-.78.97-.14.17-.29.19-.54.06-.25-.12-1.05-.39-1.99-1.23-.74-.66-1.23-1.47-1.38-1.72-.14-.25-.02-.38.11-.51.11-.11.25-.29.37-.43.12-.14.16-.25.25-.41.08-.17.04-.31-.02-.43-.06-.12-.56-1.34-.76-1.84-.2-.48-.41-.42-.56-.43h-.48c-.17 0-.43.06-.66.31-.22.25-.86.85-.86 2.07 0 1.22.89 2.4 1.01 2.56.12.17 1.75 2.67 4.23 3.74.59.26 1.05.41 1.41.52.59.19 1.13.16 1.56.1.48-.07 1.47-.6 1.67-1.18.21-.58.21-1.07.14-1.18-.06-.1-.22-.16-.47-.28z"/></svg>';

// The website's public address. Change it here when the domain name is connected.
const SITE_URL = process.env.SITE_URL || "https://livehq-j0ak.onrender.com";
const LOGOS = readFileSync(here("./logos.html"), "utf8");
// A version on the CSS and JS links, so browsers fetch the new files after every change
const ver = (f) => createHash("sha1").update(readFileSync(here(`../public/${f}`))).digest("hex").slice(0, 8);
const CSS_V = ver("site.css"), JS_V = ver("site.js");

const NAV = [
  ["/services", "Services"],
  ["/our-work", "Our work"],
  ["/packages", "Packages"],
  ["/how-we-work", "How we work"],
  ["/client-portal", "Client portal"],
  ["/post-packs", "Post Packs"],
  ["/free-post-maker", "Free post maker"],
  ["/qr-menu", "QR menu"],
  ["/review-card", "Review card"],
  ["/hub/#games", "Games"],
  ["/guides", "Guides"],
  ["/faq", "FAQ"],
  ["/contact", "Contact"],
];
// The header shows only these; the rest are in the phone menu and the footer.
const TOP = new Set(["/services", "/our-work", "/packages", "/how-we-work", "/hub/#games", "/contact"]);

// Example designs we built to show our work (public/work/<id>/). Not real clients: every page says so.
const WORK = [
  { id: "cafe", name: "Tsamma Coffee", trade: "Café", where: "Gardens, Cape Town", desc: "An espresso bar with its menu and prices, opening hours and a roastery section. Big photos, a Get directions button on every phone screen." },
  { id: "guesthouse", name: "Haasvlak", trade: "Guesthouse", where: "Cederberg, Western Cape", desc: "A four-room guesthouse with rooms and prices, how to get there, and a booking request form that comes straight to the owner." },
  { id: "salon", name: "Lumo Hair Studio", trade: "Hair and beauty salon", where: "Morningside, Durban", desc: "A hair, braids and nails studio with a clear price list, opening hours, directions and a one-tap Book an appointment button." },
];

const TICK = '<svg viewBox="0 0 24 24" fill="none" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>';
const ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
const logo = (id, cls = "lg") => `<svg class="${cls}" aria-hidden="true"><use href="#l-${id}"/></svg>`;
const ticks = (items) => items.map((t) => `<li>${TICK}${t}</li>`).join("");

const ICON = {
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  cam: '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="M16 10l6-3v10l-6-3"/>',
  ads: '<path d="M3 11l15-6v14L3 13z"/><path d="M7 13v5a2 2 0 004 0v-4"/>',
  chat: '<path d="M21 12a8 8 0 01-11.6 7.1L4 21l1.9-5.4A8 8 0 1121 12z"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  yt: '<rect x="2" y="5" width="20" height="14" rx="4"/><path d="M10 9l5 3-5 3z"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  check: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8 12l3 3 5-6"/>',
  bell: '<path d="M6 8a6 6 0 0112 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 004 0"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 018 0v3"/>',
  web: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M2 9h20M6 6.5h.01M9 6.5h.01"/>',
};
const icon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;

// The services. `value` must match the Contact form's checkboxes.
const SERVICES = [
  { id: "management", value: "Social media management", label: "Management", icon: "cal", title: "Social media management",
    short: "Your pages active, on brand and posting at the right times.",
    long: "We take your pages off your hands. Every month you get a content calendar built around your business, and we post it at the times your customers are online.",
    gets: ["Monthly content calendar", "Captions and hashtags written for you", "Scheduling and posting", "Profile and bio set-up", "Highlights and pinned posts kept current", "Posting at the best times"],
    for: "Businesses that know they should be posting but never find the time." },
  { id: "content", value: "Content creation", label: "Content", icon: "cam", title: "Content creation",
    short: "Photos, graphics and short videos in your brand, sized for each platform.",
    long: "We create photos, graphics and short videos that look like your brand and are made for the platform they go on.",
    gets: ["Branded graphics and carousels", "Reels, TikToks and Shorts", "Product and behind-the-scenes photos", "Video editing with captions", "Templates in your colours", "Your own photos and videos polished"],
    for: "Businesses whose pages look tired, or who have nothing to post." },
  { id: "ads", value: "Paid ads", label: "Ads", icon: "ads", title: "Paid ads",
    short: "Ads on Facebook, Instagram and TikTok, with a report on what each rand got you.",
    long: "We plan, build and run ads on Facebook, Instagram and TikTok. You set the budget; we find the right people, test what works and show you exactly what you got for it.",
    gets: ["Facebook and Instagram ads", "TikTok ads", "Audience targeting", "Ad design and copy", "Testing and weekly tweaks", "Clear results in your report"],
    for: "Businesses that want more enquiries, bookings or sales, quickly." },
  { id: "community", value: "Community management", label: "Replies", icon: "chat", title: "Community management",
    short: "We reply to comments and messages in your voice.",
    long: "We reply in your voice, pass on anything that needs you, and handle complaints calmly before they grow.",
    gets: ["Replies to comments in your voice", "Messages answered or passed on", "Negative comments handled carefully", "Spam hidden", "Questions you get often, answered fast", "Leads passed straight to you"],
    for: "Businesses whose comments and messages pile up unanswered." },
  { id: "strategy", value: "Strategy", label: "Strategy", icon: "chart", title: "Strategy and reporting",
    short: "A plan built around your goals, measured every month.",
    long: "Before we post anything, we learn your business, your customers and your competitors. Then we measure what works every month and adjust the plan.",
    gets: ["Audience and competitor research", "Which platforms to focus on", "Content themes and tone of voice", "Monthly report in plain language", "What's working and what's next", "Strategy check-ins"],
    for: "Businesses that post but don't see results." },
  { id: "youtube", value: "YouTube", label: "YouTube", icon: "yt", title: "YouTube channel growth",
    short: "Uploads, titles, thumbnails and comments handled every week.",
    long: "YouTube rewards channels that show up consistently. We handle uploads, titles, thumbnails and comments so every video has the best chance of being found.",
    gets: ["Uploads and scheduling", "Titles and descriptions that get found", "Thumbnails", "Shorts cut from long videos", "Comments tracked and answered", "Channel growth in your report"],
    for: "Creators and businesses with a channel, or planning one." },
];

// Websites are their own service, shown in their own section on the home page.
SERVICES.splice(0, 0, { id: "websites", value: "Website design", label: "Website", icon: "web", title: "Website design",
  short: "A fast, modern website that turns visitors into customers.",
  long: "Your website is where people go after they find you on social media. We design and build a website that looks great on every phone, loads fast, and makes it easy for customers to contact you, book or buy.",
  gets: ["Custom design in your brand", "Easy to use on phones", "Contact forms and WhatsApp buttons", "Set up to be found on Google", "Linked to your social media", "Domain, hosting and email help", "Updates and changes when you need them", "Online bookings or shop, if you need them"],
  for: "Businesses with no website, or one that's slow, old or hard to use on a phone." });
const SOCIAL = SERVICES.filter((x) => x.id !== "websites");

const NETS = [["ig", "Instagram"], ["fb", "Facebook"], ["tt", "TikTok"], ["yt", "YouTube"], ["li", "LinkedIn"], ["th", "Threads"]];

const FAQ = [
  ["Getting started", [
    ["How do we get started?", `Fill in the form on our Contact page, or WhatsApp us on ${WHATSAPP_SHOW}, and send us your page links. We'll look at your pages and send you, in writing, what we'd do and a clear quote.`],
    ["Is the free page check really free?", "Yes. There's no cost and no obligation. If we're not the right fit, we'll tell you."],
    ["What do you need from me?", "Access to your social media pages, and your logo and brand colours if you have them. We'll guide you through giving us access safely."],
    ["Which platforms do you manage?", "Instagram, Facebook, TikTok, YouTube, LinkedIn and Threads. We'll recommend the ones that fit your customers, rather than being everywhere for the sake of it. We also build websites."],
  ]],
  ["Websites", [
    ["Do you build websites?", "Yes. We design and build websites for businesses: quick to load, easy to use on a phone and set up to be found on Google, with contact forms and WhatsApp buttons."],
    ["Can I get a website without social media management?", "Yes. You can get a website on its own, add one to any package, or start with one and add the other later."],
    ["How long does a website take, and what does it cost?", "A one-page website is R1,500 once-off and live in 48 hours. If you need more pages, online bookings or a shop, tell us what you need and we'll send a quote and timeline in writing."],
    ["Can you help with my domain name and email?", "Yes. We can register your domain (like yourbusiness.co.za), set up hosting and business email, or work with what you already have."],
    ["Can I change my website later?", "Yes. Tell us what to change and we'll update it. If you'd like to make small changes yourself, we can set that up too."],
  ]],
  ["Content and posting", [
    ["Do I have to approve every post?", "You can. Every post waits on your client portal until you approve it or ask for changes. If you'd rather not check each one, tell us and we'll post on schedule."],
    ["Do you create the content, or do I send it?", "Both work. We can create photos, graphics and videos for you, use what you send us, or mix the two."],
    ["Will the posts sound like my business?", "Yes. We agree your tone of voice before we start, and you can ask for changes on any post before it goes out."],
    ["Who replies to comments?", "If replies are part of your package, we do, in your voice and from your own account. Anything that needs you, like a complaint or a big order, we pass straight on."],
  ]],
  ["Ads and results", [
    ["Do you run paid ads?", "Yes, on Facebook, Instagram and TikTok. You set the budget; we handle targeting, design, testing and reporting."],
    ["Is the ad budget included in the package?", "No. Your ad budget is paid directly to the platform, so every rand of it goes to your ads. Our fee covers running them."],
    ["How do I know it's working?", "You get a monthly report in plain language: what we posted, how your pages grew, what worked and what we'll do next. Your client portal also shows your numbers any time."],
  ]],
  ["Working together", [
    ["Can I see what you're doing?", "Yes. Your client portal shows your content calendar, what's waiting for your approval, new comments and how your pages are growing."],
    ["Do I keep my pages and content?", "Always. Your pages, followers and the content we make for you stay yours."],
    ["How do I get a price?", "A one-page website is a fixed R1,500 once-off and is live in 48 hours. For social media, every business is different, so we quote per business: fill in the Contact form, or click Get a quote on any package, and we'll send a clear monthly price."],
  ]],
];

// ---------- shared layout ----------
// Structured data so Google understands who HQ Live is (shown in search results and Maps panels)
const ORG = { "@type": "ProfessionalService", "@id": `${SITE_URL}/#org`, name: NAME, url: `${SITE_URL}/`, logo: `${SITE_URL}/hqlive-icon.svg`, image: `${SITE_URL}/og.png`,
  description: "Social media management, content creation, paid ads and website design for businesses.", telephone: "+27674072899", email: EMAIL,
  areaServed: { "@type": "Country", name: "South Africa" }, sameAs: [FACEBOOK, YOUTUBE], priceRange: "R1 000 – R15 000 per month", currenciesAccepted: "ZAR",
  knowsAbout: ["Social media management", "Content creation", "Facebook ads", "Instagram ads", "TikTok ads", "Website design", "Community management"] };
const ld = (o) => `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", ...o }).replace(/</g, "\\u003c")}</script>`;

function layout({ path, title, desc, body, schema = [], image = `${SITE_URL}/og.png` }) {
  const nav = NAV.map(([href, label]) => `<a href="${href}"${href === path ? ' aria-current="page"' : ""}>${label}</a>`).join("\n      ");
  const topNav = NAV.filter(([href]) => TOP.has(href)).map(([href, label]) => `<a href="${href}"${href === path ? ' aria-current="page"' : ""}>${label}</a>`).join("\n      ");
  const full = title ? `${title} · ${NAME}` : `${NAME} · Social media and website agency in South Africa`;
  const url = `${SITE_URL}${path || "/"}`;
  const crumbs = path && path !== "/" ? [{ "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Home", item: `${SITE_URL}/` }, { "@type": "ListItem", position: 2, name: title, item: url }] }] : [];
  const graph = path === "" ? [] : [ORG, ...(path === "/" ? [{ "@type": "WebSite", "@id": `${SITE_URL}/#site`, name: NAME, url: `${SITE_URL}/`, publisher: { "@id": `${SITE_URL}/#org` }, inLanguage: "en-ZA" }] : []), ...crumbs, ...schema];
  return `<!DOCTYPE html>
<html lang="en-ZA">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${full}</title>
<meta name="description" content="${desc}">
${path ? `<link rel="canonical" href="${url}">` : '<meta name="robots" content="noindex">'}
<meta property="og:title" content="${full}">
<meta property="og:description" content="${desc}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${NAME}">
<meta property="og:locale" content="en_ZA">
<meta property="og:image" content="${image}">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:url" content="${url}">
<meta property="og:image:alt" content="${image.includes("/og/guide-") ? title : `${NAME}: social media and website agency`}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#0E0B14">
<link rel="icon" href="/hqlive-icon.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/figtree-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/space-grotesk-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/site.css?v=${CSS_V}">
${graph.length ? ld({ "@graph": graph }) : ""}
</head>
<body>
<!-- Built by site/build.mjs: edit that file, then run npm run site. -->
${LOGOS}
<header id="top">
  <div class="wrap bar">
    <a class="logo" href="/"><img src="/hqlive-logo.svg" alt="${NAME} home" width="133" height="28"></a>
    <nav class="main" aria-label="Main">
      ${topNav}
    </nav>
    <div class="logins">
      <a class="portal" href="/client-portal"${path === "/client-portal" ? ' aria-current="page"' : ""}>Client portal</a>
      <a class="btn acc cl" href="/contact">Get a quote</a>
      <a class="btn pri" href="/app" data-owner hidden>Backend Login</a>
    </div>
    <button class="menu" type="button" aria-expanded="false" aria-controls="drawer" aria-label="Open menu"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
  </div>
  <nav class="drawer" id="drawer" aria-label="Menu">
    <a href="/"${path === "/" ? ' aria-current="page"' : ""}>Home</a>
    ${nav}
  </nav>
</header>

<main>
${body}
</main>

<footer>
  <div class="wrap">
    <a class="logo" href="/"><img src="/hqlive-logo.svg" alt="${NAME}" width="104" height="22"></a>
    <span>© <span id="yr">2026</span> ${NAME}</span>
    <span class="socials"><a class="soc" href="${waLink()}" target="_blank" rel="noopener" aria-label="WhatsApp HQ Live">${logo("wa", "")}</a><a class="soc" href="mailto:${EMAIL}" aria-label="Email HQ Live">${logo("gm", "")}</a><a class="soc" href="${FACEBOOK}" target="_blank" rel="noopener" aria-label="HQ Live on Facebook">${logo("fb", "")}</a><a class="soc" href="${YOUTUBE}" target="_blank" rel="noopener" aria-label="HQ Live on YouTube">${logo("yt", "")}</a></span>
    <nav aria-label="Footer">
      ${NAV.map(([href, label]) => `<a href="${href}">${label}</a>`).join("\n      ")}
      <a href="/free-page-check">Free page check</a>
      <a href="/rate">Rate your business</a>
      <a href="/privacy">Privacy</a>
      <a href="/terms">Terms</a>
      <a href="/app" data-owner hidden>Backend Login</a>
    </nav>
  </div>
</footer>

<a class="wafab" href="${waLink()}" target="_blank" rel="noopener" aria-label="Chat with us on WhatsApp">${WA_ICON}<span>WhatsApp us</span></a>
<div class="toast" id="toast" role="status" aria-live="polite"></div>
<script src="/site.js?v=${JS_V}" defer></script>
</body>
</html>
`;
}

const phero = (_label, h1, p, extra = "") => `<div class="wrap"><div class="phero">
  <h1>${h1}</h1>
  <p>${p}</p>${extra}
</div></div>`;

const band = (h, p, href = "/free-page-check", cta = "Get a free page check") => `<section style="padding-top:24px">
  <div class="wrap"><div class="band reveal">
    <div><h2>${h}</h2><p>${p}</p></div>
    <a class="btn" href="${href}">${cta} ${ARROW}</a>
  </div></div>
</section>`;

const netChips = `<div class="wrap">
  <div class="nets" aria-label="Platforms we manage">
    <span class="lab">We run your channels on</span>
    ${NETS.map(([k, n]) => `<span class="chip">${logo(k)}${n}</span>`).join("\n    ")}
  </div>
</div>`;

const STEPS = [
  { t: "Free page check", when: "Week 1", s: "Send us your page links. We look at them and tell you what we'd change.",
    p: "Send us your Facebook, Instagram, TikTok or website link and tell us what you want: more bookings, more sales, or a stronger name. Within one working day you get our findings and a clear quote, by WhatsApp or email.",
    l: ["A proper look at your current pages", "Your goals and your customers", "Which platforms make sense", "A clear quote in writing"] },
  { t: "Your content plan", when: "Week 1–2", s: "We build a month of posts and videos on your content calendar.",
    p: "We set up your client portal, agree your look and tone of voice, and create your first month of content.",
    l: ["Your client portal, set up", "Your look and tone of voice", "A month of posts on the calendar", "Content shoot, if your package has one"] },
  { t: "You approve", when: "Every month", s: "Approve each post with one click, or ask for changes. Nothing goes out without your OK.",
    p: "Every post waits in your client portal. Approve it, or tell us what to change. If you'd rather not check each one, we'll post on schedule.",
    l: ["Approve with one click", "Ask for changes on any post", "See the whole month at a glance", "Or let us post on schedule"] },
  { t: "We post and report", when: "Every month", s: "We publish, reply to your audience and send you a monthly report.",
    p: "We post at the right times, reply to comments and messages, and keep an eye on what's working. At the end of the month you get a report in plain language.",
    l: ["Posting at the best times", "Replies to comments and messages", "Monthly report in plain language", "The plan improved every month"] },
];

const PACKS = [
  { n: "Starter", for: "For businesses that need a steady, professional presence.", l: ["Up to 2 platforms", "Monthly content calendar", "Graphics and captions", "Monthly report"] },
  { n: "Growth", hot: true, for: "For businesses ready to grow their following and sales.", l: ["Up to 4 platforms", "Reels, TikToks and short videos", "Comment and message replies", "Ads setup and management", "Monthly strategy check-in"] },
  { n: "Full service", for: "For brands that want a complete social media team.", l: ["Every platform you need", "Content shoots and YouTube videos", "Full community management", "Ads across all platforms", "Weekly check-ins"] },
];
const packCards = PACKS.map((p) => `<div class="pack${p.hot ? " hot" : ""} reveal">
        <h2>${p.n}</h2>
        <p class="for">${p.for}</p>
        <ul>${ticks(p.l)}</ul>
        <a class="btn${p.hot ? " pri" : ""}" href="/contact?package=${encodeURIComponent(p.n)}">Get a quote</a>
      </div>`).join("\n      ");

const portalMock = `<div class="appr" aria-label="Example of a post waiting for approval">
        <div class="top">${logo("ig")}Instagram · Friday 18:00 · waiting for you</div>
        <div class="img">Your photo or video here</div>
        <p class="cap">Weekend special: two-for-one on all mains, Friday to Sunday. Book your table via the link in bio.</p>
        <div class="act"><span class="yes">Approve</span><span class="no">Request changes</span></div>
      </div>`;

// The free "Rate your business" tool: site.js sends it to /api/rate and shows the score.
const rateTool = (id = "rateForm") => `<form class="rate reveal" id="${id}" data-rate novalidate>
      <div class="fld full"><label for="${id}-name">Business name *</label><input id="${id}-name" name="name" required maxlength="120" autocomplete="organization" placeholder="e.g. Mario's Pizza"></div>
      <div class="fld full"><label for="${id}-web">Website</label><input id="${id}-web" name="website" maxlength="300" inputmode="url" placeholder="e.g. mariospizza.co.za"></div>
      <div class="fld"><label for="${id}-fb">Facebook page</label><input id="${id}-fb" name="facebook" maxlength="300" inputmode="url" placeholder="facebook.com/…"></div>
      <div class="fld"><label for="${id}-ig">Instagram</label><input id="${id}-ig" name="instagram" maxlength="300" inputmode="url" placeholder="instagram.com/…"></div>
      <div class="fld full"><label for="${id}-tt">TikTok</label><input id="${id}-tt" name="tiktok" maxlength="300" inputmode="url" placeholder="tiktok.com/@…"></div>
      <p class="fmsg" role="status" aria-live="polite"></p>
      <div class="fld full"><button class="btn acc" type="submit" style="width:100%">Rate my business</button><span class="small">Free. Add your website, your social media links, or both. Takes about 20 seconds.</span></div>
      <div class="rate-out" aria-live="polite"></div>
    </form>`;

// ---------- pages ----------
const pages = {};

pages["index.html"] = layout({ path: "/", desc: `${NAME} is a South African social media and website agency: content, posting, ads, replies, websites and a clear monthly report. Get a free page check.`, body: `
<div class="wrap hero">
  <div>
    <h1>Social media that <em>grows</em> your business.</h1>
    <p class="lead">We plan, create and run social media for South African businesses, and build websites that make it easy for customers to call, book or buy. You approve, we do the rest, so you can get back to running your business.</p>
    <div class="ctas">
      <a class="btn acc" href="/free-page-check">Get a free page check ${ARROW}</a>
      <a class="btn" href="/services">See what we do</a>
    </div>
    <p class="hint">Or <a href="#rate">rate your business online</a> in 20 seconds, free.</p>
    <div class="ticks">
      <span>${TICK}You approve every post</span>
      <span>${TICK}Monthly report in plain language</span>
      <span>${TICK}Your own client portal</span>
    </div>
  </div>
  <div class="stage" aria-label="Example of a content calendar we run for clients">
    <div class="cal">
      <div class="cal-h">This week's content</div>
      <div class="days">
        ${[["Mon", [["#7C3AED", "ig", "Reel"]]], ["Tue", [["#16A34A", "tt", "Trend"], ["#7C3AED", "fb", "Offer"]]], ["Wed", [["#0E0B14", "yt", "Video"]]],
          ["Thu", [["#16A34A", "li", "Story"], ["#0E0B14", "ig", "Tips"]]], ["Fri", [["#7C3AED", "ig", "Promo"], ["#0E0B14", "tt", "Clip"]]],
          ["Sat", [["#16A34A", "fb", "Event"]]], ["Sun", [["#7C3AED", "th", "Recap"]]]]
          .map(([d, ps]) => `<div class="d"><b>${d}</b>${ps.map(([c, k, t]) => `<div class="p" style="--c:${c}">${logo(k)}<span>${t}</span></div>`).join("")}</div>`).join("\n        ")}
      </div>
      <div class="cal-f"><span><i style="background:#7C3AED"></i>Restaurant</span><span><i style="background:#16A34A"></i>Gym</span><span><i style="background:#0E0B14"></i>Salon</span></div>
    </div>
    <div class="float f1"><span class="dot" style="background:#DCFCE7"><svg viewBox="0 0 24 24" fill="none" stroke="#15803D" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg></span><div><b>Post approved</b><span>Goes live Friday, 18:00</span></div></div>
    <div class="float f2"><span class="dot" style="background:#EFE7FD"><svg viewBox="0 0 24 24" fill="none" stroke="#6D28D9" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON.chat}</svg></span><div><b>New comment, replied</b><span>"Are you open on Sunday?"</span></div></div>
  </div>
</div>

${netChips}

<!-- Trust: only promises the site already makes. Add real client reviews here when we have them (with the client's OK). -->
<section class="safe" aria-labelledby="safeH">
  <div class="wrap">
    <h2 id="safeH">Try us before you pay us</h2>
    <p class="safe-lead">Don't take our word for it. Send us your page links and judge our ideas first, for free.</p>
    <div class="safe-grid">
      <div class="safe-i"><b>Start with a free page check</b><span>We look at your pages and tell you what we'd change, within one working day. No obligation.</span></div>
      <div class="safe-i"><b>Nothing goes out without your OK</b><span>Every post waits in your client portal until you approve it or ask for changes.</span></div>
      <div class="safe-i"><b>Websites at one fixed price</b><span>A one-page website is R1,500 once-off, with no monthly fee, and live in 48 hours.</span></div>
    </div>
    <p class="safe-more"><a href="/free-page-check">Get your free page check</a> · or WhatsApp <a href="https://wa.me/27674072899" target="_blank" rel="noopener">067 407 2899</a></p>
  </div>
</section>

<section id="rate">
  <div class="wrap ratesec">
    <div class="sec-h reveal">
      <h2>How does your business look online?</h2>
      <p>Score your website, Facebook, Instagram and TikTok from 1 to 5, the way a customer sees them. You'll get your score straight away, and we can send you the fixes.</p>
    </div>
    ${rateTool("rateHome")}
  </div>
</section>

<section style="padding-top:24px">
  <div class="wrap">
    <div class="sec-h reveal">
      <h2>Everything your socials need, from one team</h2>
      <p>Pick what you need, or let us handle it all. Every service comes with your client portal and a monthly report.</p>
    </div>
    <div class="grid3">
      ${SOCIAL.map((s) => `<a class="svc reveal" href="/services#${s.id}" style="text-decoration:none">
        <h3 class="ih">${icon(s.icon)}${s.title}</h3>
        <p>${s.short}</p>
        <span class="more">Learn more</span>
      </a>`).join("\n      ")}
    </div>
  </div>
</section>

<section style="padding-top:24px">
  <div class="wrap">
    <div class="webf reveal">
      <div>
        <h2>A website for the people your posts bring in</h2>
        <p>When someone finds you on Instagram or TikTok, your website is where they check your prices, hours and how to reach you. We build websites that load fast and are easy to use on a phone. <strong>A one-page website costs R1,500 once-off and is live in 48 hours.</strong></p>
        <ul>${ticks(["Custom design in your brand", "Contact forms and WhatsApp buttons", "Set up to be found on Google", "Domain, hosting and email help"])}</ul>
        <div class="ctas"><a class="btn acc" href="/contact?service=Website%20design">Get a website quote ${ARROW}</a><a class="btn" href="/services#websites">More about websites</a></div>
      </div>
      <figure class="work">
        <a class="browser" href="/work/cafe/" aria-label="Open our example café website">
          <div class="bb"><i></i><i></i><i></i><span>A café website</span></div>
          <img class="shot" src="/img/work/cafe-desktop.webp" width="1200" height="750" alt="Our example café website on a laptop" loading="lazy">
        </a>
        <a class="phone-shot" href="/work/guesthouse/" aria-label="Open our example guesthouse website"><img src="/img/work/guesthouse-phone.webp" width="360" height="720" alt="Our example guesthouse website on a phone" loading="lazy"></a>
        <figcaption>Example designs we made to show our work, not real clients. See them live: <a href="/work/cafe/">the café</a> and <a href="/work/guesthouse/">the guesthouse</a></figcaption>
      </figure>
    </div>
  </div>
</section>

<section style="padding-top:24px">
  <div class="wrap">
    <div class="sec-h reveal">
      <h2>Simple, clear and on schedule</h2>
    </div>
    <div class="steps">
      ${STEPS.map((s) => `<div class="step reveal"><h3>${s.t}</h3><p>${s.s}</p></div>`).join("\n      ")}
    </div>
    <a class="more reveal" href="/how-we-work" style="margin-top:28px">See how we work in detail</a>
  </div>
</section>

<section style="padding-top:24px">
  <div class="wrap">
    <div class="dark reveal">
      <div>
        <h2>See everything we do for you, any time</h2>
        <p>No more chasing emails or WhatsApp threads. Your posts, approvals and results live in one place.</p>
        <ul>
          <li>Your full content calendar across every platform</li>
          <li>Approve or comment on posts before they go live</li>
          <li>Followers, likes and views as they grow</li>
        </ul>
        <a class="btn" href="/client-portal">Tour the client portal</a>
      </div>
      ${portalMock}
    </div>
  </div>
</section>

<section style="padding-top:24px">
  <div class="wrap">
    <a class="gamesband reveal" href="/hub/#games">
      <img src="/img/games/zombie-party.webp" width="540" height="960" alt="Zombie Block Party running on a TikTok LIVE" loading="lazy">
      <div><small>New · HQ Live Games</small><h2>Interactive games for TikTok LIVE streamers</h2><p>Viewers play with likes, comments and gifts, with their name on screen. Five games, free for 7 days.</p><span class="btn acc">See the games ${ARROW}</span></div>
    </a>
  </div>
</section>

<section style="padding-top:24px">
  <div class="wrap">
    <a class="gamesband postband reveal" href="/post-packs">
      <img src="/img/posts/g-nails-1.webp" width="540" height="675" alt="Example branded social media post" loading="lazy">
      <div><small>New · Post Packs</small><h2>Ready-made posts for your business, from R450 a month</h2><p>Branded posts with your name, colours and services, with captions written for you. Ask for 3 free sample posts first.</p><span class="btn acc">See Post Packs ${ARROW}</span></div>
    </a>
  </div>
</section>

<section style="padding-top:24px">
  <div class="wrap">
    <div class="sec-h reveal"><h2>Free tools for your business</h2><p>No sign-up, nothing to install. Made by ${NAME}.</p></div>
    <div class="tools reveal">
      <a href="/free-post-maker"><b>Free post maker</b><span>3 branded posts for Instagram, Facebook and WhatsApp Status in 30 seconds.</span></a>
      <a href="/qr-menu"><b>QR menu and price list</b><span>Your menu or prices on every customer's phone, with a print-ready QR card.</span></a>
      <a href="/review-card"><b>Review card</b><span>A "Leave us a review" QR card for your counter. Customers scan it and land straight on your Google review page.</span></a>
      <a href="/rate"><b>Rate your business online</b><span>Score your website and social pages from 1 to 5 in 20 seconds.</span></a>
    </div>
  </div>
</section>

${band("Let's grow your socials.", "Send us your page links. We'll look at them and tell you honestly what we'd do.")}
` });

pages["services.html"] = layout({ path: "/services", title: "Social media management and website design services", desc: "Website design, social media management, content creation, Facebook, Instagram and TikTok ads, community management and strategy for South African businesses.", body: `
${phero("Services", "Your social media and website, handled", "Pick one service or let us handle it all. Every service comes with your own client portal and a monthly report in plain language.",
  `<div class="jump">${SERVICES.map((s) => `<a href="#${s.id}">${s.title}</a>`).join("")}</div>`)}
<section style="padding-top:16px">
  <div class="wrap">
    ${SERVICES.map((s) => `<div class="detail reveal" id="${s.id}">
      <div>
        <h2 class="ih">${icon(s.icon)}${s.title}</h2>
        <p class="sub">${s.long}</p>
      </div>
      <div>
        <h3>What you get</h3>
        <ul>${ticks(s.gets)}</ul>
        <p class="for"><b>Made for:</b> ${s.for}</p>
        <a class="more" href="/contact?service=${encodeURIComponent(s.value)}">Ask about ${s.title.replace(/^(?!YouTube)./, (c) => c.toLowerCase())}</a>
      </div>
    </div>`).join("\n    ")}
  </div>
</section>
${netChips}
${band("Not sure what you need?", "That's what the free page check is for. We'll look at your pages and recommend what will make the biggest difference.")}
` });

pages["how-we-work.html"] = layout({ path: "/how-we-work", title: "How we work: from free page check to monthly report", desc: `How ${NAME}, a South African social media agency, works: a free page check, your content plan, your approval, then posting and a monthly report.`, body: `
${phero("How we work", "Simple, clear and on schedule", "From the first page check to your monthly report, you always know what we're doing and why. Nothing goes out without your OK.")}
<section style="padding-top:16px">
  <div class="wrap timeline">
    ${STEPS.map((s, i) => `<div class="tl reveal">
      <div class="n">0${i + 1}</div>
      <div><h2>${s.t}</h2><span class="when">${s.when}</span></div>
      <div><p>${s.p}</p><ul>${s.l.map((x) => `<li>${x}</li>`).join("")}</ul></div>
    </div>`).join("\n    ")}
  </div>
</section>
<section style="padding-top:24px">
  <div class="wrap">
    <div class="sec-h reveal"><h2>Our promises to you</h2></div>
    <div class="grid3">
      <div class="svc reveal"><h3 class="ih">${icon("check")}Nothing posts without your OK</h3><p>Unless you tell us otherwise, every post waits for your approval.</p></div>
      <div class="svc reveal"><h3 class="ih">${icon("chat")}Replies within one working day</h3><p>Questions, changes or worries: you'll hear back from us within one working day.</p></div>
      <div class="svc reveal"><h3 class="ih">${icon("lock")}Your pages stay yours</h3><p>Your accounts, followers and content always belong to you.</p></div>
    </div>
  </div>
</section>
${band("Ready for step one?", "Send us your page links for a free check. It takes two minutes and there's no obligation.")}
` });

pages["client-portal.html"] = layout({ path: "/client-portal", title: "Client portal", desc: `${NAME} clients see their content calendar, approve posts and follow results in one place.`, body: `
${phero("Client portal", "See everything we do for you, any time", "No more chasing emails or WhatsApp threads. Every client gets their own portal with their posts, approvals and results in one place.",
  `<div class="ctas"><a class="btn pri" href="/contact">Become a client</a></div>`)}
<section style="padding-top:24px">
  <div class="wrap">
    <div class="dark reveal">
      <div>
        <h2>Approve posts with one click</h2>
        <p>Every post waits in your portal with its picture or video, caption and posting time. Approve it, or tell us what to change.</p>
        <ul>
          <li>See exactly what will go out, and when</li>
          <li>Ask for changes right on the post</li>
          <li>Get a message when something needs you</li>
        </ul>
      </div>
      ${portalMock}
    </div>
  </div>
</section>
<section style="padding-top:24px">
  <div class="wrap">
    <div class="sec-h reveal"><h2>Your social media, all in one place</h2></div>
    <div class="feat">
      <div class="svc reveal"><h3 class="ih">${icon("cal")}Content calendar</h3><p>Every post for every platform on one calendar, so you can see the whole month at a glance.</p></div>
      <div class="svc reveal"><h3 class="ih">${icon("check")}Approvals</h3><p>Posts waiting for you, in one list. Approve or ask for changes in seconds, from your phone or computer.</p></div>
      <div class="svc reveal"><h3 class="ih">${icon("chat")}Comments</h3><p>New comments from all your pages in one place, with the replies we've sent for you.</p></div>
      <div class="svc reveal"><h3 class="ih">${icon("chart")}Results</h3><p>Followers, likes and views as they grow, plus your monthly reports to look back on.</p></div>
    </div>
  </div>
</section>
${netChips}
${band("Want your own portal?", "Every client gets one from day one. Start with a free page check.")}
` });

const YES = '<span class="y" aria-label="Included">✓</span>', NO = '<span class="n" aria-label="Not included">–</span>';
const CMP = [
  ["Platforms", "Up to 2", "Up to 4", "All you need"],
  ["Content calendar and posting", 1, 1, 1],
  ["Graphics and captions", 1, 1, 1],
  ["Client portal and approvals", 1, 1, 1],
  ["Monthly report", 1, 1, 1],
  ["Reels, TikToks and short videos", 0, 1, 1],
  ["Comment and message replies", 0, 1, 1],
  ["Paid ads management", 0, 1, 1],
  ["Content shoots", 0, 0, 1],
  ["YouTube videos", 0, 0, 1],
  ["Check-ins", "–", "Monthly", "Weekly"],
];
pages["packages.html"] = layout({ path: "/packages", title: "Social media management packages", desc: "Starter, Growth and Full service social media management packages for small businesses in South Africa. Get a clear monthly quote, no long contracts.", body: `
${phero("Packages", "Start small or hand it all over", "Start with a website at one fixed price, or pick a social media package and we'll send a clear monthly price.")}
<section style="padding-top:28px">
  <div class="wrap">
    <div class="addon offer reveal" id="website-offer"><div><h3 class="ih">${icon("web")}A website in 48 hours: R1,500 once-off</h3><p>A one-page website for your business, built for phones, with your services, photos, opening hours, map and a WhatsApp button so customers can message you in one tap. Set up on your own domain and ready to be found on Google. One fixed price, no monthly fee. Domain registration fee not included. Pay by PayPal (charged in euros at today's rate) or WhatsApp us for other options.</p></div><a class="btn acc" href="${waLink(`Hi ${NAME}, I'd like the R1,500 website in 48 hours.`)}" target="_blank" rel="noopener">Order on WhatsApp</a><a class="btn" href="/contact?service=Website%20design&package=R1500%20website">Order online</a>${ppBtn(1500)}</div>
    <div class="packs" style="margin-top:28px">
      ${packCards}
    </div>
  </div>
</section>
<section style="padding-top:24px">
  <div class="wrap">
    <div class="sec-h reveal"><h2>What's in each package</h2></div>
    <div class="tablewrap reveal">
      <table class="cmp">
        <thead><tr><th scope="col">Included</th>${PACKS.map((p) => `<th scope="col">${p.n}</th>`).join("")}</tr></thead>
        <tbody>
          ${CMP.map(([k, ...v]) => `<tr><td>${k}</td>${v.map((x) => `<td>${x === 1 ? YES : x === 0 ? NO : x}</td>`).join("")}</tr>`).join("\n          ")}
        </tbody>
      </table>
    </div>
    <p class="reveal" style="color:var(--mute);margin-top:18px">Ad budgets are paid directly to the platforms and aren't part of the package. Need something in between? Ask us: packages can be adjusted.</p>
    <div class="addon reveal"><div><h3 class="ih">${icon("web")}Need a website too?</h3><p>Add a website to any package, or get one on its own. We'll quote it separately so you can see exactly what it costs.</p></div><a class="btn" href="/contact?service=Website%20design">Get a website quote</a></div>
  </div>
</section>
${band("Get your quote", "Tell us about your business and we'll send a clear monthly price, usually within one working day.", "/contact", "Get a quote")}
` });

pages["faq.html"] = layout({ path: "/faq", title: "FAQ: social media management and websites", desc: `Answers to common questions about social media management, content, ads, websites and working with ${NAME}.`,
  schema: [{ "@type": "FAQPage", mainEntity: FAQ.flatMap(([, qs]) => qs.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a.replace(/<[^>]+>/g, "") } }))) }], body: `
${phero("FAQ", "Questions people ask us", `Can't find your answer? WhatsApp us on ${WHATSAPP_SHOW} or ask on the Contact page, and we'll reply within one working day.`)}
<section style="padding-top:8px">
  <div class="wrap">
    ${FAQ.map(([g, qs]) => `<div class="faqgrp reveal">
      <h2>${g}</h2>
      <div class="faq">
        ${qs.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join("\n        ")}
      </div>
    </div>`).join("\n    ")}
  </div>
</section>
${band("Still have a question?", "Send it to us and we'll get back to you within one working day.", "/contact", "Ask us")}
` });

pages["contact.html"] = layout({ path: "/contact", title: "Contact us", desc: `Tell ${NAME} about your business and get a clear quote. WhatsApp ${WHATSAPP_SHOW}, email ${EMAIL} or fill in the form.`, body: `
<section style="padding-top:64px">
  <div class="wrap contact">
    <div class="intro">
      <h1 style="font-size:clamp(40px,5vw,62px)">Let's grow your socials.</h1>
      <p>Fill in the form, or WhatsApp or email us. We'll look at your pages and tell you honestly what we'd do.</p>
      <div class="promise">
        <div><svg viewBox="0 0 24 24" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>We reply within one working day</div>
        <div><svg viewBox="0 0 24 24" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z"/></svg>No obligation, no spam</div>
      </div>
      <div class="reach">
        <a class="rc wa" href="${waLink()}" target="_blank" rel="noopener"><span class="ri">${WA_ICON}</span><span><b>WhatsApp us</b>${WHATSAPP_SHOW}</span></a>
        <a class="rc" href="mailto:${EMAIL}"><span class="ri"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg></span><span><b>Email us</b>${EMAIL}</span></a>
        <a class="rc" href="${FACEBOOK}" target="_blank" rel="noopener"><span class="ri">${logo("fb", "")}</span><span><b>Follow us on Facebook</b>facebook.com/hqlive.agency</span></a>
      </div>
      <h2 style="font-size:22px;margin-top:40px">What happens next</h2>
      <ol class="nextsteps">
        <li>We read your message and look at your pages.</li>
        <li>We send you our ideas for your pages, by WhatsApp or email.</li>
        <li>You get a clear monthly quote, in writing.</li>
      </ol>
    </div>
    <form class="lead" id="leadForm" novalidate>
      <div class="fld"><label for="f-name">Your name *</label><input id="f-name" name="name" autocomplete="name" required maxlength="100"></div>
      <div class="fld"><label for="f-biz">Business name</label><input id="f-biz" name="business" autocomplete="organization" maxlength="120"></div>
      <div class="fld"><label for="f-email">Email *</label><input id="f-email" name="email" type="email" autocomplete="email" required maxlength="200"></div>
      <div class="fld"><label for="f-phone">Phone or WhatsApp</label><input id="f-phone" name="phone" type="tel" autocomplete="tel" maxlength="40"></div>
      <fieldset class="fld full"><legend>What do you need help with?</legend>
        <div class="opts">
          ${SERVICES.map((s) => `<label><input type="checkbox" name="services" value="${s.value}">${s.label}</label>`).join("\n          ")}
        </div>
      </fieldset>
      <div class="fld full"><label for="f-msg">Tell us about your business</label><textarea id="f-msg" name="message" maxlength="3000" placeholder="What you sell, who your customers are, and your social media pages if you have them."></textarea></div>
      <div class="hp" aria-hidden="true"><label for="f-web">Leave this empty</label><input id="f-web" name="website" tabindex="-1" autocomplete="off"></div>
      <p class="fmsg" id="fmsg" role="status" aria-live="polite"></p>
      <div class="fld full"><button class="btn acc" type="submit" style="width:100%">Send my request</button></div>
    </form>
  </div>
</section>
` });

/* ---------- Guides ---------- */
pages["guides.html"] = layout({ path: "/guides", title: "Social media and website guides for small businesses", desc: `Free, practical guides from ${NAME} on social media, ads and websites for small businesses in South Africa.`, body: `
${phero("Guides", "Social media and websites, explained simply", "Practical answers to the questions business owners ask us most. No jargon.")}
<section style="padding-top:8px">
  <div class="wrap guides">
    ${GUIDES.map((g) => `<a class="gcard reveal" href="/guides/${g.slug}"><h2>${g.title}</h2><p>${g.short}</p><span class="gmeta">${g.read} min read ${ARROW}</span></a>`).join("\n    ")}
  </div>
</section>
${band("Want us to look at your page?", "Send us your Facebook, Instagram, TikTok or website link and we'll tell you 3 things to fix, for free.", "/free-page-check", "Get a free page check")}
` });

for (const g of GUIDES) {
  const others = GUIDES.filter((o) => o.slug !== g.slug).slice(0, 3);
  pages[`guides/${g.slug}.html`] = layout({ path: `/guides/${g.slug}`, title: g.title, desc: g.desc, image: `${SITE_URL}/og/guide-${g.slug}.jpg`,
    schema: [{ "@type": "Article", headline: g.title, description: g.desc, author: { "@id": `${SITE_URL}/#org` }, publisher: { "@id": `${SITE_URL}/#org` }, image: `${SITE_URL}/og/guide-${g.slug}.jpg`, mainEntityOfPage: `${SITE_URL}/guides/${g.slug}`, inLanguage: "en-ZA", datePublished: "2026-12-07" }],
    body: `
<div class="wrap"><div class="phero" style="padding-bottom:16px">
  <a class="back" href="/guides">← All guides</a>
  <h1 style="font-size:clamp(34px,4.6vw,54px)">${g.title}</h1>
  <p>${g.short}</p>
  <p class="gmeta" style="font-size:15px;margin-top:14px">By the ${NAME} team · ${g.read} min read</p>
</div></div>
<section style="padding-top:8px">
  <div class="wrap"><article class="prose">${g.body}</article></div>
</section>
${band("Want this done for you?", "We plan, create and post your content, and you approve every post. Start with a free page check.")}
<section>
  <div class="wrap"><h2 style="font-size:26px;margin-bottom:18px">More guides</h2><div class="guides">
    ${others.map((o) => `<a class="gcard" href="/guides/${o.slug}"><h2>${o.title}</h2><p>${o.short}</p><span class="gmeta">${o.read} min read ${ARROW}</span></a>`).join("\n    ")}
  </div></div>
</section>
` });
}

/* ---------- Free page check: an easy first step for visitors ---------- */
pages["free-page-check.html"] = layout({ path: "/free-page-check", title: "Free social media and website check", desc: `Send ${NAME} your Facebook, Instagram, TikTok or website link and we'll tell you 3 things to fix to get more customers. Free, no obligation.`, body: `
<section style="padding-top:64px">
  <div class="wrap contact">
    <div class="intro">
      <h1 style="font-size:clamp(40px,5vw,62px)">Is your page losing you customers?</h1>
      <p>Send us your Facebook, Instagram or TikTok link, or your website. We'll look at it properly and send you <b>3 things to fix</b> to get more people messaging you. Free, and no obligation.</p>
      <h2 style="font-size:22px;margin-top:36px">What we check</h2>
      <ul class="checks">
        <li>${TICK}Your profile picture, cover and bio: do people instantly get what you do?</li>
        <li>${TICK}How easy it is to contact you</li>
        <li>${TICK}How often you post, and what you post</li>
        <li>${TICK}Whether your posts make people stop scrolling</li>
        <li>${TICK}Your website: how it works on phones, how fast it loads, and whether Google can find it</li>
        <li>${TICK}Quick wins you can do yourself today</li>
      </ul>
      <p style="font-size:16px">You'll hear back within one working day, by WhatsApp or email.</p>
    </div>
    <form class="lead" id="leadForm" novalidate>
      <input type="hidden" name="services" value="Free page check">
      <div class="fld full"><label for="f-msg">Your page or website link(s) *</label><textarea id="f-msg" name="message" maxlength="3000" required style="min-height:96px" placeholder="e.g. facebook.com/yourbusiness, tiktok.com/@yourbusiness, yourbusiness.co.za"></textarea></div>
      <div class="fld"><label for="f-name">Your name *</label><input id="f-name" name="name" autocomplete="name" required maxlength="100"></div>
      <div class="fld"><label for="f-biz">Business name</label><input id="f-biz" name="business" autocomplete="organization" maxlength="120"></div>
      <div class="fld"><label for="f-email">Email *</label><input id="f-email" name="email" type="email" autocomplete="email" required maxlength="200"></div>
      <div class="fld"><label for="f-phone">WhatsApp number</label><input id="f-phone" name="phone" type="tel" autocomplete="tel" maxlength="40"></div>
      <div class="hp" aria-hidden="true"><label for="f-web">Leave this empty</label><input id="f-web" name="website" tabindex="-1" autocomplete="off"></div>
      <p class="fmsg" id="fmsg" role="status" aria-live="polite"></p>
      <div class="fld full"><button class="btn acc" type="submit" style="width:100%" data-done="Thanks! We'll send your 3 fixes within one working day.">Get my free page check</button></div>
    </form>
  </div>
</section>
` });

pages["rate.html"] = layout({ path: "/rate", title: "Rate your business online, free", desc: `Score your website, Facebook, Instagram and TikTok from 1 to 5 in 20 seconds. A free tool from ${NAME}.`, body: `
<section style="padding-top:64px">
  <div class="wrap ratesec">
    <div class="sec-h">
      <h1 style="font-size:clamp(40px,5vw,62px)">How does your business look online?</h1>
      <p>Score your website, Facebook, Instagram and TikTok from 1 to 5, the way a customer sees them. You'll get your score straight away, and we can send you the fixes.</p>
    </div>
    ${rateTool("rateForm")}
  </div>
</section>
` });

pages["our-work.html"] = layout({ path: "/our-work", title: "Our work: example websites", desc: `Websites designed and built by ${NAME}. See the example designs live, on your phone or computer.`, body: `
<section style="padding-top:64px">
  <div class="wrap">
    <div class="sec-h">
      <h1 style="font-size:clamp(40px,5vw,62px)">Websites we've built</h1>
      <p>Example designs we made to show what your website could look like. They're not real businesses, so you can click around freely. Each one is built for phones first.</p>
    </div>
    <div class="worklist">
      ${WORK.map((w) => `<a class="workcard reveal" href="/work/${w.id}/">
        <span class="wimg"><img src="/img/work/${w.id}-desktop.webp" width="1200" height="750" alt="The ${w.trade.toLowerCase()} example website on a computer" loading="lazy"><img class="wph" src="/img/work/${w.id}-phone.webp" width="360" height="720" alt="" loading="lazy"></span>
        <span class="wtx"><small>${w.trade} · ${w.where}</small><b>${w.name}</b><span>${w.desc}</span><span class="more">See it live</span></span>
      </a>`).join("\n      ")}
    </div>
  </div>
</section>
${band("Want a website like these?", "Tell us about your business and we'll send you a free page check and a clear quote.")}
` });


// Post Packs: ready-made branded posts, made with tools/postpack.mjs.
const POSTS = ["g-barber", "g-nails", "g-fit", "g-food"];
pages["post-packs.html"] = layout({ path: "/post-packs", title: "Post Packs: ready-made social media posts for your business", desc: `Branded Instagram, Facebook and WhatsApp Status posts made for your business every month, from R450. Get 3 free sample posts first.`, body: `
${phero("Post Packs", "Never wonder what to post again", "We design branded posts with your name, colours and services, ready to post on Instagram, Facebook, TikTok photo mode and WhatsApp Status. Ask for 3 free sample posts first, no strings attached.", `<p style="margin-top:22px;display:flex;gap:12px;flex-wrap:wrap"><a class="btn acc" href="${waLink(`Hi ${NAME}, I'd like 3 free sample posts for my business.`)}" target="_blank" rel="noopener">Get 3 free posts on WhatsApp</a><a class="btn" href="/contact?service=Post%20Pack">Ask online</a><a class="btn" href="/free-post-maker">Try the free post maker</a></p>`)}
<section style="padding-top:28px">
  <div class="wrap">
    <div class="sec-h reveal"><h2>Example posts</h2><p>Made for example businesses. Yours get your name, colours, services and contact details.</p></div>
    <div class="postgrid reveal">
      ${POSTS.flatMap((g) => [1, 2, 3].map((i) => `<img src="/img/posts/${g}-${i}.webp" width="540" height="675" alt="Example social media post" loading="lazy">`)).join("")}
    </div>
  </div>
</section>
<section style="padding-top:24px">
  <div class="wrap">
    <div class="sec-h reveal"><h2>Pick a pack</h2><p>No contract: stop any month. Every pack starts with 3 free samples so you can see the quality first.</p></div>
    <div class="packs">
      <div class="pack reveal"><h2>Starter</h2><div class="price">R250 <small>once-off</small></div><ul>${ticks(["6 branded posts", "Captions and hashtags written for you", "Square and story sizes", "Delivered on WhatsApp or email in 2 days"])}</ul>${ppBtn(250)}<a class="btn" href="${waLink(`Hi ${NAME}, I'd like the R250 Starter Post Pack.`)}" target="_blank" rel="noopener">Order on WhatsApp</a></div>
      <div class="pack reveal hot"><h2>Monthly</h2><div class="price">R450 <small>/ month</small></div><ul>${ticks(["12 branded posts every month", "Captions and hashtags", "Specials, holidays and tips for your trade", "Changes until you're happy"])}</ul>${ppBtn(450)}<a class="btn" href="${waLink(`Hi ${NAME}, I'd like the R450 Monthly Post Pack.`)}" target="_blank" rel="noopener">Order on WhatsApp</a></div>
      <div class="pack reveal"><h2>Done for you</h2><div class="price">R950 <small>/ month</small></div><ul>${ticks(["20 branded posts every month", "We post them for you on Facebook and Instagram", "Monthly content calendar", "A short monthly report"])}</ul>${ppBtn(950)}<a class="btn" href="${waLink(`Hi ${NAME}, I'd like the R950 Done-for-you Post Pack.`)}" target="_blank" rel="noopener">Order on WhatsApp</a></div>
    </div>
    <p class="reveal" style="color:var(--mute);margin-top:18px">${PP_NOTE} Outside South Africa? We'll quote in your currency.</p>
  </div>
</section>
${band("Want to see yours first?", "Send us your business name and we'll make 3 free sample posts for you, usually within one working day.", waLink(`Hi ${NAME}, I'd like 3 free sample posts for my business.`), "Get 3 free posts")}
` });

pages["free-post-maker.html"] = layout({ path: "/free-post-maker", title: "Free social media post maker for small businesses", desc: `Make 3 ready-to-post Instagram, Facebook and WhatsApp Status posts with your business name in 30 seconds. Free, no sign-up, download as PNG.`, body: `
${phero("Free post maker", "Make 3 posts for your business in 30 seconds", "Type your business name, pick your trade and download 3 ready-to-post designs for Instagram, Facebook, TikTok photo mode and WhatsApp Status. Free, no sign-up, nothing to install.")}
<link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@700&family=Oswald:wght@700&family=Archivo+Black&display=swap" rel="stylesheet">
<section style="padding-top:10px">
  <div class="wrap">
    <form id="pm-form" class="pmform">
      <label>Business name<input name="name" maxlength="40" required placeholder="e.g. Sharp Cuts Barbers"></label>
      <label>Type of business<select name="niche">
        <option value="hair">Hair salon</option><option value="barber">Barber</option><option value="beauty">Beauty / skin</option><option value="nails">Nails</option>
        <option value="fitness">Gym / personal trainer</option><option value="food">Restaurant / café</option><option value="cleaning">Cleaning</option>
        <option value="trades">Plumber / electrician / builder</option><option value="general" selected>Other</option></select></label>
      <label>Town or area<input name="city" maxlength="40" placeholder="e.g. Durbanville"></label>
      <label>Contact line<input name="contact" maxlength="32" placeholder="e.g. WhatsApp 082 123 4567"></label>
      <label class="pmcol"><span><input type="checkbox" name="custom"> Use my brand colour</span><input type="color" name="accent" value="#e0a64a"></label>
      <button class="btn acc" type="submit">Make my posts</button>
    </form>
    <div id="pm-out" hidden>
      <div class="pmgrid">
        ${[1, 2, 3].map((i) => `<figure><canvas width="1080" height="1350" aria-label="Post ${i}"></canvas><button class="btn" type="button" data-dl="${i - 1}">Download post ${i}</button></figure>`).join("")}
      </div>
      <p style="color:var(--mute);margin-top:14px">Edit the boxes above and the posts update. On a phone, download then share to Instagram, Facebook or your WhatsApp Status.</p>
      <div class="pmcta reveal">
        <div><h2>Want 12 like these every month?</h2><p>We make posts in your own colours with your logo, services and specials, plus captions and hashtags. ${rands(450)} a month, no contract. Leave your details and we'll send your first ones free.</p></div>
        <form id="pm-lead">
          <input name="name" placeholder="Your name" maxlength="100">
          <input name="email" type="email" placeholder="Email" required maxlength="120">
          <input name="phone" placeholder="WhatsApp number (optional)" maxlength="40">
          <input name="social" placeholder="Instagram or Facebook link (optional)" maxlength="200">
          <input name="website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
          <button class="btn acc" type="submit">Send</button><p id="pm-msg" class="fmsg err"></p>
        </form>
      </div>
    </div>
  </div>
</section>
${band("Prefer we do it all?", "See the Post Packs: from R250 once-off, or R950 a month and we post them for you.", "/post-packs", "See Post Packs")}
<script src="/post-maker.js?v=${ver("post-maker.js")}" defer></script>
` });

pages["qr-menu.html"] = layout({ path: "/qr-menu", title: "Free QR code menu and price list maker", desc: `Make a digital menu or price list with a QR code for your restaurant, café, salon or barber in 2 minutes. Free, no sign-up, print-ready table card.`, body: `
${phero("Free QR menu maker", "Your menu or price list on every customer's phone", "Type your prices, get a phone-friendly menu, a QR code and a print-ready table card. For restaurants, cafés, salons, barbers and nail bars. Free, no sign-up, no app for your customers.")}
<link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@700&display=swap" rel="stylesheet">
<section style="padding-top:10px">
  <div class="wrap">
    <form id="qm-form" class="pmform">
      <label>Business name<input name="name" maxlength="50" required placeholder="e.g. The Corner Café"></label>
      <label>Type of business<select name="type">
        <option value="food">Restaurant / café / takeaway</option><option value="hair">Hair salon</option><option value="barber">Barber</option>
        <option value="beauty">Beauty / spa</option><option value="nails">Nails</option><option value="other">Other</option></select></label>
      <label>Currency<select name="cur"><option value="R">R (rand)</option><option value="£">£</option><option value="€">€</option><option value="$">$</option><option value="A$">A$</option><option value="NZ$">NZ$</option><option value="C$">C$</option></select></label>
      <label>WhatsApp number for bookings (optional)<input name="wa" maxlength="20" placeholder="e.g. 27821234567"></label>
      <label class="pmwide">Your menu or price list<textarea name="items" rows="10" spellcheck="true"></textarea>
        <small style="font-weight:400;color:var(--mute)">One line per heading. Items are <b>name | price | note</b> (the note is optional).</small></label>
      <label>Opening hours or address (optional)<input name="foot" maxlength="120" placeholder="e.g. Mon–Sat 8am–5pm · 12 Main Rd"></label>
      <label class="pmcol"><span>Brand colour</span><input type="color" name="accent" value="#c2410c"></label>
      <button class="btn acc" type="submit">Make my QR menu</button>
    </form>
    <div id="qm-out" hidden>
      <div class="qmgrid">
        <div class="qmphone"><div id="qm-preview"></div></div>
        <div>
          <h2 style="margin-top:0">Your QR code</h2>
          <div id="qm-qr" class="qmqr"></div>
          <p id="qm-warn" class="fmsg err"></p>
          <p style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn acc" type="button" id="qm-dl-card">Download table card</button><button class="btn" type="button" id="qm-dl-qr">Download QR code</button></p>
          <label style="display:block;font-weight:600;margin-top:10px">Your menu link<input id="qm-link" readonly></label>
          <p style="display:flex;gap:10px;flex-wrap:wrap;margin-top:10px"><button class="btn" type="button" id="qm-copy">Copy link</button><a class="btn" id="qm-open" target="_blank" rel="noopener">Open menu</a></p>
          <p style="color:var(--mute);font-size:15px">Put the link in your Instagram bio, Google profile and WhatsApp Business catalogue too. Prices changed? Edit above and print a new card.</p>
        </div>
      </div>
      <div class="pmcta">
        <div><h2>Want us to set it up properly?</h2><p>Your logo and photos, a short easy link, table cards and a window sticker ready to print, and we update your prices whenever you ask for 12 months. ${rands(350)} once-off.</p><p style="margin-top:14px">${ppBtn(350, "Pay R350 with PayPal", "btn acc")}</p></div>
        <form id="qm-lead">
          <input name="name" placeholder="Your name" maxlength="100">
          <input name="email" type="email" placeholder="Email" required maxlength="120">
          <input name="phone" placeholder="WhatsApp number (optional)" maxlength="40">
          <input name="website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
          <button class="btn acc" type="submit">Set it up for me</button><p id="qm-msg" class="fmsg err"></p>
        </form>
      </div>
    </div>
  </div>
</section>
${band("Need posts to go with it?", "Our Post Packs give you branded posts for Instagram, Facebook and WhatsApp Status every month.", "/post-packs", "See Post Packs")}
<script src="/vendor/qrcode.js?v=${ver("vendor/qrcode.js")}" defer></script>
<script src="/menu-core.js?v=${ver("menu-core.js")}" defer></script>
<script src="/qr-menu.js?v=${ver("qr-menu.js")}" defer></script>
` });

pages["review-card.html"] = layout({ path: "/review-card", title: "Free Google review QR card maker", desc: `Get more Google reviews: make a printable "Leave us a review" card with a QR code for your counter, mirror or table. Free, no sign-up.`, body: `
${phero("Free review card maker", "Get more Google reviews from happy customers", "Most happy customers would leave a review, they just forget. Put this card on your counter, mirror or tables: they scan the QR code and land straight on your review page. Free, no sign-up.")}
<link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@700&display=swap" rel="stylesheet">
<section style="padding-top:10px">
  <div class="wrap">
    <form id="rc-form" class="pmform">
      <label>Business name<input name="name" maxlength="50" required placeholder="e.g. Sharp Cuts Barbers"></label>
      <label>Review site<select name="platform"><option value="google">Google</option><option value="facebook">Facebook</option><option value="tripadvisor">Tripadvisor</option><option value="other">Other</option></select></label>
      <label class="pmwide">Your review link<input name="link" maxlength="400" required placeholder="https://g.page/r/...">
        <small style="font-weight:400;color:var(--mute)">On Google: open your Business Profile, tap <b>Ask for reviews</b> (or <b>Share review form</b>) and copy the link.</small></label>
      <label class="pmcol"><span>Brand colour</span><input type="color" name="accent" value="#1a73e8"></label>
      <button class="btn acc" type="submit">Make my review card</button>
      <p id="rc-err" class="fmsg err pmwide"></p>
    </form>
    <div id="rc-out" hidden>
      <div class="qmgrid">
        <div id="rc-prev" class="rcprev"></div>
        <div>
          <h2 style="margin-top:0">Print it and put it where people wait</h2>
          <ul class="rclist">${ticks(["On the counter next to the card machine", "On the mirror at each chair or station", "On tables, or in the bill folder", "In takeaway bags and with deliveries"])}</ul>
          <p style="display:flex;gap:10px;flex-wrap:wrap;margin-top:16px"><button class="btn acc" type="button" id="rc-dl">Download review card</button><button class="btn" type="button" id="rc-dl-qr">Download QR code only</button></p>
          <p style="color:var(--mute);font-size:15px">The card is A6 size (10.5 × 14.8 cm) at print quality. Any print shop can print it, or print it at home on card.</p>
        </div>
      </div>
      <div class="pmcta">
        <div><h2>Turn those reviews into more bookings</h2><p>Share your best reviews as branded posts every month: they're the posts that win new customers. Our Post Packs start at ${rands(450)} a month, no contract.</p></div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-start"><a class="btn acc" href="/post-packs">See Post Packs</a><a class="btn" href="${waLink(`Hi ${NAME}, I made a review card and I'd like to know more about Post Packs.`)}" target="_blank" rel="noopener">Ask on WhatsApp</a></div>
      </div>
    </div>
  </div>
</section>
${band("More free tools", "Make 3 posts for your business, or a QR menu and price list, in under 2 minutes.", "/free-post-maker", "Try the free post maker")}
<script src="/vendor/qrcode.js?v=${ver("vendor/qrcode.js")}" defer></script>
<script src="/menu-core.js?v=${ver("menu-core.js")}" defer></script>
<script src="/review-card.js?v=${ver("review-card.js")}" defer></script>
` });

const GAMES = [
  ["zombie-party", "Zombie Block Party", "Likes send zombies with the viewer's name, gifts buy weapons and medkits, and the chat votes on the next night. Bosses, revives and a top-fans recap."],
  ["snow-day", "Snow Day Stadium", "The whole LIVE clears a snowed-in pitch before kick-off. Likes and comments grab shovels, gifts bring snowblowers, saboteurs make it snow again."],
  ["bomb-run", "Bomb Run", "A runner dodges bombs level by level. Viewers help or sabotage with gifts: shields, speed boosts, skips and mega gifts with their name on screen."],
  ["goal-rush", "Goal Rush", "Viewers comment 1 to 4 to join a team, likes push the ball, gifts fire power shots. First team to 3 goals wins, with a live table of top fans."],  ["last-stand", "Last Stand Arena", "Viewers comment to spawn into the arena as fighters. Likes heal, gifts upgrade weapons and bring fighters back, and the last one standing wins the round."],
];
// The TikTok LIVE games have their own look: a standalone page for streamers, not the agency layout.
const gamesUrl = `${SITE_URL}/tiktok-games`;
pages["tiktok-games.html"] = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>HQ Live Games · Interactive games for your TikTok LIVE</title>
<meta name="description" content="Four interactive TikTok LIVE games where viewers play with likes, comments and gifts. Works in TikTok LIVE Studio and OBS. Free 7-day trial, nothing to install.">
<link rel="canonical" href="${gamesUrl}">
<meta property="og:type" content="website"><meta property="og:title" content="HQ Live Games: your viewers play, your LIVE grows">
<meta property="og:description" content="Interactive games for TikTok LIVE. Free 7-day trial."><meta property="og:url" content="${gamesUrl}">
<meta property="og:image" content="${SITE_URL}/img/games/zombie-party.webp"><meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#0a0a12">
<link rel="icon" href="/hqlive-icon.svg">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;700&family=Inter:wght@400;600&display=swap" rel="stylesheet">
<style>
:root{--bg:#0a0a12;--card:#141424;--line:#ffffff1a;--ink:#f4f4fb;--mute:#a3a3c2;--a:#b6ff3b;--b:#ff3dbe;--c:#3de3ff}
*{box-sizing:border-box}[hidden]{display:none!important}html{scroll-behavior:smooth}body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.6 Inter,system-ui,sans-serif;overflow-x:hidden}
a{color:inherit}h1,h2,h3{font-family:"Space Grotesk",Inter,sans-serif;line-height:1.05;margin:0 0 .4em;letter-spacing:-.02em}
.w{max-width:1180px;margin:auto;padding:0 22px}
header{position:sticky;top:0;z-index:5;background:#0a0a12cc;backdrop-filter:blur(12px);border-bottom:1px solid var(--line)}
header .w{display:flex;align-items:center;gap:22px;height:66px}.logo{font:700 21px "Space Grotesk",sans-serif;text-decoration:none;display:flex;align-items:center;gap:10px}
.logo img{height:25px;width:auto;display:block}.logo span{font:700 12px "Space Grotesk",sans-serif;letter-spacing:.14em;color:#0a0a12;background:var(--a);padding:4px 9px;border-radius:999px}
nav{display:flex;gap:20px;margin-left:auto;font-weight:600;font-size:15px}nav a{text-decoration:none;color:var(--mute)}nav a:hover{color:var(--ink)}
.btn{display:inline-flex;align-items:center;gap:8px;padding:14px 24px;border-radius:999px;font-weight:700;text-decoration:none;border:2px solid var(--line);background:none;color:var(--ink);font-size:16px;cursor:pointer}
.btn.go{background:var(--a);color:#0a0a12;border-color:var(--a)}.btn.go:hover{filter:brightness(1.08)}.btn.sm{padding:9px 16px;font-size:14px}
.hero{position:relative;padding:80px 0 60px}.hero:before{content:"";position:absolute;inset:-200px -20% auto;height:700px;background:radial-gradient(closest-side,#ff3dbe33,transparent),radial-gradient(closest-side at 80% 40%,#3de3ff2e,transparent);z-index:-1}
.hg{display:grid;grid-template-columns:1.05fr 1fr;gap:40px;align-items:center}
.tag{display:inline-block;padding:6px 14px;border-radius:999px;border:1px solid var(--line);color:var(--a);font-weight:600;font-size:14px;margin-bottom:18px}
h1{font-size:clamp(42px,6.4vw,80px)}h1 em{font-style:normal;background:linear-gradient(90deg,var(--a),var(--c),var(--b));-webkit-background-clip:text;background-clip:text;color:transparent}
.lead{font-size:20px;color:var(--mute);max-width:560px}.ctas{display:flex;gap:12px;flex-wrap:wrap;margin-top:28px}
.phones{position:relative;height:560px}.ph{position:absolute;width:250px;border-radius:30px;border:6px solid #23233a;box-shadow:0 30px 80px #0009;overflow:hidden;background:#000}
.ph img{display:block;width:100%;height:auto}.ph:nth-child(1){left:0;top:50px;transform:rotate(-8deg)}.ph:nth-child(2){left:50%;top:0;transform:translateX(-50%);z-index:2}.ph:nth-child(3){right:0;top:60px;transform:rotate(8deg)}
.stats{display:flex;gap:28px;flex-wrap:wrap;margin-top:34px;color:var(--mute);font-size:15px}.stats b{display:block;color:var(--ink);font:700 26px "Space Grotesk",sans-serif}
section{padding:80px 0}.sh{max-width:680px;margin-bottom:36px}.sh h2{font-size:clamp(32px,4.4vw,52px)}.sh p{color:var(--mute);font-size:18px}
.games{display:grid;grid-template-columns:repeat(4,1fr);gap:20px}
.g{background:var(--card);border:1px solid var(--line);border-radius:24px;overflow:hidden;text-decoration:none;display:flex;flex-direction:column;transition:transform .2s,border-color .2s}
.g:hover{transform:translateY(-4px);border-color:var(--a)}.g img{width:100%;height:auto;aspect-ratio:9/16;display:block}
.g div{padding:18px}.g h3{font-size:22px}.g p{color:var(--mute);font-size:15px;margin:0 0 12px}.g span{color:var(--a);font-weight:700;font-size:15px}
.how{display:grid;grid-template-columns:repeat(3,1fr);gap:20px}.st{background:var(--card);border:1px solid var(--line);border-radius:24px;padding:28px}
.st b{display:grid;place-items:center;width:44px;height:44px;border-radius:12px;background:var(--b);color:#fff;font:700 20px "Space Grotesk";margin-bottom:16px}.st p{color:var(--mute);margin:0}
.acts{display:grid;grid-template-columns:repeat(5,1fr);gap:14px}.ac{border:1px solid var(--line);border-radius:18px;padding:18px;text-align:center}.ac div{font-size:34px}.ac small{display:block;color:var(--mute);font-size:14px}
.plans{display:grid;grid-template-columns:repeat(3,1fr);gap:20px;align-items:stretch}
.pl{background:var(--card);border:1px solid var(--line);border-radius:26px;padding:30px;display:flex;flex-direction:column;gap:6px}.pl.hot{border:2px solid var(--a);box-shadow:0 0 60px #b6ff3b22}
.pl .pr{font:700 34px "Space Grotesk",sans-serif}.pl .pr small{font-size:16px;color:var(--mute);font-weight:500}.pl ul{list-style:none;padding:0;margin:14px 0 22px;flex:1;color:var(--mute)}
.pl li{padding:7px 0}.pl li:before{content:"✓";color:var(--a);font-weight:700;margin-right:10px}.pl .btn{justify-content:center;margin-top:8px}
.trial{background:linear-gradient(135deg,#1b1030,#0d1a2a);border:1px solid var(--line);border-radius:32px;padding:44px;display:grid;grid-template-columns:1fr 1fr;gap:40px}
form{display:grid;gap:14px}label{font-weight:600;font-size:14px;display:block;margin-bottom:6px}
input{width:100%;padding:14px 16px;border-radius:14px;border:1px solid var(--line);background:#0a0a12;color:var(--ink);font:inherit}input:focus{outline:2px solid var(--a);border-color:transparent}
.hp{position:absolute;left:-9999px}.fmsg{color:var(--b);min-height:1em;margin:0}.tlinks{background:#0a0a12;border-radius:18px;padding:22px}.tlinks a{color:var(--c);word-break:break-all}.tlinks h3{color:var(--a)}
.faq details{border-bottom:1px solid var(--line);padding:18px 0}.faq summary{cursor:pointer;font-weight:700;font-size:18px}.faq p{color:var(--mute);margin:10px 0 0}
footer{border-top:1px solid var(--line);padding:34px 0;color:var(--mute);font-size:14px}footer .w{display:flex;gap:20px;flex-wrap:wrap;justify-content:space-between}
@media (max-width:900px){nav{display:none}.hg,.trial{grid-template-columns:1fr}.phones{height:440px}.ph{width:190px}.games,.how,.plans{grid-template-columns:1fr 1fr}.acts{grid-template-columns:repeat(3,1fr)}}
@media (max-width:560px){.games,.how,.plans{grid-template-columns:1fr}.phones{height:380px}.ph{width:160px}.trial{padding:26px}}
</style>
</head>
<body>
<header><div class="w"><a class="logo" href="/tiktok-games" aria-label="HQ Live Games"><img src="/hqlive-logo-light.svg" width="120" height="25" alt="HQ Live"><span>GAMES</span></a>
<nav><a href="#games">Games</a><a href="#how">How it works</a><a href="#pricing">Pricing</a><a href="#faq">FAQ</a></nav>
<a class="btn go sm" href="#trial">Free trial</a></div></header>
<main>
<div class="hero"><div class="w hg">
  <div>
    <span class="tag">For TikTok LIVE streamers and agencies</span>
    <h1>Your viewers play.<br><em>Your LIVE grows.</em></h1>
    <p class="lead">Put a game on your LIVE and every like, comment, follow, share and gift does something on screen, with the viewer's name on it. It gives viewers a reason to stay, tap and send gifts.</p>
    <div class="ctas"><a class="btn go" href="#trial">Start your free 7-day trial</a><a class="btn" href="/tiktok/zombie-party/">Watch a demo</a></div>
    <div class="stats"><div><b>5</b>games ready to go LIVE</div><div><b>0</b>downloads or apps</div><div><b>7 days</b>free, no card</div></div>
  </div>
  <div class="phones" aria-hidden="true">
    <div class="ph"><img src="/img/games/goal-rush.webp" alt=""></div>
    <div class="ph"><img src="/img/games/zombie-party.webp" alt=""></div>
    <div class="ph"><img src="/img/games/bomb-run.webp" alt=""></div>
  </div>
</div></div>

<section id="games"><div class="w">
  <div class="sh"><h2>Pick your game</h2><p>Every demo plays by itself with a bot crowd, so you can see it working before you sign up.</p></div>
  <div class="games">
    ${GAMES.map(([id, n, d]) => `<a class="g" href="/tiktok/${id}/"><img src="/img/games/${id}.webp" width="540" height="960" alt="${n} running on a TikTok LIVE" loading="lazy"><div><h3>${n}</h3><p>${d}</p><span>Play the demo →</span></div></a>`).join("\n    ")}
  </div>
</div></section>

<section><div class="w">
  <div class="sh"><h2>Everything your viewers do counts</h2><p>The games react to your whole LIVE, live, with names and avatars on screen.</p></div>
  <div class="acts">
    <div class="ac"><div>❤️</div><b>Likes</b><small>spawn players, push the ball, fill the goal</small></div>
    <div class="ac"><div>💬</div><b>Comments</b><small>join teams, vote, power up the hero</small></div>
    <div class="ac"><div>➕</div><b>Follows</b><small>trigger bonuses on screen</small></div>
    <div class="ac"><div>↗️</div><b>Shares</b><small>revive, rescue and boost</small></div>
    <div class="ac"><div>🎁</div><b>Gifts</b><small>weapons, power shots, mega moments</small></div>
  </div>
</div></section>

<section id="how"><div class="w">
  <div class="sh"><h2>LIVE in three steps</h2></div>
  <div class="how">
    <div class="st"><b>1</b><h3>Start your trial</h3><p>Enter your TikTok username below. You get your game links straight away.</p></div>
    <div class="st"><b>2</b><h3>Add the game</h3><p>In TikTok LIVE Studio or OBS, add the link as a source at 1080 × 1920.</p></div>
    <div class="st"><b>3</b><h3>Go LIVE</h3><p>The game connects to your LIVE by itself and reacts to everything your viewers do.</p></div>
  </div>
</div></section>

<section id="pricing"><div class="w">
  <div class="sh"><h2>Simple pricing</h2><p>Try everything free for 7 days, then keep playing monthly. No contract, so you can stop any month.</p></div>
  <div class="plans">
    <div class="pl"><h3>Free trial</h3><div class="pr">Free <small>for 7 days</small></div><ul><li>All 5 games</li><li>Your own game links</li><li>No card, no download</li></ul><a class="btn" href="#trial">Start free</a></div>
    <div class="pl hot"><h3>Streamer</h3><div class="pr">R299 <small>/ month</small></div><ul><li>All 5 games on your LIVE</li><li>New games as we release them</li><li>Help on WhatsApp</li></ul>${ppBtn(299, "Pay R299 with PayPal", "btn go")}<a class="btn" href="${waLink(`Hi ${NAME}, I'd like the Streamer plan for the TikTok LIVE games.`)}" target="_blank" rel="noopener">Ask on WhatsApp</a></div>
    <div class="pl"><h3>Agency</h3><div class="pr">R1,900 <small>/ month</small></div><ul><li>Up to 10 creators</li><li>All games for every creator</li><li>We set it up for your team</li></ul>${ppBtn(1900, "Pay R1,900 with PayPal")}<a class="btn" href="${waLink(`Hi ${NAME}, I run a TikTok LIVE agency and I'd like the Agency plan for the games.`)}" target="_blank" rel="noopener">Talk to us</a></div>
  </div>
  <div class="pl" style="margin-top:18px;flex-direction:row;flex-wrap:wrap;align-items:center;gap:18px"><div style="flex:1;min-width:260px"><h3>Your own branded game</h3><p style="margin:6px 0 0;color:var(--mute)">Pick one of our games and we make it yours: your name and logo on the title screen, your colours, your own gift and like actions. Ready in about 5 working days, with 3 months of the Streamer plan included.</p></div><div class="pr">R2,500 <small>once-off</small></div>${ppBtn(2500, "Pay R2,500 with PayPal")}<a class="btn" href="${waLink(`Hi ${NAME}, I'd like my own branded TikTok LIVE game.`)}" target="_blank" rel="noopener">Ask on WhatsApp</a></div>
  <p style="color:var(--mute);font-size:14px;margin-top:16px">${PP_NOTE} After paying, send us your TikTok username on WhatsApp (${WHATSAPP_SHOW}) and we'll switch your plan on.</p>
</div></section>

<section id="trial"><div class="w"><div class="trial">
  <div><h2 style="font-size:clamp(30px,4vw,46px)" id="trialH">Start your free 7-day trial</h2><p style="color:var(--mute)" id="trialP">Enter your TikTok username and you'll get links to all five games, ready to add to your LIVE. No card needed.</p><div id="inviteBox" class="tlinks" hidden></div></div>
  <div>
    <form id="trialForm" novalidate>
      <div><label for="t-user">TikTok username</label><input id="t-user" name="username" required maxlength="60" placeholder="@yourname" autocomplete="off"></div>
      <div><label for="t-name">Your name</label><input id="t-name" name="name" autocomplete="name" required maxlength="100"></div>
      <div><label for="t-email">Email</label><input id="t-email" name="email" type="email" autocomplete="email" required maxlength="200"></div>
      <div class="hp" aria-hidden="true"><label for="t-web">Leave this empty</label><input id="t-web" name="website" tabindex="-1" autocomplete="off"></div>
      <p class="fmsg" id="tmsg" role="status" aria-live="polite"></p>
      <button class="btn go" type="submit" style="justify-content:center">Get my game links</button>
    </form>
    <div id="trialLinks" class="tlinks" hidden></div>
  </div>
</div></div></section>

<section id="faq" class="faq"><div class="w" style="max-width:820px">
  <div class="sh"><h2>Questions</h2></div>
  <details><summary>Do I need to download anything?</summary><p>No. Each game is a link you add to TikTok LIVE Studio or OBS. It runs in the browser source and connects to your LIVE by itself.</p></details>
  <details><summary>Does it work on a phone LIVE?</summary><p>The games are made for TikTok LIVE Studio or OBS on a computer, where you can add a link or browser source. You can try every demo on your phone.</p></details>
  <details><summary>What happens after the 7 days?</summary><p>The games stop connecting to your LIVE. Pick a plan, pay with PayPal, and send us your username on WhatsApp to keep playing.</p></details>
  <details><summary>I run an agency. Can my creators all use it?</summary><p>Yes. The Agency plan covers up to 10 creators, and we set them all up for you. Talk to us on WhatsApp.</p></details>
</div></section>
</main>
<footer><div class="w"><span style="display:flex;align-items:center;gap:12px"><img src="/hqlive-logo-light.svg" width="96" height="20" alt="HQ Live" style="height:20px;width:auto">© ${new Date().getFullYear()} HQ Live Games · <a href="/">hqlive main site</a></span><span><a href="${waLink(`Hi ${NAME}, I have a question about the TikTok LIVE games.`)}" target="_blank" rel="noopener">WhatsApp ${WHATSAPP_SHOW}</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a></span></div></footer>
<script src="/site.js?v=${JS_V}" defer></script>
</body>
</html>
`;

pages["404.html"] = layout({ path: "", title: "Page not found", desc: "This page doesn't exist.", body: `
<div class="wrap nf">
  <h1>This page doesn't exist.</h1>
  <p>The link may be old, or the address mistyped. These might help:</p>
  <div class="ctas"><a class="btn pri" href="/">Go to the home page</a><a class="btn" href="/contact">Contact us</a></div>
</div>
` });

mkdirSync(here("../public/guides"), { recursive: true });
for (const [file, html] of Object.entries(pages)) writeFileSync(here(`../public/${file}`), html);
console.log("Built", Object.keys(pages).join(", "));
