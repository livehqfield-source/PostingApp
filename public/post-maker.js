// The free post maker on /free-post-maker: draws 3 branded posts (1080x1350) in the browser.
// Same themes and wording as tools/postpack.mjs. Nothing is uploaded; downloads are PNGs.
(() => {
  const $ = (s) => document.querySelector(s);
  const W = 1080, H = 1350;
  const SERIF = "'Playfair Display', Georgia, serif", CONDENSED = "Oswald, Impact, sans-serif", BLOCK = "'Archivo Black', Impact, sans-serif";
  const THEMES = {
    hair: { bg: "#2b1d22", fg: "#fbf3f1", acc: "#d98ba0", font: SERIF, w: 700 },
    barber: { bg: "#14110f", fg: "#f3ede4", acc: "#c9a227", font: CONDENSED, w: 700 },
    beauty: { bg: "#2a1f2d", fg: "#fbf5f8", acc: "#c98bb9", font: SERIF, w: 700 },
    nails: { bg: "#3a1530", fg: "#fff4fa", acc: "#ff7eb6", font: SERIF, w: 700 },
    fitness: { bg: "#0e1116", fg: "#eef2f6", acc: "#e4572e", font: BLOCK, w: 400 },
    food: { bg: "#1d1a16", fg: "#f7f1e6", acc: "#e0a64a", font: SERIF, w: 700 },
    cleaning: { bg: "#0f2a3a", fg: "#f1f8fb", acc: "#4cc3d9", font: BLOCK, w: 400 },
    trades: { bg: "#1b1f24", fg: "#f4f4f2", acc: "#f2b632", font: BLOCK, w: 400 },
    general: { bg: "#151a2e", fg: "#f3f4fa", acc: "#6c8cff", font: BLOCK, w: 400 },
  };
  const COPY = {
    hair: [["New year, new hair", "Start the year with a fresh look", "January slots are open. Book yours before they fill up."], ["Hair tip", "Heat protection, every time", "A heat protectant before blow-drying or straightening keeps your colour brighter and your ends healthier."], ["Book in 30 seconds", "Cuts · Colour · Styling", "Message us to book your next appointment."]],
    barber: [["New year, fresh cut", "Walk into the new year sharp", "January chairs are filling up. Book your cut today."], ["Barber tip", "Fade looking fuzzy?", "A clean-up every 2–3 weeks keeps a fade crisp. Book your touch-up before it grows out."], ["Book your chair", "Cuts · Fades · Beards", "Message us to lock in your time."]],
    beauty: [["New year glow", "Treat yourself to a fresh start", "January bookings are open. Message us for your slot."], ["Skin tip", "SPF is the best anti-ageing step", "Wear sunscreen every day, even when it's cloudy. Your skin will thank you."], ["Your time to relax", "Facials · Brows · Lashes", "Message us to book your treatment."]],
    nails: [["New year nails", "Start the year polished", "January bookings are open. Grab your slot early."], ["Nail tip", "Make your manicure last", "Cuticle oil every night and gloves for washing up help your nails stay perfect for longer."], ["Book your set", "Gel · Acrylic · Nail art", "Message us to book your next set."]],
    fitness: [["New year, stronger you", "Your goals start in January", "Ready to start? Message us and we'll help you get going."], ["Training tip", "Consistency beats intensity", "Three steady sessions a week will take you further than one hard week and a month off."], ["Start today", "Train with people who care", "Message us to book your first session."]],
    food: [["Cheers to the new year", "Your new favourite table", "Book a table or pop in. We'd love to see you."], ["Did you know?", "Booking ahead saves the wait", "Weekends get busy. Message us to reserve your table."], ["Come hungry", "Fresh food, good company", "Message us to book your table."]],
    cleaning: [["New year, clean slate", "Start the year spotless", "Book your January clean and walk into a fresh home."], ["Cleaning tip", "Top to bottom, always", "Dust high surfaces first and do floors last, so dust doesn't land on what you've already cleaned."], ["Free up your weekend", "Homes · Offices · Deep cleans", "Message us for a quote."]],
    trades: [["New year, sorted", "Get those jobs done in January", "Message us now to book your job in early."], ["Pro tip", "Small problems get expensive", "Fixing a small leak or fault early costs far less than repairing the damage later."], ["Reliable and on time", "Quotes · Repairs · Installs", "Message us for a quote."]],
    general: [["Happy new year", "Thank you for an amazing year", "We can't wait to see you in the new year."], ["Good to know", "We're here to help", "Questions? Send us a message any time and we'll get back to you."], ["Get in touch", "Let's make this year great", "Message us to get started."]],
  };

  const lines = (x, text, max) => {
    const out = [];
    for (const para of String(text).split("\n")) {
      let cur = "";
      for (const w of para.split(/\s+/)) {
        const t = cur ? cur + " " + w : w;
        if (cur && x.measureText(t).width > max) { out.push(cur); cur = w; } else cur = t;
      }
      out.push(cur);
    }
    return out;
  };
  // Shrinks the font until the text fits in maxLines.
  const fit = (x, text, font, w, size, max, maxLines) => {
    let ls;
    for (; size > 40; size -= 4) { x.font = `${w} ${size}px ${font}`; ls = lines(x, text, max); if (ls.length <= maxLines) break; }
    return { ls, size };
  };
  const rr = (x, X, Y, w, h, r) => { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); x.fill(); };
  const pill = (x, text, X, Y, bg, fg) => {
    x.font = "700 30px Inter, sans-serif"; x.letterSpacing = "3px";
    const t = text.toUpperCase(), w = x.measureText(t).width + 44;
    x.fillStyle = bg; rr(x, X, Y, w, 58, 29); x.fillStyle = fg; x.textBaseline = "middle"; x.fillText(t, X + 22, Y + 30);
    x.letterSpacing = "0px"; x.textBaseline = "alphabetic";
  };
  const para = (x, text, X, Y, max, size, color, lh = 1.4) => {
    x.font = `400 ${size}px Inter, sans-serif`; x.fillStyle = color;
    const ls = lines(x, text, max); ls.forEach((l, i) => x.fillText(l, X, Y + size + i * size * lh)); return Y + ls.length * size * lh;
  };
  const head = (x, text, t, X, Y, max, size, maxLines, color) => {
    const { ls, size: s } = fit(x, text, t.font, t.w, size, max, maxLines); x.fillStyle = color;
    ls.forEach((l, i) => x.fillText(l, X, Y + s * 0.9 + i * s * 1.04)); return Y + ls.length * s * 1.04;
  };
  const foot = (x, b, t) => {
    const { ls, size } = fit(x, b.name, t.font, t.w, 52, 560, 1);
    x.fillStyle = t.fg; x.fillText(ls[0], 96, H - 124);
    x.font = "400 28px Inter, sans-serif"; x.globalAlpha = .75; x.fillText(b.city, 96, H - 84 + 0 * size); x.globalAlpha = 1;
    if (b.contact) { x.font = "600 32px Inter, sans-serif"; x.fillStyle = t.acc; x.textAlign = "right"; x.fillText(b.contact, W - 96, H - 84); x.textAlign = "left"; }
    x.font = "400 20px Inter, sans-serif"; x.globalAlpha = .45; x.fillStyle = t.fg; x.textAlign = "center"; x.fillText("Made with the free post maker by HQ Live", W / 2, H - 28); x.textAlign = "left"; x.globalAlpha = 1;
  };
  function draw(cv, b, i) {
    const x = cv.getContext("2d"), t = { ...(THEMES[b.niche] || THEMES.general) };
    if (b.accent) t.acc = b.accent;
    const [kick, h, sub] = COPY[b.niche][i];
    x.fillStyle = t.bg; x.fillRect(0, 0, W, H);
    if (i === 0) {
      pill(x, kick, 96, 230, t.acc, t.bg);
      const y = head(x, h, t, 96, 320, 888, 128, 3, t.fg);
      x.globalAlpha = .92; para(x, sub, 96, y + 20, 860, 42, t.fg); x.globalAlpha = 1;
      x.fillStyle = t.acc; x.fillRect(0, H - 266, W, 16);
    } else if (i === 1) {
      // measure first, then centre the card
      const pad = 72, cw = W - 192, inner = cw - pad * 2;
      const hf = fit(x, h, t.font, t.w, 96, inner, 3); x.font = "400 40px Inter, sans-serif"; const sl = lines(x, sub, inner);
      const ch = pad + 58 + 28 + hf.ls.length * hf.size * 1.04 + 30 + sl.length * 56 + pad, cy = (H - 140 - ch) / 2;
      x.fillStyle = "rgba(0,0,0,.25)"; rr(x, 104, cy + 24, cw - 16, ch, 48); x.fillStyle = t.fg; rr(x, 96, cy, cw, ch, 48);
      pill(x, kick, 96 + pad, cy + pad, t.acc, t.bg);
      const y = head(x, h, t, 96 + pad, cy + pad + 86, inner, 96, 3, t.bg);
      para(x, sub, 96 + pad, y + 10, inner, 40, t.bg);
    } else {
      x.fillStyle = t.acc; x.fillRect(0, 0, W, 640);
      const hl = h.split(" · ").join("\n"); const f = fit(x, hl, t.font, t.w, 112, 888, 4);
      x.fillStyle = t.bg; f.ls.forEach((l, k) => x.fillText(l, 96, 640 - 90 - (f.ls.length - 1 - k) * f.size * 1.04));
      pill(x, kick, 96, 710, t.fg, t.bg);
      x.globalAlpha = .92; para(x, sub, 96, 800, 860, 42, t.fg); x.globalAlpha = 1;
    }
    foot(x, b, t);
  }

  const form = $("#pm-form"), out = $("#pm-out");
  if (!form) return;
  let cur = null;
  const read = () => {
    const d = new FormData(form);
    return { name: (d.get("name") || "").trim() || "Your Business", niche: d.get("niche") || "general", city: (d.get("city") || "").trim(), contact: (d.get("contact") || "").trim(), accent: d.get("custom") ? d.get("accent") : "" };
  };
  async function render() {
    cur = read();
    try { await Promise.all(["700 60px 'Playfair Display'", "700 60px Oswald", "400 60px 'Archivo Black'", "400 30px Inter", "700 30px Inter"].map((f) => document.fonts.load(f))); } catch { }
    out.querySelectorAll("canvas").forEach((cv, i) => draw(cv, cur, i));
    out.hidden = false;
  }
  form.addEventListener("submit", (e) => { e.preventDefault(); render().then(() => out.scrollIntoView({ behavior: "smooth", block: "start" })); });
  form.addEventListener("input", () => { if (!out.hidden) render(); });
  out.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-dl]"); if (!btn) return;
    const i = +btn.dataset.dl, cv = out.querySelectorAll("canvas")[i];
    const slug = (cur.name || "post").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "post";
    const a = document.createElement("a"); a.download = `${slug}-post-${i + 1}.png`; a.href = cv.toDataURL("image/png"); a.click();
  });
  // "Make me 12 a month" form: goes to the normal website enquiries (/api/leads)
  const lf = $("#pm-lead");
  if (lf) lf.addEventListener("submit", async (e) => {
    e.preventDefault();
    const d = new FormData(lf), msg = $("#pm-msg"), b = cur || read(), btn = lf.querySelector("button");
    if (!/^\S+@\S+\.\S+$/.test(d.get("email") || "")) { msg.textContent = "Please check your email address."; return; }
    btn.disabled = true; btn.textContent = "Sending…";
    try {
      const r = await fetch("/api/leads", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
        name: d.get("name") || b.name, business: b.name, email: d.get("email"), phone: d.get("phone") || "", services: ["Post Pack"], website: d.get("website") || "",
        message: `From the free post maker. Wants a monthly Post Pack.\nBusiness: ${b.name}\nType: ${b.niche}\nCity: ${b.city}\nContact line: ${b.contact}\nColour: ${b.accent || "default"}\nInstagram/Facebook: ${d.get("social") || "-"}` }) });
      if (!r.ok) throw new Error();
      lf.innerHTML = "<h3>Thanks! We've got it.</h3><p>We'll send your first posts in your own colours within one working day, by email or WhatsApp.</p>";
    } catch { btn.disabled = false; btn.textContent = "Send"; msg.innerHTML = 'Our form is offline for a moment. Please <a href="' + ($(".wafab")?.href || "/contact") + '">WhatsApp us</a> instead.'; }
  });
})();
