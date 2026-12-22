// Shared by the QR menu maker (/qr-menu) and the menu viewer (/m).
// A menu lives entirely in the link after the #, deflated and base64url-encoded, so it needs no database.
// Format: { n: name, t: type, c: currency symbol, w: WhatsApp digits, a: accent colour, f: footer note,
//           s: [[heading, [[item, price, note], ...]], ...] }
window.HQMenu = (() => {
  const b64 = (bytes) => { let s = ""; bytes.forEach((b) => { s += String.fromCharCode(b); }); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
  const unb64 = (str) => { const s = atob(str.replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(s, (ch) => ch.charCodeAt(0)); };
  const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
  const canZip = typeof CompressionStream === "function" && typeof DecompressionStream === "function";
  async function encode(menu) {
    const raw = new TextEncoder().encode(JSON.stringify(menu));
    if (canZip) { try { return "z" + b64(await pipe(raw, new CompressionStream("deflate-raw"))); } catch { } }
    return "p" + b64(raw);
  }
  async function decode(hash) {
    const h = hash.replace(/^#/, ""); if (h.length < 2) return null;
    const body = unb64(h.slice(1));
    const raw = h[0] === "z" ? await pipe(body, new DecompressionStream("deflate-raw")) : body;
    return JSON.parse(new TextDecoder().decode(raw));
  }
  // "Heading" lines start a section; "Item | price | note" lines are items.
  function parse(text) {
    const s = [];
    for (const line of String(text).split("\n").map((l) => l.trim()).filter(Boolean)) {
      if (line.includes("|")) {
        const [item, price = "", note = ""] = line.split("|").map((x) => x.trim());
        if (!s.length) s.push(["", []]);
        s[s.length - 1][1].push([item, price, note].slice(0, note ? 3 : 2));
      } else s.push([line.replace(/:$/, ""), []]);
    }
    return s.filter((sec) => sec[0] || sec[1].length);
  }
  const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);
  const price = (p, cur) => (/^\d+([.,]\d{1,2})?$/.test(p) ? `${cur}${p}` : p);
  // The menu itself, as HTML. Used by the viewer and the live preview.
  function html(m) {
    const acc = /^#[0-9a-f]{6}$/i.test(m.a || "") ? m.a : "#c2410c";
    const wa = (m.w || "").replace(/\D/g, "");
    return `<div class="hqm" style="--acc:${acc}">
<header><h1>${esc(m.n || "Our menu")}</h1>${m.f ? `<p>${esc(m.f)}</p>` : ""}</header>
${(m.s || []).map(([h, items]) => `<section>${h ? `<h2>${esc(h)}</h2>` : ""}<ul>${items.map(([it, p, note]) => `<li><div><b>${esc(it)}</b>${note ? `<small>${esc(note)}</small>` : ""}</div><span>${esc(price(p || "", m.c || ""))}</span></li>`).join("")}</ul></section>`).join("")}
${wa ? `<a class="hqm-wa" href="https://wa.me/${wa}" target="_blank" rel="noopener">${m.t === "food" ? "Order or book on WhatsApp" : "Book on WhatsApp"}</a>` : ""}
</div>`;
  }
  const CSS = `.hqm{--acc:#c2410c;max-width:640px;margin:0 auto;padding:28px 20px 40px;font:16px/1.5 Inter,system-ui,sans-serif;color:#1c1917}
.hqm header{text-align:center;padding-bottom:18px;border-bottom:3px solid var(--acc);margin-bottom:8px}
.hqm h1{font:700 34px/1.1 'Playfair Display',Georgia,serif;margin:0 0 6px}.hqm header p{margin:0;color:#57534e;white-space:pre-line}
.hqm h2{font:700 13px Inter,sans-serif;letter-spacing:.16em;text-transform:uppercase;color:var(--acc);margin:26px 0 6px}
.hqm ul{list-style:none;margin:0;padding:0}.hqm li{display:flex;justify-content:space-between;gap:16px;padding:10px 0;border-bottom:1px dashed #d6d3d1}
.hqm li b{font-weight:600}.hqm li small{display:block;color:#78716c;font-size:14px}.hqm li span{font-weight:700;white-space:nowrap}
.hqm-wa{display:block;margin:28px auto 0;text-align:center;background:#25d366;color:#fff;font-weight:700;text-decoration:none;padding:14px 20px;border-radius:999px;max-width:340px}`;
  // A QR code as a canvas (quiet zone included), from qrcode-generator.
  function qr(text, px = 600) {
    const q = qrcode(0, "L"); q.addData(text, "Byte"); q.make();
    const n = q.getModuleCount(), quiet = 4, cell = Math.floor(px / (n + quiet * 2)), size = cell * (n + quiet * 2);
    const cv = document.createElement("canvas"); cv.width = cv.height = size; const x = cv.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, size, size); x.fillStyle = "#000";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) x.fillRect((c + quiet) * cell, (r + quiet) * cell, cell, cell);
    return { canvas: cv, modules: n };
  }
  return { encode, decode, parse, html, CSS, qr, esc };
})();
