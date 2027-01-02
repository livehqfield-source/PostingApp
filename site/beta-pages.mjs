// Builds the six product beta pages: public/beta/<slug>/index.html.
// Run: node site/beta-pages.mjs   (the pages are committed; the script is here for edits)
// An email is all it takes: /beta/access.js posts it to /api/beta/access and opens the page.
import { mkdirSync, writeFileSync } from "node:fs";

const BASE = "https://hqlive.hq-live-639.workers.dev";
const WEEK = "Monday 4 to Sunday 10 January 2027";

const P = [
  {
    slug: "stockly", key: "stockly", video: "stockly", name: "Stockly", full: "/apps/stockly/",
    h1: "Know what’s in the house.", lead: "One shared list for the whole home: what you have, what’s about to expire and what to buy.",
    what: [["Use it before it goes off", "Stockly puts what expires first at the top."], ["A shopping list that writes itself", "Low and finished things go straight on it."], ["The whole house in sync", "Everyone sees the same list, and who used what."]],
    steps: ["Open Stockly and make a free household account.", "Add a few things from your fridge and cupboards.", "Invite someone you live with, and use it for the week."],
  },
  {
    slug: "ringza", key: "ringza", video: "ringza", name: "Ringza", full: "/apps/ringza/",
    h1: "Never lose a missed call.", lead: "Miss a call and Ringza texts the caller back in seconds, answers their questions and books them in.",
    what: [["Texts back every missed call", "The caller hears from you while you’re still busy."], ["Answers from your own setup", "Prices, hours and questions, the way you wrote them."], ["Books them in", "The customer picks a time. You just see the booking."]],
    steps: ["Open Ringza and set up your business.", "Add your prices, hours and common questions in Setup.", "Play a customer in the Try it tab: miss a call, ask a price, book."],
  },
  {
    slug: "slotza", key: "slotza", video: "slotza", name: "Slotza", full: "/apps/slotza/",
    h1: "Bookings that fill themselves.", lead: "Your own booking page. Customers pick a free time and book themselves in, day or night.",
    what: [["Your own booking link", "Share it on WhatsApp, in your bio or on Google."], ["Only free times show", "No double bookings, no back-and-forth."], ["Everything in one diary", "Customers can cancel themselves, with no phone call."]],
    steps: ["Open Slotza and make your account.", "Add your services, prices and opening hours.", "Share your booking link, and book yourself in to see it work."],
  },
  {
    slug: "multi-chat", key: "multichat", video: "multichat", name: "Multi-chat", full: "/multi-chat/",
    h1: "Every chat. One window.", lead: "TikTok LIVE, Twitch, YouTube and Kick chat together, with every platform’s viewers added up.",
    what: [["Four platforms, one chat", "Each message is tagged with where it came from."], ["Never miss a new face", "First-time chatters and gifts get their own tabs."], ["Put a message on stream", "Tap it and it pops up in OBS."]],
    steps: ["Open Multi-chat and add your channels in Setup.", "Connecting TikTok? Setup asks for your tester code.", "Add it to OBS as a dock, and stream with it this week."],
  },
  {
    slug: "tiktok-games", key: "games", video: "tiktok-games", name: "TikTok LIVE games", full: "/hub/#games",
    h1: "Your viewers play. You stream.", lead: "Games your chat controls. Comments, likes and gifts move the action, with viewers’ names on screen.",
    what: [["Chat plays the game", "Comment to join, tap to push, gift for power-ups."], ["A test crowd built in", "Try every game before you go live."], ["Works where you stream", "Add it to OBS or TikTok LIVE Studio as a browser source."]],
    steps: ["Add your TikTok username below: the games switch on for it.", "Open a game and test it with the built-in simulator.", "Add it to OBS or TikTok LIVE Studio, and go live."],
  },
  {
    slug: "overlays", key: "overlays", video: "overlays", name: "Overlays", full: "/hub/#overlays",
    h1: "Look pro from your first LIVE.", lead: "Matching scenes, alerts and widgets for TikTok LIVE Studio and OBS. Paste one link and go.",
    what: [["Full matching sets", "Starting soon, BRB, alerts, goals and more in each theme."], ["Alerts with your viewer’s name", "Every follow and gift, big on screen."], ["One link", "Works in TikTok LIVE Studio and OBS."]],
    steps: ["Copy your beta key below: it unlocks every theme’s Advanced version.", "Open Overlays, pick a theme and paste the key into Theme key.", "Copy your link into OBS or TikTok LIVE Studio."],
  },
];

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const page = (p) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(p.name)} beta: free for the beta week, ${WEEK}</title>
<meta name="description" content="${esc(p.lead)} Free beta access with just your email, ${WEEK}.">
<link rel="canonical" href="${BASE}/beta/${p.slug}/">
<meta property="og:title" content="${esc(p.name)} beta">
<meta property="og:description" content="${esc(p.lead)}">
<meta property="og:image" content="${BASE}/video/beta/${p.video}.jpg">
<link rel="icon" href="/hqlive-icon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Sofia+Sans+Extra+Condensed:wght@200;400&family=Barlow:wght@300;400&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/beta/beta.css">
</head>
<body data-product="${p.key}" data-name="${esc(p.name)}">
<a class="skip" href="#main">Skip to the page</a>
<header class="nav">
  <div class="container">
    <a class="mark" href="/beta/${p.slug}/">${esc(p.name)} beta</a>
    <nav class="nav-links" aria-label="${esc(p.name)} beta">
      <a class="btn" href="/">View full site</a>
    </nav>
  </div>
</header>

<main id="main">
  <section class="hero" aria-labelledby="h1">
    <div class="container">
      <div>
        <p class="kicker">${esc(p.name)} beta · free</p>
        <h1 id="h1">${esc(p.h1)}</h1>
        <p class="lead">${esc(p.lead)}</p>
        <p class="week"><b>Beta week</b> ${WEEK}</p>
        <a class="btn full-site" href="/">View full site</a>
      </div>
      <div class="claim" id="gate">
        <form id="af" novalidate>
          <div class="field"><label for="ae">Your email</label><input type="email" id="ae" maxlength="120" autocomplete="email" inputmode="email" required></div>
          <label class="tick"><input type="checkbox" id="an"><span>Email me when ${esc(p.name)} launches, and about other HQ Live products. Unsubscribe any time.</span></label>
          <input class="hp" type="text" id="aw" tabindex="-1" autocomplete="off" aria-hidden="true">
          <button class="btn btn--primary" type="submit" id="ago">Get beta access</button>
          <p class="msg" id="amsg" role="alert"></p>
          <p class="fine">Access opens as soon as you press the button. We use your email to run the beta and ask for your feedback, and only send launch news if you tick the box.</p>
        </form>
      </div>
    </div>
  </section>

  <section class="sec access" id="access" aria-labelledby="inH" hidden>
    <div class="container">
      <div class="sec-head"><h2 id="inH">You’re in.</h2><p>Free for the beta week, ${WEEK}.</p></div>
      <div class="access-grid">
        <div>
          <ol class="steps-list">${p.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
          <div id="extra"></div>
          <div class="row"><a class="btn btn--primary" id="open" href="${p.full}">Open ${esc(p.name)}</a><a class="btn" href="/">View full site</a></div>
          <p class="fine">Your tester code: <span class="code inline" id="code"></span> Keep it: it opens this page again and your feedback chats.</p>
          <div class="days">
            <div><b>Day 1</b><p>What you tried first, and anything that broke.</p></div>
            <div><b>Day 3</b><p>What’s missing, and what would make it a daily habit.</p></div>
            <div><b>Day 7</b><p>Would you recommend it, and what we should fix first.</p></div>
          </div>
          <p class="fine">Two questions each time, on separate days. <a id="fb" href="/beta/feedback/">Your feedback page</a></p>
        </div>
        <figure class="vid">
          <video src="/video/beta/${p.video}.mp4" poster="/video/beta/${p.video}.jpg" controls muted playsinline preload="none" width="360" height="640"></video>
          <figcaption>${esc(p.name)} working, with a demo business and example data.</figcaption>
        </figure>
      </div>
    </div>
  </section>

  <section class="sec" aria-labelledby="wH">
    <div class="container">
      <div class="sec-head"><h2 id="wH">What it does</h2><p><a href="/">View full site</a></p></div>
      <ul class="prods">${p.what.map(([h, d], i) => `<li><span class="left num">${String(i + 1).padStart(2, "0")}</span><div><h3>${esc(h)}</h3><p>${esc(d)}</p></div></li>`).join("")}</ul>
    </div>
  </section>
</main>

<footer class="foot">
  <div class="container">
    <div>
      <a class="mark" href="/beta/${p.slug}/">${esc(p.name)} beta</a>
      <p>${esc(p.name)} is made by HQ Live. Not made by, or connected to, TikTok, Twitch, Kick or YouTube.</p>
    </div>
    <ul>
      <li><a href="/">View full site</a></li>
      <li><a href="https://wa.me/27674072899" target="_blank" rel="noopener">WhatsApp us</a></li>
      <li><a href="/privacy">Privacy</a></li>
    </ul>
  </div>
</footer>
<script src="/beta/access.js" defer></script>
</body>
</html>
`;

for (const p of P) {
  mkdirSync(`public/beta/${p.slug}`, { recursive: true });
  writeFileSync(`public/beta/${p.slug}/index.html`, page(p));
}
console.log("beta pages:", P.map((p) => p.slug).join(", "));
