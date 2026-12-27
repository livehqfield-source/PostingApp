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

// TikTok LIVE games: free trial, invite links (?invite=CODE, the 7-day pass starts on the first click; an invite can be for one game only) and feedback
(() => {
  const f = document.getElementById('trialForm'); if (!f) return;
  const msg = document.getElementById('tmsg'), out = document.getElementById('trialLinks');
  const H = document.getElementById('trialH'), P = document.getElementById('trialP'), box = document.getElementById('inviteBox');
  const games = [['zombie-party', 'Zombie Block Party'], ['snow-day', 'Snow Day Stadium'], ['bomb-run', 'Bomb Run'], ['goal-rush', 'Goal Rush'], ['last-stand', 'Last Stand Arena']];
  const q = new URLSearchParams(location.search), invite = q.get('invite') || '';
  const nameOf = (id) => (games.find((g) => g[0] === id) || [id, id])[1];
  const day = (iso) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  const e = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let allowed = null, user = '';
  const steps = '<ol><li>Open <b>TikTok LIVE Studio</b> on your computer (or OBS).</li><li>Add a source: <b>Link</b> in LIVE Studio, or <b>Browser source</b> in OBS, size 1080 × 1920.</li><li>Paste your link, place it on screen and go LIVE. The game connects by itself within a few seconds and shows your @username at the top.</li></ol>';
  const feedbackForm = (game) => '<form id="fbForm" style="margin-top:22px;border-top:1px solid #ffffff22;padding-top:18px"><h3>Tell us what you think</h3><p style="color:var(--mute)">After a LIVE or two, help us make ' + e(game ? nameOf(game) : 'the games') + ' better. It takes a minute.</p>' +
    '<div><label>How would you rate it?</label><div class="stars">' + [1, 2, 3, 4, 5].map((n) => '<label style="display:inline-flex;gap:4px;margin-right:12px;font-weight:600"><input type="radio" name="rating" value="' + n + '" style="width:auto"> ' + n + '★</label>').join('') + '</div></div>' +
    '<div><label for="fb-l">What did you and your viewers like?</label><input id="fb-l" name="liked" maxlength="2000"></div>' +
    '<div><label for="fb-i">What should we improve or add?</label><input id="fb-i" name="improve" maxlength="2000" placeholder="e.g. more gifts, bigger names, a different game…"></div>' +
    '<div><label for="fb-p">Would you pay R299 a month to keep it?</label><select id="fb-p" name="would_pay" style="width:100%;padding:14px;border-radius:14px;background:#0a0a12;color:inherit;border:1px solid #ffffff22"><option value="">Choose…</option><option>Yes</option><option>Yes, if it was cheaper</option><option>Maybe later</option><option>No</option></select></div>' +
    '<div class="hp" aria-hidden="true"><input name="website" tabindex="-1" autocomplete="off"></div><p class="fmsg" id="fbmsg" role="status" aria-live="polite"></p><button class="btn go" type="submit" style="justify-content:center">Send feedback</button></form>';
  const wireFeedback = (game) => {
    const ff = document.getElementById('fbForm'); if (!ff) return;
    ff.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(ff)), m = document.getElementById('fbmsg');
      if (!d.rating) { m.textContent = 'Pick a rating from 1 to 5.'; return; }
      const b = ff.querySelector('button'); b.disabled = true;
      try {
        const r = await fetch('/api/tiktok/feedback', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...d, rating: Number(d.rating), username: user, invite: invite || undefined, game: game || undefined }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'Something went wrong. WhatsApp us on 067 407 2899.');
        ff.innerHTML = '<h3>Thank you! 🙌</h3><p>We read every answer and use it to make the games better.</p>';
      } catch (err) { m.textContent = err.message; b.disabled = false; }
    });
  };
  const showLinks = (u, expires) => {
    user = u; f.hidden = true; out.hidden = false;
    const url = (id) => location.origin + '/tiktok/' + id + '/?tiktok=' + encodeURIComponent(u);
    const li = (id) => '<li><b>' + e(nameOf(id)) + '</b><br><a href="' + url(id) + '" target="_blank" rel="noopener">' + url(id) + '</a></li>';
    const list = allowed || games.map((g) => g[0]);
    out.innerHTML = '<h3>You\'re in, @' + e(u) + '! ' + (list.length === 1 ? e(nameOf(list[0])) + ' works' : 'Your games work') + ' until ' + day(expires) + '.</h3>' +
      '<p>' + (list.length === 1 ? 'Your link:' : 'Your links:') + '</p><ul>' + list.map(li).join('') + '</ul>' + steps +
      '<p>Save this page: open your invite link again any time to see your link. Questions? WhatsApp us on 067 407 2899.</p>' + feedbackForm(list.length === 1 ? list[0] : '');
    wireFeedback(list.length === 1 ? list[0] : '');
  };
  if (invite) (async () => {
    try {
      const r = await fetch('/api/tiktok/invite/open', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: invite }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'This invite link isn\'t valid.');
      if (j.game) allowed = [j.game];
      const what = j.game ? nameOf(j.game) : 'HQ Live Games';
      if (j.shared) { // one link for several creators: each pass starts when they enter their username
        if (H) H.textContent = 'Set up ' + what + ' on your LIVE';
        const mine = JSON.parse(localStorage.getItem('hqgames:' + invite) || 'null');
        if (mine && mine.user) {
          const r2 = await fetch('/api/tiktok/trial', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: mine.user, name: mine.name || mine.user, email: mine.email, invite }) });
          const j2 = await r2.json().catch(() => ({}));
          if (r2.ok) {
            if (j2.games) allowed = j2.games;
            if (j2.ended) { if (P) P.textContent = 'Your 7-day pass has ended. Thanks for trying ' + what + '! To keep playing, pick a plan above or WhatsApp us on 067 407 2899.'; f.hidden = true; user = j2.user; out.hidden = false; out.innerHTML = feedbackForm(j.game); wireFeedback(j.game); return; }
            if (P) P.textContent = 'Welcome back! Your free pass for ' + what + ' is active.'; showLinks(j2.user, j2.expires); return;
          }
        }
        if (j.full) { if (P) P.textContent = 'This invite is full. WhatsApp us on 067 407 2899 and we\'ll set you up.'; f.hidden = true; return; }
        if (P) P.textContent = 'You were invited to try ' + what + ' free for 7 days. Enter your TikTok username: your 7-day pass starts then, and you get your game link straight away.';
        document.getElementById('trial').scrollIntoView({ behavior: 'smooth' });
        return;
      }
      if (H) H.textContent = j.ended ? 'Your 7-day pass has ended' : j.game ? 'Set up ' + what + ' on your LIVE' : 'Your 7-day pass is active';
      if (P) P.textContent = j.ended ? 'Thanks for trying ' + what + '! To keep playing, pick a plan above or WhatsApp us on 067 407 2899.' : 'You were invited to try ' + what + ' free for 7 days. Your pass started when you opened this link' + (j.user ? '.' : '. Enter your TikTok username to get your game link.');
      box.hidden = false; box.innerHTML = '<b>Started:</b> ' + day(j.opened) + '<br><b>Ends:</b> ' + day(j.expires);
      if (j.ended) { f.hidden = true; if (j.user) { user = j.user; out.hidden = false; out.innerHTML = feedbackForm(j.game); wireFeedback(j.game); } return; }
      if (j.user) showLinks(j.user, j.expires);
      document.getElementById('trial').scrollIntoView({ behavior: 'smooth' });
    } catch (err) { box.hidden = false; box.textContent = err.message + ' You can still start a normal free trial below.'; }
  })();
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const d = Object.fromEntries(new FormData(f));
    if (invite) d.invite = invite;
    if (!d.username || !d.name || !d.email) { msg.textContent = 'Please fill in your TikTok username, name and email.'; return; }
    const b = f.querySelector('button'); b.disabled = true; msg.textContent = 'Setting up your games…';
    try {
      const r = await fetch('/api/tiktok/trial', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(d) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Something went wrong. Please WhatsApp us on 067 407 2899.');
      if (j.ended) { msg.textContent = 'Your free trial for @' + j.user + ' has ended. WhatsApp us on 067 407 2899 to keep playing.'; b.disabled = false; return; }
      if (j.games) allowed = j.games;
      if (invite) try { localStorage.setItem('hqgames:' + invite, JSON.stringify({ user: j.user, name: d.name, email: d.email })); } catch { }
      showLinks(j.user, j.expires);
    } catch (err) { msg.textContent = err.message; b.disabled = false; }
  });
})();
