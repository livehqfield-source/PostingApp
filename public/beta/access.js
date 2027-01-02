// Product beta pages: an email opens the beta straight away. The tester code is kept on this
// device (and works as ?c=CODE), so coming back opens the page again without asking.
(() => {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const product = document.body.dataset.product, name = document.body.dataset.name, KEY = "hqbeta:" + product;
  const api = async (method, path, body) => {
    const r = await fetch("/api/beta" + path, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || "That didn’t work. Try again, or WhatsApp us on +27 67 407 2899."), { status: r.status });
    return j;
  };

  function extra(v) {
    const box = $("#extra");
    if (product === "overlays" && v.grant) {
      box.innerHTML = `<div class="keybox"><p class="fine">Your beta key, for every theme’s Advanced version:</p><div class="row"><span class="code" id="key">${esc(v.grant)}</span><button class="btn" type="button" id="copyKey">Copy key</button></div></div>`;
      $("#copyKey").onclick = () => navigator.clipboard.writeText(v.grant).then(() => ($("#copyKey").textContent = "Copied"), () => {});
    } else if (product === "multichat") {
      box.innerHTML = `<div class="keybox"><p class="fine">Multi-chat’s setup asks for this code to connect TikTok:</p><div class="row"><span class="code">${esc(v.code)}</span><button class="btn" type="button" id="copyKey">Copy code</button></div></div>`;
      $("#copyKey").onclick = () => navigator.clipboard.writeText(v.code).then(() => ($("#copyKey").textContent = "Copied"), () => {});
    } else if (product === "games" && v.needsTikTok) {
      box.innerHTML = `<form class="keybox" id="tf" novalidate><div class="field"><label for="th">Your TikTok username</label><input type="text" id="th" maxlength="40" placeholder="@yourname" autocomplete="off"></div><button class="btn btn--primary" type="submit">Switch the games on</button><p class="msg" id="tmsg" role="alert"></p></form>`;
      $("#tf").addEventListener("submit", async (e) => {
        e.preventDefault();
        const h = $("#th").value.trim();
        if (!h) { $("#tmsg").textContent = "Add your TikTok username."; return; }
        try {
          if (v.owner) {
            const r = await fetch("/api/beta-testers/preview/games/tiktok", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ handle: h }) });
            const j = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(j.error || "That didn’t work. Try again.");
            show(j);
          } else show(await api("POST", `/access/${encodeURIComponent(v.code)}/tiktok`, { handle: h }));
        } catch (err) { $("#tmsg").textContent = err.message; }
      });
    } else if (product === "games" && v.grant) {
      box.innerHTML = `<div class="keybox"><p class="fine">The games are on for <b>${esc(v.grant.split(" ")[0])}</b> until the beta week ends.</p></div>`;
    } else box.innerHTML = "";
  }

  function show(v) {
    if (v.owner) {
      $("#gate").innerHTML = `<div class="done"><h3>Owner preview</h3><p class="fine">You’re logged in to your HQ Live backend, so the beta opens without an email. You aren’t added to the tester list.</p><a class="btn btn--primary" href="#access">Go to the beta</a></div>`;
      $("#code").textContent = "Owner preview";
      const fb = $("#fb"); if (fb) fb.closest("p") ? (fb.closest("p").hidden = true) : (fb.hidden = true);
    } else {
      try { localStorage.setItem(KEY, v.code); } catch {}
      $("#gate").innerHTML = `<div class="done"><h3>You’re in</h3><p class="fine">Your ${esc(name)} beta is open below.</p><a class="btn btn--primary" href="#access">Go to your beta</a></div>`;
      $("#code").textContent = v.code;
      $("#fb").href = "/beta/feedback/?c=" + encodeURIComponent(v.code);
    }
    $("#open").href = v.app;
    extra(v);
    $("#access").hidden = false;
  }

  const fromUrl = new URLSearchParams(location.search).get("c");
  let saved = fromUrl || "";
  try { saved = saved || localStorage.getItem(KEY) || ""; } catch {}
  const fromSaved = () => { if (saved) api("GET", "/access/" + encodeURIComponent(saved)).then((v) => { if (v.product === product) show(v); }).catch(() => { try { localStorage.removeItem(KEY); } catch {} }); };
  // Logged in to the backend? Then the owner goes straight through, with no email.
  if (fromUrl) fromSaved();
  else fetch("/api/beta-testers/preview/" + encodeURIComponent(product), { cache: "no-store", redirect: "manual" })
    .then((r) => (r.ok ? r.json() : Promise.reject()))
    .then((v) => { if (v && v.owner) show(v); else fromSaved(); })
    .catch(fromSaved);

  $("#af").addEventListener("submit", async (e) => {
    e.preventDefault();
    const msg = $("#amsg"), go = $("#ago"), email = $("#ae").value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { msg.textContent = "Enter your email address."; $("#ae").setAttribute("aria-invalid", "true"); $("#ae").focus(); return; }
    $("#ae").removeAttribute("aria-invalid"); msg.textContent = ""; go.disabled = true; go.setAttribute("aria-busy", "true"); go.textContent = "Opening your beta";
    try {
      show(await api("POST", "/access", { product, email, news: $("#an").checked, website: $("#aw").value }));
      $("#access").scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (err) {
      msg.textContent = err.message; go.disabled = false; go.removeAttribute("aria-busy"); go.textContent = "Get beta access";
    }
  });
})();
