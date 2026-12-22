// The free QR menu maker on /qr-menu: builds a menu link (/m#...), its QR code and a printable table card.
(() => {
  const $ = (s) => document.querySelector(s);
  const form = $("#qm-form"); if (!form) return;
  const st = document.createElement("style"); st.textContent = HQMenu.CSS; document.head.appendChild(st);
  const EXAMPLES = {
    food: "Breakfast\nFull breakfast | 95 | Eggs, bacon, sausage, toast\nAvo on toast | 75\nCoffee\nCappuccino | 32\nFlat white | 34\nCold drinks\nFresh orange juice | 38",
    hair: "Cuts\nWash, cut and blow-dry | 350\nFringe trim | 60\nColour\nFull head colour | from 650\nHighlights | from 850 | Price depends on length",
    barber: "Cuts\nHaircut | 120\nFade | 150\nKids cut (under 12) | 90\nBeard\nBeard trim | 70\nHot towel shave | 110",
    beauty: "Face\nExpress facial | 350 | 30 minutes\nDeep cleanse facial | 550\nBrows and lashes\nBrow shape | 120\nLash lift and tint | 450",
    nails: "Hands\nGel overlay | 280\nAcrylic full set | 420\nFeet\nPedicure | 300\nGel toes | 220\nExtras\nNail art | from 10 per nail",
    other: "Services\nService one | 100\nService two | 250 | Short note about it",
  };
  const ta = form.querySelector("[name=items]"), type = form.querySelector("[name=type]");
  let typed = false; ta.addEventListener("input", () => { typed = true; });
  const fill = () => { if (!typed) ta.value = EXAMPLES[type.value] || EXAMPLES.other; };
  type.addEventListener("change", fill); fill();

  let cur = { url: "", menu: null };
  const read = () => {
    const d = new FormData(form);
    const t = d.get("type");
    return { n: (d.get("name") || "").trim() || "Your Business", t: t === "food" ? "food" : t, c: d.get("cur") || "R", w: (d.get("wa") || "").replace(/\D/g, ""), a: d.get("accent") || "#c2410c", f: (d.get("foot") || "").trim(), s: HQMenu.parse(d.get("items") || "") };
  };
  const card = (menu, qrCanvas) => {
    const W = 1240, H = 1748, cv = document.createElement("canvas"); cv.width = W; cv.height = H; const x = cv.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, W, H); x.fillStyle = menu.a; x.fillRect(0, 0, W, 300);
    x.fillStyle = "#fff"; x.textAlign = "center"; let size = 96; x.font = `700 ${size}px 'Playfair Display', Georgia, serif`;
    while (x.measureText(menu.n).width > W - 160 && size > 44) { size -= 4; x.font = `700 ${size}px 'Playfair Display', Georgia, serif`; }
    x.fillText(menu.n, W / 2, 190);
    x.fillStyle = "#1c1917"; x.font = "700 74px Inter, sans-serif"; x.fillText(menu.t === "food" ? "Scan for our menu" : "Scan for our prices", W / 2, 440);
    const q = 860; x.drawImage(qrCanvas, (W - q) / 2, 500, q, q);
    x.fillStyle = "#57534e"; x.font = "400 40px Inter, sans-serif"; x.fillText("Open your phone camera and point it here", W / 2, 1450);
    if (menu.w) { x.fillStyle = "#15803d"; x.font = "600 44px Inter, sans-serif"; x.fillText("WhatsApp us to book or order", W / 2, 1540); }
    x.fillStyle = "#a8a29e"; x.font = "400 26px Inter, sans-serif"; x.fillText("Free QR menu by HQ Live", W / 2, H - 50);
    return cv;
  };
  async function build() {
    const menu = read(); cur.menu = menu;
    const link = `${location.origin}/m#${await HQMenu.encode(menu)}`; cur.url = link;
    $("#qm-preview").innerHTML = HQMenu.html(menu);
    $("#qm-link").value = link; $("#qm-open").href = link;
    const box = $("#qm-qr"); box.innerHTML = "";
    try {
      const { canvas, modules } = HQMenu.qr(link, 720); cur.qr = canvas; box.appendChild(canvas);
      $("#qm-warn").textContent = modules > 77 ? "Long menu: print the QR code at least 8 cm wide, or ask us for a short link." : "";
      try { await document.fonts.load("700 60px 'Playfair Display'"); } catch { }
      cur.card = card(menu, canvas);
    } catch { cur.qr = cur.card = null; $("#qm-warn").textContent = "This menu is too long for one QR code. Shorten the notes, or ask us to host it on a short link."; }
    $("#qm-out").hidden = false;
  }
  let t; form.addEventListener("input", () => { if (!$("#qm-out").hidden) { clearTimeout(t); t = setTimeout(build, 300); } });
  form.addEventListener("submit", (e) => { e.preventDefault(); build().then(() => $("#qm-out").scrollIntoView({ behavior: "smooth", block: "start" })); });
  const slug = () => (cur.menu?.n || "menu").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "menu";
  const save = (cv, name) => { if (!cv) return; const a = document.createElement("a"); a.download = name; a.href = cv.toDataURL("image/png"); a.click(); };
  $("#qm-dl-qr").addEventListener("click", () => save(cur.qr, `${slug()}-qr.png`));
  $("#qm-dl-card").addEventListener("click", () => save(cur.card, `${slug()}-table-card.png`));
  $("#qm-copy").addEventListener("click", async (e) => { try { await navigator.clipboard.writeText(cur.url); e.target.textContent = "Copied!"; } catch { $("#qm-link").select(); } });

  // "Set it up for me": goes to the website enquiries (/api/leads) with the menu link attached
  const lf = $("#qm-lead");
  lf.addEventListener("submit", async (e) => {
    e.preventDefault();
    const d = new FormData(lf), msg = $("#qm-msg"), btn = lf.querySelector("button"), m = cur.menu || read();
    if (!/^\S+@\S+\.\S+$/.test(d.get("email") || "")) { msg.textContent = "Please check your email address."; return; }
    btn.disabled = true; btn.textContent = "Sending…";
    try {
      const r = await fetch("/api/leads", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
        name: d.get("name") || m.n, business: m.n, email: d.get("email"), phone: d.get("phone") || "", services: ["QR menu"], website: d.get("website") || "",
        message: `From the free QR menu maker. Wants the done-for-you QR menu.\nBusiness: ${m.n}\nType: ${m.t}\nTheir draft menu: ${cur.url || "(not made yet)"}` }) });
      if (!r.ok) throw new Error();
      lf.innerHTML = "<h3>Thanks! We've got it.</h3><p>We'll be in touch within one working day by email or WhatsApp.</p>";
    } catch { btn.disabled = false; btn.textContent = "Send"; msg.innerHTML = 'Our form is offline for a moment. Please <a href="' + (document.querySelector(".wafab")?.href || "/contact") + '">WhatsApp us</a> instead.'; }
  });
})();
