// Shared by every page of the website.
(() => {
  const $ = (s) => document.querySelector(s);
  const yr = $('#yr'); if (yr) yr.textContent = new Date().getFullYear();

  // Backend Login only shows on devices where the owner has logged in before
  if (/(^|;\s*)lhq_dev=1/.test(document.cookie)) document.querySelectorAll('[data-owner]').forEach((el) => { el.hidden = false; });

  // Visitor stats for the backend's Website page: no cookies, nothing personal
  const hit = (kind) => { try { fetch('/api/hit', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, path: location.pathname, referrer: document.referrer, utm: new URLSearchParams(location.search).get('utm_source') || '' }) }).catch(() => {}); } catch { } };
  hit('view');
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href]'); if (!a) return;
    const h = a.getAttribute('href');
    if (/wa\.me|whatsapp/i.test(h)) hit('whatsapp'); else if (/^mailto:/i.test(h)) hit('email'); else if (/facebook\.com/i.test(h)) hit('facebook');
  });

  // Client Login isn't ready yet
  const toast = $('#toast');
  const say = (msg) => { toast.textContent = msg; toast.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => toast.classList.remove('on'), 2800); };
  document.querySelectorAll('[data-soon]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); say('The client portal is coming soon.'); }));

  // Phone menu
  const head = $('header'), btn = $('.menu');
  const close = () => { head.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-label', 'Open menu'); };
  btn.addEventListener('click', () => { const open = head.classList.toggle('open'); btn.setAttribute('aria-expanded', open); btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu'); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

  // Fade sections in as you scroll
  const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.12 }) : null;
  document.querySelectorAll('.reveal').forEach((el) => (io ? io.observe(el) : el.classList.add('in')));

  // Enquiry form (Contact page): goes straight into LiveHQ's Leads page
  const f = $('#leadForm');
  if (!f) return;
  const msg = $('#fmsg'), m = $('#f-msg');
  const q = new URLSearchParams(location.search);
  const pack = q.get('package'), svc = q.get('service');
  if (pack && /^[\w ]{1,30}$/.test(pack)) m.value = `I'm interested in the ${pack} package.\n`;
  if (svc) f.querySelectorAll('input[name=services]').forEach((c) => { if (c.value === svc) c.checked = true; });

  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    msg.className = 'fmsg'; msg.textContent = '';
    const d = new FormData(f), email = (d.get('email') || '').trim();
    if (!(d.get('name') || '').trim()) { msg.className = 'fmsg err'; msg.textContent = 'Please add your name.'; return $('#f-name').focus(); }
    if (m.required && !m.value.trim()) { msg.className = 'fmsg err'; msg.textContent = 'Please add your page link.'; return m.focus(); }
    if (!/^\S+@\S+\.\S+$/.test(email)) { msg.className = 'fmsg err'; msg.textContent = 'Please check your email address.'; return $('#f-email').focus(); }
    const b = f.querySelector('button[type=submit]'), label = b.textContent; b.disabled = true; b.textContent = 'Sending…';
    try {
      const r = await fetch('/api/leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
        name: d.get('name'), business: d.get('business'), email, phone: d.get('phone'), services: d.getAll('services'), message: d.get('message'), website: d.get('website') }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Something went wrong. Please try again.');
      f.innerHTML = '<div class="done"><span class="dot"><svg viewBox="0 0 24 24" fill="none" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg></span><h3>Thanks, we\'ve got it!</h3><p>' + (b.dataset.done || 'We\'ll be in touch within one working day to book your free strategy call.') + '</p></div>';
    } catch (err) {
      msg.className = 'fmsg err'; msg.textContent = err.message; b.disabled = false; b.textContent = label;
    }
  });
})();
