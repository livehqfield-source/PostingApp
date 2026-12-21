// Shared by every page of the website.
(() => {
  const $ = (s) => document.querySelector(s);
  // The forms send to /api on the same address: Cloudflare's worker on the website, the app on Render
  const API = '';
  // When that server can't be reached, point people to WhatsApp instead of showing a technical error
  const wa = () => { const a = document.querySelector('.wafab'); return a ? a.href : 'mailto:'; };
  const OFFLINE = 'Our form is offline for a moment. Please WhatsApp us instead and we\'ll reply today.';
  const yr = $('#yr'); if (yr) yr.textContent = new Date().getFullYear();

  // Backend Login only shows on devices where the owner has logged in before
  if (/(^|;\s*)lhq_dev=1/.test(document.cookie)) document.querySelectorAll('[data-owner]').forEach((el) => { el.hidden = false; });

  // Visitor stats for the backend's Website page: no cookies, nothing personal
  const hit = (kind) => { try { fetch(API + '/api/hit', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, path: location.pathname, referrer: document.referrer, utm: new URLSearchParams(location.search).get('utm_source') || '' }) }).catch(() => {}); } catch { } };
  hit('view');
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href]'); if (!a) return;
    const h = a.getAttribute('href');
    if (/wa\.me|whatsapp/i.test(h)) hit('whatsapp'); else if (/^mailto:/i.test(h)) hit('email'); else if (/facebook\.com/i.test(h)) hit('facebook');
  });

  // Client Login isn't ready yet
  const toast = $('#toast');
  const say = (msg) => { if (!toast) return; toast.textContent = msg; toast.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => toast.classList.remove('on'), 2800); };
  document.querySelectorAll('[data-soon]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); say('The client portal is coming soon.'); }));

  // Phone menu
  const head = $('header'), btn = $('.menu');
  const close = () => { if (!btn) return; head.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-label', 'Open menu'); };
  if (btn) btn.addEventListener('click', () => { const open = head.classList.toggle('open'); btn.setAttribute('aria-expanded', open); btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu'); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

  // Fade sections in as you scroll
  const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.12 }) : null;
  document.querySelectorAll('.reveal').forEach((el) => (io ? io.observe(el) : el.classList.add('in')));

  // "Rate your business": scores a business's website and social media 1–5 (server: /api/rate)
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const tone = (n) => (n >= 4 ? 'good' : n >= 3 ? 'ok' : 'bad');
  document.querySelectorAll('form[data-rate]').forEach((rf) => {
    const out = rf.querySelector('.rate-out'), note = rf.querySelector('.fmsg'), go = rf.querySelector('button[type=submit]');
    rf.addEventListener('submit', async (e) => {
      e.preventDefault();
      const d = Object.fromEntries(['name', 'website', 'facebook', 'instagram', 'tiktok'].map((k) => [k, (rf.elements[k].value || '').trim()]));
      note.className = 'fmsg'; note.textContent = '';
      if (!d.name) { note.className = 'fmsg err'; note.textContent = 'Please add your business name.'; return rf.elements.name.focus(); }
      if (!d.website && !d.facebook && !d.instagram && !d.tiktok) { note.className = 'fmsg err'; note.textContent = 'Add your website or at least one social media link.'; return rf.elements.website.focus(); }
      go.disabled = true; go.textContent = 'Checking… (about 20 seconds)'; out.innerHTML = '';
      try {
        const r = await fetch(API + '/api/rate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(d) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || OFFLINE);
        const fixes = [];
        if (j.website) j.website.checks.filter((c) => !c.ok).forEach((c) => fixes.push(c.tip));
        else fixes.push('No website, so people who search for you can\'t find much');
        j.socials.forEach((s) => { if (!s.found) fixes.push('No ' + s.label + ' account found'); else if (s.score <= 2) fixes.push(s.label + ' looks inactive or has a small following'); });
        const row = (label, score, detail) => `<li><span class="rl">${esc(label)}</span><span class="rs ${score ? tone(score) : 'bad'}">${score ? score + '/5' : '–'}</span><span class="rd">${esc(detail)}</span></li>`;
        const rows = [row('Website', j.website ? j.website.score : 1, j.website ? (j.website.checks.filter((c) => c.ok).length + ' of ' + j.website.checks.length + ' checks passed') : 'Not added or not found')]
          .concat(j.socials.map((s) => row(s.label, s.score, s.found ? s.details.join(' · ') : 'No account found')));
        const links = [d.website, d.facebook, d.instagram, d.tiktok].filter(Boolean).join('\n');
        const q = new URLSearchParams({ biz: d.name, links, score: String(j.overall) });
        out.innerHTML = `<div class="score ${tone(j.overall)}"><b>${esc(j.overall)}<small>/5</small></b><span>${esc(j.verdict)}</span></div>
          <ul class="rrows">${rows.join('')}</ul>
          ${fixes.length ? `<h3>What to fix first</h3><ol class="rfix">${fixes.slice(0, 3).map((t) => `<li>${esc(t)}</li>`).join('')}</ol>` : '<p>Looking good! We can still help you grow from here.</p>'}
          <a class="btn acc" href="free-page-check?${q}">Get your fixes, free</a>
          <p class="small">Social media sites hide some details from automatic checks, so we also look at your pages by hand when you ask for the fixes.</p>`;
        out.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } catch (err) {
        note.className = 'fmsg err'; note.textContent = err.name === 'TypeError' ? OFFLINE : err.message;
      } finally {
        go.disabled = false; go.textContent = 'Rate my business';
      }
    });
  });

  // Enquiry form (Contact page): goes straight into LiveHQ's Leads page
  const f = $('#leadForm');
  if (!f) return;
  const msg = $('#fmsg'), m = $('#f-msg');
  const q = new URLSearchParams(location.search);
  const pack = q.get('package'), svc = q.get('service');
  if (pack && /^[\w ]{1,30}$/.test(pack)) m.value = `I'm interested in the ${pack} package.\n`;
  if (svc) f.querySelectorAll('input[name=services]').forEach((c) => { if (c.value === svc) c.checked = true; });
  // Coming from "Rate your business": fill in what they already told us
  const biz = q.get('biz'), links = q.get('links'), score = q.get('score');
  if (biz && $('#f-biz')) $('#f-biz').value = biz.slice(0, 120);
  if (links) m.value = links.slice(0, 2000) + (score && /^\d(\.\d)?$/.test(score) ? `\n\n(Our rating tool scored us ${score}/5.)` : '');

  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    msg.className = 'fmsg'; msg.textContent = '';
    const d = new FormData(f), email = (d.get('email') || '').trim();
    if (!(d.get('name') || '').trim()) { msg.className = 'fmsg err'; msg.textContent = 'Please add your name.'; return $('#f-name').focus(); }
    if (m.required && !m.value.trim()) { msg.className = 'fmsg err'; msg.textContent = 'Please add your page link.'; return m.focus(); }
    if (!/^\S+@\S+\.\S+$/.test(email)) { msg.className = 'fmsg err'; msg.textContent = 'Please check your email address.'; return $('#f-email').focus(); }
    const b = f.querySelector('button[type=submit]'), label = b.textContent; b.disabled = true; b.textContent = 'Sending…';
    try {
      const r = await fetch(API + '/api/leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
        name: d.get('name'), business: d.get('business'), email, phone: d.get('phone'), services: d.getAll('services'), message: d.get('message'), website: d.get('website') }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || OFFLINE);
      f.innerHTML = '<div class="done"><span class="dot"><svg viewBox="0 0 24 24" fill="none" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg></span><h3>Thanks, we\'ve got it!</h3><p>' + (b.dataset.done || 'We\'ll reply within one working day by WhatsApp or email.') + '</p></div>';
    } catch (err) {
      const off = !(err instanceof Error) || err.name === 'TypeError' || err.message === OFFLINE;
      msg.className = 'fmsg err'; msg.textContent = off ? OFFLINE + ' ' : err.message; b.disabled = false; b.textContent = label;
      if (off) { const l = document.createElement('a'); l.href = wa(); l.target = '_blank'; l.rel = 'noopener'; l.textContent = 'Open WhatsApp'; msg.append(l); }
    }
  });
})();

// TikTok LIVE games: free trial form on /tiktok-games
(() => {
  const f = document.getElementById('trialForm'); if (!f) return;
  const msg = document.getElementById('tmsg'), out = document.getElementById('trialLinks');
  const games = [['zombie-party', 'Zombie Block Party'], ['snow-day', 'Snow Day Stadium'], ['bomb-run', 'Bomb Run'], ['goal-rush', 'Goal Rush']];
  const day = (iso) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  const showLinks = (user, expires) => {
    f.hidden = true; out.hidden = false;
    const base = location.origin + '/tiktok/';
    out.innerHTML = '<h3>You\'re in, @' + user + '! Your games work until ' + day(expires) + '.</h3><p>Add one of these links to TikTok LIVE Studio (Add source, Link) or OBS (Browser source, 1080 × 1920), then go LIVE. The game connects by itself.</p><ul>' +
      games.map(([id, n]) => { const u = base + id + '/?tiktok=' + encodeURIComponent(user); return '<li><b>' + n + '</b><br><a href="' + u + '" target="_blank" rel="noopener">' + u + '</a></li>'; }).join('') +
      '</ul><p>Save this page or copy the links. Questions? WhatsApp us on 067 407 2899.</p>';
  };
  // Invite links (?invite=CODE): the 7-day pass starts on the first click
  const invite = new URLSearchParams(location.search).get('invite') || '';
  if (invite) (async () => {
    const box = document.getElementById('inviteBox'), h = document.getElementById('trialH'), p = document.getElementById('trialP');
    try {
      const r = await fetch('/api/tiktok/invite/open', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: invite }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'This invite link isn\'t valid.');
      if (h) h.textContent = j.ended ? 'Your 7-day pass has ended' : 'Your 7-day pass is active';
      if (p) p.textContent = j.ended ? 'Thanks for trying the games! To keep playing, pick a plan above or WhatsApp us on 067 407 2899.' : 'You were invited to try HQ Live Games free for 7 days. Your pass started when you opened this link' + (j.user ? '.' : '. Enter your TikTok username to get your game links.');
      box.hidden = false; box.innerHTML = '<b>Started:</b> ' + day(j.opened) + '<br><b>Ends:</b> ' + day(j.expires);
      if (j.ended) { f.hidden = true; return; }
      if (j.user) showLinks(j.user, j.expires);
      document.getElementById('trial').scrollIntoView({ behavior: 'smooth' });
    } catch (err) { if (box) { box.hidden = false; box.textContent = err.message + ' You can still start a normal free trial below.'; } }
  })();
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(f));
    if (invite) d.invite = invite;
    if (!d.username || !d.name || !d.email) { msg.textContent = 'Please fill in your TikTok username, name and email.'; return; }
    const b = f.querySelector('button'); b.disabled = true; msg.textContent = 'Setting up your games…';
    try {
      const r = await fetch('/api/tiktok/trial', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(d) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Something went wrong. Please WhatsApp us on 067 407 2899.');
      if (j.ended) { msg.textContent = 'Your free trial for @' + j.user + ' has ended. WhatsApp us on 067 407 2899 to keep playing.'; b.disabled = false; return; }
      showLinks(j.user, j.expires);
    } catch (err) { msg.textContent = err.message; b.disabled = false; }
  });
})();
