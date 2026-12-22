// The free review card maker on /review-card: a printable "Leave us a review" card with a QR code to the business's review link.
(() => {
  const $ = (s) => document.querySelector(s);
  const form = $("#rc-form"); if (!form) return;
  let card = null, qrc = null, name = "";
  const PLAT = { google: "Google", facebook: "Facebook", tripadvisor: "Tripadvisor", other: "" };
  const stars = (x, cx, y, r, color) => {
    x.fillStyle = color;
    for (let s = 0; s < 5; s++) {
      const ox = cx + (s - 2) * r * 2.4; x.beginPath();
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; x.lineTo(ox + rr * Math.cos(a), y + rr * Math.sin(a)); }
      x.closePath(); x.fill();
    }
  };
  async function build() {
    const d = new FormData(form);
    name = (d.get("name") || "").trim() || "Your Business";
    let link = (d.get("link") || "").trim();
    const msg = $("#rc-err"); msg.textContent = "";
    if (!/^https?:\/\/\S+\.\S+/.test(link)) { msg.textContent = "Please paste your full review link, starting with https://"; return false; }
    const acc = d.get("accent") || "#1a73e8", plat = PLAT[d.get("platform")] || "";
    try { qrc = HQMenu.qr(link, 720).canvas; } catch { msg.textContent = "That link is too long for a QR code. Use the short link from your Google Business Profile."; return false; }
    try { await document.fonts.load("700 60px 'Playfair Display'"); } catch { }
    const W = 1240, H = 1748, cv = document.createElement("canvas"); cv.width = W; cv.height = H; const x = cv.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, W, H); x.fillStyle = acc; x.fillRect(0, 0, W, 320);
    x.textAlign = "center"; x.fillStyle = "#fff"; let size = 92; x.font = `700 ${size}px 'Playfair Display', Georgia, serif`;
    while (x.measureText(name).width > W - 160 && size > 44) { size -= 4; x.font = `700 ${size}px 'Playfair Display', Georgia, serif`; }
    x.fillText(name, W / 2, 140); x.font = "400 44px Inter, sans-serif"; x.fillText("Thank you for visiting!", W / 2, 230);
    stars(x, W / 2, 420, 46, "#fbbc04");
    x.fillStyle = "#1c1917"; x.font = "700 70px Inter, sans-serif"; x.fillText("Enjoyed your visit?", W / 2, 560);
    x.font = "400 46px Inter, sans-serif"; x.fillStyle = "#44403c"; x.fillText(plat ? `Leave us a quick ${plat} review` : "Leave us a quick review", W / 2, 630);
    x.drawImage(qrc, (W - 760) / 2, 680, 760, 760);
    x.fillStyle = "#57534e"; x.font = "400 40px Inter, sans-serif"; x.fillText("Scan with your phone camera · takes 30 seconds", W / 2, 1510);
    x.fillStyle = acc; x.font = "700 48px Inter, sans-serif"; x.fillText("It means the world to us!", W / 2, 1600);
    x.fillStyle = "#a8a29e"; x.font = "400 26px Inter, sans-serif"; x.fillText("Free review card by HQ Live", W / 2, H - 46);
    card = cv; const box = $("#rc-prev"); box.innerHTML = ""; const img = new Image(); img.src = cv.toDataURL("image/png"); img.alt = "Your review card"; box.appendChild(img);
    $("#rc-out").hidden = false; return true;
  }
  form.addEventListener("submit", (e) => { e.preventDefault(); build().then((ok) => ok && $("#rc-out").scrollIntoView({ behavior: "smooth", block: "start" })); });
  const slug = () => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "review";
  const save = (cv, n) => { if (!cv) return; const a = document.createElement("a"); a.download = n; a.href = cv.toDataURL("image/png"); a.click(); };
  $("#rc-dl").addEventListener("click", () => save(card, `${slug()}-review-card.png`));
  $("#rc-dl-qr").addEventListener("click", () => save(qrc, `${slug()}-review-qr.png`));
})();
