// Free trial, invite links and feedback for the TikTok LIVE games, on the hub's Games tab.
// Copied from site.js (the /tiktok-games page); the hub calls hqTrialInit() each time it draws the Games tab.
window.hqTrialInit = () => {
  const f = document.getElementById('trialForm'); if (!f || f.dataset.wired) return; f.dataset.wired = '1';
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
    const li = (id) => '<li><b>' + e(nameOf(id)) + '</b><br><a href="' + url(id) + '" target="_blank" rel="noopener">' + url(id) + '</a>' +
      (id === 'last-stand' ? '<br><small>Team battle (red vs blue):</small> <a href="' + url(id) + '&mode=teams" target="_blank" rel="noopener">' + url(id) + '&mode=teams</a>' : '') + '</li>';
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
};
