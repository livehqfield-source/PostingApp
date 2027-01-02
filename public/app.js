{
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const hm = d => pad(d.getHours()) + ':' + pad(d.getMinutes());
const parseYmd = s => { const [a, b, c] = s.split('-').map(Number); return new Date(a, b - 1, c); };
const add = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const mon = d => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); return add(x, -((x.getDay() + 6) % 7)); };
const fmtT = t => { let [h, m] = t.split(':').map(Number); const ap = h >= 12 ? 'pm' : 'am'; h = h % 12 || 12; return h + ':' + pad(m) + ap; };
const DN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtD = d => DN[(d.getDay() + 6) % 7] + ' ' + MN[d.getMonth()] + ' ' + d.getDate();
const fmtWhen = iso => { const d = new Date(iso); return fmtD(d) + ', ' + fmtT(hm(d)); };
const kf = v => v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : v >= 1e4 ? Math.round(v / 1e3) + 'k' : v >= 1e3 ? (v / 1e3).toFixed(1) + 'k' : String(Math.round(v));
const short = (s, n) => s.length > n ? s.slice(0, n - 1) + '…' : s;
const TZ = new Date().getTimezoneOffset();
const SL = { draft: 'Draft', approval: 'Needs approval', changes: 'Changes requested', scheduled: 'Scheduled', publishing: 'Publishing', published: 'Published', partial: 'Partly published', failed: 'Failed' };
const pill = s => `<span class="pill s-${esc(s)}">${esc(SL[s] || s)}</span>`;
const LOCKED = ['published', 'publishing', 'partial'];

let ME = null, BRANDS = [], ACCOUNTS = [], PL = {}, PIDS = [];
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('lhq.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('lhq.' + k, JSON.stringify(v)); } catch { } } };
const firstOfMonth = d => new Date(d.getFullYear(), d.getMonth(), 1);
const ui = { view: 'calendar', brand: 'all', ws: mon(new Date()), ms: firstOfMonth(new Date()), cal: store.get('cal', 'month'), q: '', d: null, range: 30, ap: null, links: {}, posts: [], best: [], explain: false,
  c: { src: '', plats: ['yt', 'ig', 'li', 'x'], tone: 'Friendly', brandId: '', out: [], busy: false, engine: '', warning: '' } };

const placeName = t => ((t || '').replace(/[^\w -]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'game') + '.rbxlx';
async function api(method, path, body) {
  const r = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin' });
  let j = null;
  try { j = await r.json(); } catch { }
  if (r.status === 401 && !path.startsWith('/api/auth')) { showAuth('login'); throw new Error('Please log in.'); }
  if (!r.ok) throw new Error(j?.error || 'Request failed (' + r.status + ')');
  return j;
}

let tT, tU;
function toast(m, undo) { $('#tmsg').textContent = m; $('#tundo').style.display = undo ? '' : 'none'; tU = undo; $('#toast').classList.add('on'); clearTimeout(tT); tT = setTimeout(() => $('#toast').classList.remove('on'), undo ? 6000 : 3200); }
$('#tundo').onclick = () => { if (tU) { const f = tU; tU = null; $('#toast').classList.remove('on'); f(); } };
const fail = e => { if (e.message !== 'Please log in.') toast(e.message); };

const B = id => BRANDS.find(b => b.id === id) || { name: 'Unknown brand', color: '#888888' };
// YouTube shows its own play-button icon; other networks show a coloured letter badge.
const YT_ICON = '<svg viewBox="0 0 28 20" width="24" height="17" aria-hidden="true"><rect width="28" height="20" rx="5.5" fill="#FF0000"/><path d="M11.2 5.6v8.8L18.8 10z" fill="#fff"/></svg>';
const TT_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#010101"/><g transform="translate(3.3 3) scale(.74)"><path d="M16.6 5.82A4.28 4.28 0 0 1 15.54 3h-3.09v12.4a2.59 2.59 0 0 1-2.59 2.5c-1.42 0-2.6-1.16-2.6-2.6 0-1.72 1.66-3.01 3.37-2.48V9.66c-3.45-.46-6.47 2.22-6.47 5.64 0 3.33 2.76 5.7 5.69 5.7 3.14 0 5.69-2.55 5.69-5.7V9.01a7.35 7.35 0 0 0 4.3 1.38V7.3s-1.88.09-3.24-1.48z" fill="#25F4EE" transform="translate(-.7 -.7)"/><path d="M16.6 5.82A4.28 4.28 0 0 1 15.54 3h-3.09v12.4a2.59 2.59 0 0 1-2.59 2.5c-1.42 0-2.6-1.16-2.6-2.6 0-1.72 1.66-3.01 3.37-2.48V9.66c-3.45-.46-6.47 2.22-6.47 5.64 0 3.33 2.76 5.7 5.69 5.7 3.14 0 5.69-2.55 5.69-5.7V9.01a7.35 7.35 0 0 0 4.3 1.38V7.3s-1.88.09-3.24-1.48z" fill="#FE2C55" transform="translate(.7 .7)"/><path d="M16.6 5.82A4.28 4.28 0 0 1 15.54 3h-3.09v12.4a2.59 2.59 0 0 1-2.59 2.5c-1.42 0-2.6-1.16-2.6-2.6 0-1.72 1.66-3.01 3.37-2.48V9.66c-3.45-.46-6.47 2.22-6.47 5.64 0 3.33 2.76 5.7 5.69 5.7 3.14 0 5.69-2.55 5.69-5.7V9.01a7.35 7.35 0 0 0 4.3 1.38V7.3s-1.88.09-3.24-1.48z" fill="#fff"/></g></svg>';
const badge = k => { if (k === 'yt') return `<span class="b yt" title="YouTube">${YT_ICON}</span>`; if (k === 'tt') return `<span class="b tt" title="TikTok">${TT_ICON}</span>`; const p = PL[k] || { short: '?', color: '#888', name: k }; return `<span class="b" style="background:${esc(p.color)}" title="${esc(p.name)}">${esc(p.short)}</span>`; };
const sw = c => `<i class="sw" style="background:${esc(c)}"></i>`;
const brandQ = () => ui.brand === 'all' ? '' : '&brand=' + encodeURIComponent(ui.brand);
const visible = ps => ui.brand === 'all' ? ps : ps.filter(p => p.brandId === ui.brand);
const defaultBrand = () => ui.brand !== 'all' ? ui.brand : (BRANDS[0] && BRANDS[0].id) || '';
const aiOn = () => ME && ME.workspace.aiEnabled;
const connected = (brandId, pid) => ACCOUNTS.some(a => a.brand_id === brandId && a.platform === pid && a.status === 'ok' && !a.demo);

/* ---------- Auth ---------- */
// Logged out (or the session ran out): go to the login page, then come back here.
function showAuth() {
  location.replace('/login?next=' + encodeURIComponent('/app' + location.search + location.hash));
  return new Promise(() => {}); // stop here while the page changes
}

async function loadBase() {
  const me = await api('GET', '/api/me');
  const [brands, accounts] = await Promise.all([api('GET', '/api/brands'), api('GET', '/api/accounts')]);
  ME = me; BRANDS = brands; ACCOUNTS = accounts;
  PL = {}; for (const p of me.platforms) PL[p.id] = p; PIDS = me.platforms.map(p => p.id);
  if (ui.brand !== 'all' && !BRANDS.some(b => b.id === ui.brand)) ui.brand = 'all';
  if (!BRANDS.some(b => b.id === ui.c.brandId)) ui.c.brandId = defaultBrand();
}
async function boot() {
  try { await loadBase(); } catch { return; }
  $('#auth').hidden = true; $('#app').hidden = false;
  route(); refreshLeadCount();
  const qs = new URLSearchParams(location.search);
  if (qs.has('connected')) { ui.brand = qs.get('only') && BRANDS.some(b => b.id === qs.get('brand')) ? qs.get('brand') : 'all'; store.set('brand', ui.brand); render(); }
  if (qs.has('pick')) {
    ui.brand = qs.get('brand') && BRANDS.some(b => b.id === qs.get('brand')) ? qs.get('brand') : 'all'; store.set('brand', ui.brand); render();
    openPick(qs.get('pick')).catch(fail);
    history.replaceState(null, '', location.pathname + location.hash);
  }
  if (qs.has('connected') || qs.has('error')) {
    toast(qs.has('connected') ? 'Connected ' + qs.get('connected') : qs.get('error'));
    history.replaceState(null, '', location.pathname + location.hash);
  }
}

/* ---------- Shell ---------- */
const ICON = { calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>', compose: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14 6l4 4"/>', analytics: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>', team: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6"/><path d="M16 5.2a3.2 3.2 0 010 5.6M17.5 14.4c2.1.8 3.5 2.9 3.5 5.6"/>', leads: '<path d="M4 4h16v12H5.2L4 17.5z"/><path d="M8 9h8M8 12h5"/>', website: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18"/>', comments: '<path d="M21 12a8 8 0 01-11.6 7.1L4 21l1.9-5.4A8 8 0 1121 12z"/>', approvals: '<path d="M5 12l4 4 10-10"/><rect x="2" y="2" width="20" height="20" rx="3"/>', tiktok: '<path d="M14 3v11.5a3.5 3.5 0 11-3.5-3.5"/><path d="M14 3c.5 2.6 2.4 4.5 5 5"/>', apps: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>', games: '<rect x="2" y="7" width="20" height="11" rx="5.5"/><path d="M7 10.5v4M5 12.5h4M15.5 11.5h.01M18 14h.01"/>', connections: '<path d="M9 15l6-6"/><path d="M11 6l1-1a4 4 0 016 6l-1 1M13 18l-1 1a4 4 0 01-6-6l1-1"/>', settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>' };
const NAV = () => [['calendar', 'Calendar'], ['comments', 'Comments'], ...(aiOn() ? [['compose', 'AI composer']] : []), ['analytics', 'Analytics'], ['approvals', 'Approvals'], ['leads', 'Leads'], ['team', 'Team'], ['website', 'Website'], ['apps', 'Apps'], ['games', 'Game store'], ['tiktok', 'TikTok'], ['connections', 'Connections'], ['settings', 'Settings']];
let approvalCount = 0, leadCount = 0;
async function refreshLeadCount() { try { leadCount = (await api('GET', '/api/leads')).filter(l => l.status === 'new').length; side(); } catch { } }
const newComments = () => ACCOUNTS.reduce((n, a) => n + (a.new_comments || 0), 0);
const unreplied = () => ACCOUNTS.filter(a => ui.brand === 'all' || a.brand_id === ui.brand).reduce((n, a) => n + (a.unreplied || 0), 0);
function side() {
  $('#nav').innerHTML = NAV().map(([k, l]) => `<a href="#${k}" class="${ui.view === k ? 'on' : ''}"${ui.view === k ? ' aria-current="page"' : ''}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>${l}${k === 'approvals' && approvalCount ? `<span class="ct">${approvalCount}</span>` : ''}${k === 'leads' && leadCount ? `<span class="ct" title="New enquiries">${leadCount}</span>` : ''}${k === 'comments' && unreplied() ? `<span class="ct" title="Comments waiting for a reply">${unreplied()}</span>` : ''}</a>`).join('');
  $('#brands').innerHTML = [{ id: 'all', name: 'All brands', color: 'transparent' }, ...BRANDS].map(b => `<button data-act="brand" data-id="${esc(b.id)}" class="${ui.brand === b.id ? 'on' : ''}"><i class="sw" style="background:${esc(b.color)};${b.id === 'all' ? 'box-shadow:inset 0 0 0 2px currentColor' : ''}"></i>${esc(b.name)}</button>`).join('');
  $('#who').innerHTML = `<b>${esc(ME.workspace.name)}</b><br>${esc(ME.user.email)}`;
}
async function refreshApprovalCount() {
  try { const ps = await api('GET', '/api/posts?from=' + encodeURIComponent(add(new Date(), -60).toISOString())); approvalCount = visible(ps).filter(p => p.status === 'approval').length; side(); } catch { }
}

/* ---------- Calendar ---------- */
function card(p) {
  const d = new Date(p.scheduledAt), lock = LOCKED.includes(p.status) || !!p.source;
  return `<div class="pc cc${['approval', 'changes', 'failed', 'partial'].includes(p.status) ? ' alert' : ''}${lock ? ' pub' : ''}" style="--cc:${esc(B(p.brandId).color)}" role="button" tabindex="0" draggable="${!lock}" data-act="open" data-id="${esc(p.id)}">
  <span class="pt"><span class="t">${fmtT(hm(d))}</span><span class="bs">${p.platforms.map(badge).join('')}</span></span>
  <span class="tx">${p.image ? `<img class="qth" src="${esc(p.image.url)}" alt="" loading="lazy">` : ''}${esc(p.text)}</span>
  <span class="pf">${ui.brand === 'all' ? `<span class="bn">${sw(B(p.brandId).color)}${esc(B(p.brandId).name)}</span>` : ''}${pill(p.status)}${p.demo ? '<span class="tag">Sample</span>' : ''}${p.source ? `<span class="tag">From ${esc(PL[p.source]?.name || 'network')}</span>` : ''}</span></div>`;
}
/* Month view: whole weeks covering the month; each day lists its posts compactly. */
function monthRange() { const a = mon(ui.ms), last = new Date(ui.ms.getFullYear(), ui.ms.getMonth() + 1, 0); const weeks = Math.ceil((Math.round((last - a) / 864e5) + 1) / 7); return [a, add(a, weeks * 7), weeks]; }
function mcard(p) {
  const d = new Date(p.scheduledAt), lock = LOCKED.includes(p.status) || !!p.source;
  const title = (p.youtube && p.youtube.title) || (p.remote && p.remote.title) || p.text.split('\n')[0];
  return `<div class="pc mini cc ms-${esc(p.status)}${['approval', 'changes', 'failed', 'partial'].includes(p.status) ? ' alert' : ''}${lock ? ' pub' : ''}" style="--cc:${esc(B(p.brandId).color)}" role="button" tabindex="0" draggable="${!lock}" data-act="open" data-id="${esc(p.id)}" title="${esc(B(p.brandId).name)} · ${esc(SL[p.status] || p.status)}: ${esc(title)}">
  ${['approval', 'changes', 'failed', 'partial'].includes(p.status) ? '<i class="rd" aria-label="Needs attention"></i>' : ''}<span class="mt">${fmtT(hm(d))}</span>${p.platforms.slice(0, 2).map(badge).join('')}<span class="mx">${esc(title)}</span></div>`;
}
/** Each day groups posts by client (same order as the client list), then by time. */
function byClient(ps) { const o = id => { const i = BRANDS.findIndex(b => b.id === id); return i < 0 ? 1e3 : i; }; return [...ps].sort((a, b) => o(a.brandId) - o(b.brandId) || a.scheduledAt.localeCompare(b.scheduledAt)); }
function monthGrid() {
  const today = ymd(new Date()), q = ui.q.toLowerCase(), [a, , weeks] = monthRange(), m = ui.ms.getMonth();
  const ps = byClient(visible(ui.posts).filter(p => !q || p.text.toLowerCase().includes(q)));
  const head = DN.map(n => `<div class="mh">${n}</div>`).join('');
  return head + [...Array(weeks * 7)].map((_, i) => {
    const d = add(a, i), ds = ymd(d), items = ps.filter(p => ymd(new Date(p.scheduledAt)) === ds), MAX = 4;
    return `<section class="day mday${ds === today ? ' today' : ''}${ds < today ? ' past' : ''}${d.getMonth() !== m ? ' other' : ''}" data-date="${ds}">
    <div class="dh"><b>${d.getDate()}</b>${ds >= today && BRANDS.length ? `<button class="add" data-act="slot" data-date="${ds}" data-time="09:00" aria-label="New post on ${esc(fmtD(d))}">+</button>` : ''}</div>
    <div class="posts">${items.slice(0, MAX).map(mcard).join('')}${items.length > MAX ? `<button class="more" data-act="weekof" data-date="${ds}">+${items.length - MAX} more</button>` : ''}</div></section>`;
  }).join('');
}
function grid() {
  if (ui.cal === 'month') return monthGrid();
  const today = ymd(new Date()), q = ui.q.toLowerCase();
  const ps = byClient(visible(ui.posts).filter(p => !q || p.text.toLowerCase().includes(q)));
  return [...Array(7)].map((_, i) => {
    const d = add(ui.ws, i), ds = ymd(d);
    const items = ps.filter(p => ymd(new Date(p.scheduledAt)) === ds);
    const bt = ui.best[i] || { time: '12:00', fromData: false };
    const free = ds >= today && !items.some(p => hm(new Date(p.scheduledAt)) === bt.time) && !(ds === today && bt.time <= hm(new Date()));
    return `<section class="day${ds === today ? ' today' : ''}${ds < today ? ' past' : ''}" data-date="${ds}"><div class="dh"><span>${DN[i]}</span><b>${d.getDate()}</b></div>
    <div class="posts">${items.map(card).join('')}${free ? `<button class="slot" data-act="slot" data-date="${ds}" data-time="${bt.time}">${bt.fromData ? 'Your best time' : 'Suggested time'} ${fmtT(bt.time)}<br>Add a post</button>` : ''}</div></section>`;
  }).join('');
}
function welcome() {
  return `<div class="welcome"><h2>Start with your first brand</h2><p class="sub" style="margin-bottom:16px">A brand is a business or client you post for. Each one gets its own accounts, calendar and approvals. Add as many as you like.</p>
  <form class="row" id="firstbrand"><input type="text" id="fbn" placeholder="e.g. Harbor Coffee Co." aria-label="Brand name" maxlength="80" style="flex:1;min-width:14em"><button class="btn pri" type="submit">Add brand</button></form>
  ${ME && ME.platforms.some(p => p.id === 'yt' && p.availability === 'live') ? `<p class="note" style="margin-top:14px">Or <a href="/api/oauth/youtube/start?brand=new" style="color:inherit;font-weight:600">add a YouTube channel</a> and HQ Live creates the client for you.</p>` : ''}
  <p class="note" style="margin-top:16px">Want to look around first? <button class="link" data-act="demo">Load sample data</button> with two sample brands, a month of posts and analytics. You can remove it any time in Settings.</p></div>`;
}
async function vCal() {
  if (ui.cal === 'month') return vMonth();
  const a = ui.ws, b = add(ui.ws, 7);
  [ui.posts, ui.best] = await Promise.all([
    api('GET', `/api/posts?from=${encodeURIComponent(a.toISOString())}&to=${encodeURIComponent(b.toISOString())}`),
    api('GET', `/api/best-times?tz=${TZ}${brandQ()}`)]);
  const wk = visible(ui.posts), na = wk.filter(p => p.status === 'approval' || p.status === 'changes').length;
  const e = add(ui.ws, 6);
  const lab = MN[a.getMonth()] + ' ' + a.getDate() + ' – ' + (e.getMonth() !== a.getMonth() ? MN[e.getMonth()] + ' ' : '') + e.getDate() + ', ' + e.getFullYear();
  return `<div class="head"><div><h1>${wk.length} post${wk.length === 1 ? '' : 's'} this week${na ? `, ${na} waiting on a client` : ''}</h1><p class="sub">${lab} · drag a post to another day to move it</p></div>
  <div class="row"><input type="search" id="q" placeholder="Search posts" aria-label="Search posts" value="${esc(ui.q)}">
  ${calTools('week')}</div></div>
  ${BRANDS.length ? '' : welcome() + '<div style="height:20px"></div>'}
  ${clientChips(ui.posts)}
  <div class="week" id="grid">${grid()}</div>`;
}

/** One chip per client: the calendar shows every client together, tap one to see only theirs. */
function clientChips(ps) {
  if (BRANDS.length < 2) return '';
  const n = id => ps.filter(p => p.brandId === id).length;
  return `<div class="cchips" role="group" aria-label="Clients">${[{ id: 'all', name: 'All clients', color: '' }, ...BRANDS].map(b => `<button class="chip" data-act="brand" data-id="${esc(b.id)}" aria-pressed="${ui.brand === b.id}">${b.color ? sw(b.color) : ''}${esc(b.name)} <span class="cn">${b.id === 'all' ? ps.length : n(b.id)}</span></button>`).join('')}</div>`;
}
const hasChannels = () => ACCOUNTS.some(a => !a.demo);
function calTools(kind) {
  return `<div class="seg" role="group" aria-label="Calendar view"><button class="btn${ui.cal === 'month' ? ' on' : ''}" data-act="calmode" data-m="month" aria-pressed="${ui.cal === 'month'}">Month</button><button class="btn${ui.cal === 'week' ? ' on' : ''}" data-act="calmode" data-m="week" aria-pressed="${ui.cal === 'week'}">Week</button></div>
  <button class="btn" data-act="prev" aria-label="Previous ${kind}">‹</button><button class="btn" data-act="today">Today</button><button class="btn" data-act="next" aria-label="Next ${kind}">›</button>
  ${hasChannels() ? '<button class="btn" data-act="syncall">Sync all channels</button>' : ''}
  <button class="btn pri" data-act="new"${BRANDS.length ? '' : ' disabled'}>New post</button>`;
}
async function vMonth() {
  const [a, b] = monthRange();
  ui.posts = await api('GET', `/api/posts?from=${encodeURIComponent(a.toISOString())}&to=${encodeURIComponent(b.toISOString())}`);
  const inMonth = visible(ui.posts).filter(p => new Date(p.scheduledAt).getMonth() === ui.ms.getMonth());
  const na = inMonth.filter(p => p.status === 'approval' || p.status === 'changes').length, sch = inMonth.filter(p => p.status === 'scheduled').length;
  const month = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][ui.ms.getMonth()];
  return `<div class="head"><div><h1>${month} ${ui.ms.getFullYear()}</h1><p class="sub">${inMonth.length} post${inMonth.length === 1 ? '' : 's'}${sch ? `, ${sch} scheduled` : ''}${na ? `, ${na} waiting on a client` : ''} · drag a post to another day to move it</p></div>
  <div class="row"><input type="search" id="q" placeholder="Search posts" aria-label="Search posts" value="${esc(ui.q)}">${calTools('month')}</div></div>
  ${BRANDS.length ? '' : welcome() + '<div style="height:20px"></div>'}
  ${clientChips(ui.posts.filter(p => new Date(p.scheduledAt).getMonth() === ui.ms.getMonth()))}
  <div class="month" id="grid">${monthGrid()}</div>
  <div class="legend">${BRANDS.length > 1 ? '<span>Each colour is a client.</span>' : ''}<span>Faded: already published</span><span><i class="rd"></i> needs approval</span><span>Change a client's colour in Settings</span></div>`;
}
/** Show the calendar around this date (both views). */
function focusDate(d) { ui.ws = mon(d); ui.ms = firstOfMonth(d); }

/* ---------- Post editor ---------- */
function resetClip() { if (ui.clipUrl) URL.revokeObjectURL(ui.clipUrl); ui.clip = null; ui.clipUrl = null; ui.dropClip = false; }
const clipSrc = d => ui.clipUrl || (!ui.dropClip && d.clip && d.clip.url) || '';
function resetPhoto() { if (ui.photoUrl) URL.revokeObjectURL(ui.photoUrl); ui.photo = null; ui.photoUrl = null; ui.dropPhoto = false; }
function openD(p) { ui.ttc = {}; ui.ttLong = 0; ui.video = null; resetPhoto(); resetClip(); ui.d = JSON.parse(JSON.stringify(p)); drawer(); $('#drawer').classList.add('on'); $('#scrim').classList.add('on'); setTimeout(() => { const t = $('#dtext'); if (t && !t.readOnly) t.focus(); }, 230); }
function closeD() { ui.panel = false; ui.d = null; ui.video = null; resetPhoto(); resetClip(); $('#drawer').classList.remove('on'); $('#scrim').classList.remove('on'); }
function newPost(date, time) { openD({ id: null, brandId: defaultBrand(), text: '', platforms: ['yt'], date: date || ymd(add(new Date(), 1)), time: time || '09:00', status: 'draft', note: '', targets: [], demo: false }); }
function fromPost(p) { const d = new Date(p.scheduledAt); return { ...p, date: ymd(d), time: hm(d) }; }
function syncD() {
  const d = ui.d; if (!d || !$('#dtext')) return;
  d.text = $('#dtext').value; d.date = $('#ddate').value || d.date; d.time = $('#dtime').value || d.time;
  if ($('#dbrand')) d.brandId = $('#dbrand').value;
  if ($('#dyt')) d.youtubeTitle = $('#dyt').value;
  const mode = document.querySelector('input[name="ttmode"]:checked');
  if (mode) {
    const on = id => !!($(id) && $(id).checked), t = { mode: mode.value };
    if (t.mode === 'direct') Object.assign(t, { privacy: $('#ttpriv') ? $('#ttpriv').value || undefined : (d.tiktok || {}).privacy, comment: on('#ttcom'), duet: on('#ttduet'), stitch: on('#ttstitch'), disclose: on('#ttdis'), yourBrand: on('#ttdis') && on('#ttyb'), branded: on('#ttdis') && on('#ttbc') });
    d.tiktok = t;
  }
}
function countLine(d) {
  const n = [...d.text].length, over = d.platforms.filter(k => PL[k] && n > PL[k].limit), lim = d.platforms.length ? Math.min(...d.platforms.map(k => PL[k]?.limit || 1e5)) : 0;
  return { cls: over.length ? 'cnt bad' : 'cnt', txt: n + ' / ' + (lim || '–') + (over.length ? ' · too long for ' + over.map(k => PL[k].name).join(', ') : '') };
}
function importedDrawer(d) {
  if (!d.youtube && d.remote) return remoteDrawer(d);
  const v = d.youtube || {}, t = (d.targets || [])[0], vid = v.videoId;
  $('#drawer').innerHTML = `<div class="dtop"><h2>YouTube video</h2><button class="x" data-act="close" aria-label="Close">×</button></div>
  <div class="row" style="margin-top:8px">${pill(d.status)}<span class="tag">From YouTube Studio</span></div>
  ${v.thumbnail ? `<img class="ythumb" src="${esc(v.thumbnail)}" alt="" referrerpolicy="no-referrer">` : ''}
  <h3 style="margin:12px 0 4px">${esc(v.title || d.text.split('\n')[0])}</h3>
  <p class="note" style="margin-top:0">${esc(B(d.brandId).name)} · ${d.status === 'scheduled' ? 'Goes public' : 'Published'} ${esc(fmtWhen(d.scheduledAt))}</p>
  ${t && t.status === 'published' ? `<p class="note">${t.likes} likes · ${t.replies} comments</p>` : ''}
  <div class="row" style="margin-top:14px">${vid ? `<a class="btn pri" href="https://youtu.be/${esc(vid)}" target="_blank" rel="noopener">Watch</a><a class="btn" href="https://studio.youtube.com/video/${esc(vid)}/edit" target="_blank" rel="noopener">Edit in YouTube Studio</a>` : ''}</div>
  <p class="note">This video was scheduled or published in YouTube Studio. Change it there and HQ Live picks up the changes within 15 minutes.</p>
  ${d.text.includes('\n\n') ? `<div class="prev"><div class="pbody">${esc(d.text.slice(d.text.indexOf('\n\n') + 2))}</div></div>` : ''}`;
}
/** A post made directly on Facebook, Instagram, Threads or TikTok: read-only here. */
function remoteDrawer(d) {
  const r = d.remote, t = (d.targets || [])[0], name = PL[d.source]?.name || 'the network';
  $('#drawer').innerHTML = `<div class="dtop"><h2>${esc(name)} post</h2><button class="x" data-act="close" aria-label="Close">×</button></div>
  <div class="row" style="margin-top:8px">${pill(d.status)}<span class="tag">From ${esc(name)}</span></div>
  ${r.thumbnail ? `<img class="ythumb" src="${esc(r.thumbnail)}" alt="" referrerpolicy="no-referrer">` : ''}
  <p class="note">${esc(B(d.brandId).name)} · ${d.status === 'scheduled' ? 'Goes out' : 'Published'} ${esc(fmtWhen(d.scheduledAt))}</p>
  ${t && t.status === 'published' ? `<p class="note">${t.likes} likes · ${t.replies} comments${t.reposts ? ` · ${t.reposts} shares` : ''}</p>` : ''}
  <div class="prev"><div class="pbody">${esc(d.text)}</div></div>
  <div class="row" style="margin-top:14px">${r.url ? `<a class="btn pri" href="${esc(r.url)}" target="_blank" rel="noopener">Open on ${esc(name)}</a>` : ''}</div>
  <p class="note">This was posted directly on ${esc(name)}. Change it there and HQ Live picks up the changes.</p>`;
}
function drawer() {
  if (ui.d && ui.d.source) return importedDrawer(ui.d);
  const d = ui.d, lock = LOCKED.includes(d.status), br = B(d.brandId), cl = countLine(d);
  const missing = d.platforms.filter(k => !connected(d.brandId, k));
  const link = d.id && ui.links[d.id];
  const preview = drawerPreview(d, br);
  $('#drawer').innerHTML = `<div class="dtop"><h2>${d.id ? (lock ? 'Sent post' : 'Edit post') : 'New post'}</h2><button class="x" data-act="close" aria-label="Close">×</button></div>
  <div class="row" style="margin-top:8px">${pill(d.status)}${d.demo ? '<span class="tag">Sample</span>' : ''}</div>
  ${d.note ? `<div class="warn" style="margin-top:12px"><b>Client asked:</b> ${esc(d.note)}</div>` : ''}
  ${d.targets && d.targets.length ? `<div style="margin-top:12px">${d.targets.map(t => `<div class="tg">${badge(t.platform)}<div>${t.status === 'published' ? `${t.platform === 'tt' ? (d.tiktok && d.tiktok.mode === 'direct' ? (d.tiktok.result === 'live' ? 'Posted. It\'s on your TikTok profile now.' : 'Sent to TikTok, which is processing your video. It may take a few minutes to show on your profile. This updates by itself.') : 'Sent to your TikTok inbox') : 'Published'}${t.url ? ` · <a href="${esc(t.url)}" target="_blank" rel="noopener">View post</a>` : ''}${t.likes + t.reposts + t.replies ? ` · ${t.likes} likes, ${t.reposts} reposts, ${t.replies} replies` : ''}` : `<span class="er">${esc(t.error || 'Failed')}</span>`}</div></div>`).join('')}</div>` : ''}
  <label class="f" for="dbrand">Brand</label><select id="dbrand"${lock ? ' disabled' : ''} style="width:100%">${BRANDS.map(b => `<option value="${esc(b.id)}"${b.id === d.brandId ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}</select>
  <label class="f">Platforms</label><div class="row">${PIDS.map(k => `<button class="chip" data-act="dtog" data-p="${k}" aria-pressed="${d.platforms.includes(k)}"${lock ? ' disabled' : ''}>${badge(k)}${esc(PL[k].name)}</button>`).join('')}</div>
  ${!lock && missing.length ? `<p class="note">Not connected for ${esc(br.name)}: ${missing.map(k => esc(PL[k].name)).join(', ')}. These will be skipped when it publishes. <a href="#connections" data-act="close" style="color:inherit">Connections</a></p>` : ''}
  <label class="f" for="dtext">${d.platforms.length === 1 && d.platforms[0] === 'tt' ? 'Title (your TikTok caption)' : 'Post'}</label><textarea id="dtext" rows="7"${lock ? ' readonly' : ''} maxlength="63206">${esc(d.text)}</textarea>
  <div class="${cl.cls}" id="dcnt">${esc(cl.txt)}</div>
  ${d.platforms.some(k => k !== 'yt' && k !== 'tt') ? photoBlock(d, lock) : ''}
  ${d.platforms.includes('tt') ? ttBlock(d, lock) : ''}
  ${d.platforms.includes('yt') ? ytBlock(d, lock) : ''}
  <div class="g2"><div><label class="f" for="ddate">Date</label><input type="date" id="ddate" value="${d.date}"${lock ? ' disabled' : ''} style="width:100%"></div><div><label class="f" for="dtime">Time</label><input type="time" id="dtime" value="${d.time}"${lock ? ' disabled' : ''} style="width:100%"></div></div>
  ${ttDirectOn(d) ? preview + ttAgree(d) : ''}
  <div class="row" style="margin-top:18px">${lock ? `<button class="btn" data-act="ddup">Duplicate as new</button>` : `
    <button class="btn pri" data-gate data-act="dsave" data-s="scheduled">${d.status === 'failed' ? 'Reschedule' : 'Schedule'}</button>
    ${d.status === 'approval' || d.status === 'changes' ? `<button class="btn" data-gate data-act="dapprove">Approve</button>` : `<button class="btn red" data-gate data-act="dsend">Send for approval</button>`}
    <button class="btn" data-act="dsave" data-s="draft">Save draft</button>
    ${(d.id || ttDirectOn(d)) && !d.demo ? `<button class="btn" data-gate data-act="dpub">${ttDirectOn(d) && d.platforms.length === 1 ? 'Post to TikTok now' : 'Publish now'}</button>` : ''}
    ${aiOn() ? `<button class="btn" data-act="dai">Rewrite with AI</button>` : ''}
    ${d.id ? `<button class="btn" data-act="ddup">Duplicate</button><button class="btn" data-act="ddel">Delete</button>` : ''}`}</div>
  <p class="note er" id="ttwhy" role="status" hidden></p>
  ${link ? `<div class="linkbox"><span class="url">${esc(link)}</span><button class="btn sm" data-act="copy" data-url="${esc(link)}">Copy link</button></div><p class="note">Send this to your client. They can approve or ask for changes without an account.</p>` : ''}
  ${ttDirectOn(d) ? '' : preview}`;
  ttGate(); ttPoll();
}
const ttDirectOn = d => !!(ME.tiktokDirect && d.platforms.includes('tt') && (d.tiktok || {}).mode === 'direct');
/** Why this can't go to TikTok yet, in TikTok's own words where it asks for them. Empty when it can. */
function ttIssue(d) {
  if (!ttDirectOn(d)) return '';
  const t = d.tiktok, c = (ui.ttc || {})[d.brandId];
  if (!c || c.loading) return 'Checking your TikTok account…';
  if (c.error) return c.error;
  if (!clipSrc(d)) return 'Add a video first.';
  if (ui.ttLong) return `This video is ${ui.ttLong} seconds. This TikTok account can post videos up to ${c.maxSeconds} seconds.`;
  if (!t.privacy || !c.privacyOptions.includes(t.privacy)) return 'Choose who can see this video.';
  if (t.disclose && !t.yourBrand && !t.branded) return 'You need to indicate if your content promotes yourself, a third party, or both.';
  if (t.disclose && t.branded && t.privacy === 'SELF_ONLY') return 'Branded content visibility cannot be set to private.';
  return '';
}
function ttGate() {
  const d = ui.d, out = $('#ttwhy'); if (!d || !out) return;
  const why = LOCKED.includes(d.status) ? '' : ttIssue(d);
  document.querySelectorAll('#drawer [data-gate]').forEach(b => { b.disabled = !!why; b.title = why; });
  out.textContent = why; out.hidden = !why;
}
/** While TikTok is processing a video that was just posted, asks how it's going every 5 seconds (for up to 10 minutes). */
function ttPoll() {
  clearTimeout(ttPoll.t); const d = ui.d;
  if (!d || !ttDirectOn(d) || !d.id || d.tiktok.result || !(d.targets || []).some(t => t.platform === 'tt' && t.status === 'published')) return;
  if (ttPoll.id !== d.id) { ttPoll.id = d.id; ttPoll.n = 0; }
  if (ttPoll.n++ >= 120) return;
  ttPoll.t = setTimeout(async () => {
    let p = null; try { p = await api('GET', `/api/posts/${d.id}/tiktok-status`); } catch { /* ask again */ }
    if (!ui.d || ui.d.id !== d.id) return;
    if (p && p.tiktok && p.tiktok.result) { ui.d = fromPost(p); drawer(); render(); toast(p.tiktok.result === 'live' ? 'Your video is on TikTok' : 'TikTok couldn\'t post this video. See the details.'); } else ttPoll();
  }, 5000);
}
const ttAgree = d => `<p class="note ttagree">By posting, you agree to TikTok's ${d.tiktok.disclose && d.tiktok.branded ? '<a href="https://www.tiktok.com/legal/page/global/bc-policy/en" target="_blank" rel="noopener">Branded Content Policy</a> and ' : ''}<a href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" target="_blank" rel="noopener">Music Usage Confirmation</a>.</p>
  <p class="note">After you post, it may take a few minutes for the video to process and be visible on your profile.</p>`;
function drawerPreview(d, br) {
  return `<div class="prev"><div class="ph"><span class="av" style="background:${esc(br.color)}"></span><div><b>${esc(br.name)}</b><div style="font-size:12px;color:var(--mute)">${esc(fmtD(parseYmd(d.date)))}, ${fmtT(d.time)}</div></div></div>
  ${d.platforms.includes('tt') && clipSrc(d) ? `<video class="pvid" src="${esc(clipSrc(d))}${ui.clipUrl ? '' : '#t=0.1'}"${!ui.clipUrl && photoSrc(d) ? ` poster="${esc(photoSrc(d))}"` : ''} controls playsinline loop preload="metadata" aria-label="The TikTok video"></video>` : ''}${photoSrc(d) && !(d.platforms.length === 1 && d.platforms[0] === 'tt') ? `<img class="pimg" src="${esc(photoSrc(d))}" alt="">` : ''}<div class="pbody" id="dprev">${esc(d.text) || '<span style="color:var(--mute)">Your post preview</span>'}</div></div>`;
}
const photoSrc = d => ui.photoUrl || (!ui.dropPhoto && d.image && d.image.url) || '';
function photoBlock(d, lock) {
  const src = photoSrc(d);
  return `<div class="ytb"><label class="f" for="dphoto">Photo</label>
  ${src ? `<div class="phrow"><img src="${esc(src)}" alt="The post's photo">${lock ? '' : '<button class="btn sm" data-act="dphotox">Remove photo</button>'}</div>` : ''}
  ${lock ? '' : `<input type="file" id="dphoto" accept="image/jpeg,image/png,image/webp">`}
  <p class="note">${ui.photo ? 'New photo. It uploads when you save.' : src ? 'Goes out with the post on Facebook, Instagram and Threads.' : 'Optional on Facebook and Threads. Instagram needs one.'}${d.platforms.includes('tt') ? ' TikTok uses the video below.' : ''}</p></div>`;
}
/* Shrinks big photos to at most 2048 px wide/high before uploading, so they stay well under the size limit. */
async function shrinkPhoto(file) {
  if (file.size < 1.5 * 1048576 && file.type !== 'image/png') return file;
  try {
    const bmp = await createImageBitmap(file), k = Math.min(1, 2048 / Math.max(bmp.width, bmp.height));
    const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(bmp, 0, 0, cv.width, cv.height);
    const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.9));
    return blob && blob.size < file.size ? blob : file;
  } catch { return file; }
}
async function uploadPhoto(postId, file) {
  const f = await shrinkPhoto(file);
  const r = await fetch(`/api/posts/${postId}/image`, { method: 'PUT', credentials: 'same-origin', headers: { 'x-livehq-upload': '1', 'content-type': f.type || 'image/jpeg' }, body: f });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'The photo didn\'t upload. Try again.');
}
function ttBlock(d, lock) {
  const has = !ui.dropClip && d.clip, file = ui.clip;
  const state = file ? `Ready: ${esc(file.name)} (${(file.size / 1048576).toFixed(1)} MB). It uploads when you save.`
    : has ? `Video added (${(d.clip.size / 1048576).toFixed(1)} MB).` : 'No video yet. TikTok needs a video (MP4, under 8 MB).';
  const direct = ME.tiktokDirect && (d.tiktok || {}).mode === 'direct';
  const how = direct ? '' : ME.tiktokUpload ? 'When this post goes out, the video is sent to your TikTok inbox. TikTok notifies you: open it, add a sound, paste the caption and tap Post.' : 'Sending to TikTok isn\'t switched on yet, so post this one in the TikTok app.';
  return `<div class="ytb"><label class="f" for="dclip">TikTok video</label>
  ${(has || file) && !lock ? '<div class="row" style="margin-bottom:6px"><button class="btn sm" data-act="dclipx">Remove video</button></div>' : ''}
  ${lock ? '' : '<input type="file" id="dclip" accept="video/mp4,video/quicktime">'}
  <p class="note">${state} ${how}</p>${ME.tiktokDirect ? ttDirectBlock(d, lock) : ''}</div>`;
}
/* ---------- TikTok Direct Post (TikTok's content sharing guidelines) ---------- */
const TT_PRIVACY = { PUBLIC_TO_EVERYONE: 'Everyone', MUTUAL_FOLLOW_FRIENDS: 'Friends (followers you follow back)', FOLLOWER_OF_CREATOR: 'Followers', SELF_ONLY: 'Only me' };
async function loadCreator(brandId) {
  ui.ttc = ui.ttc || {}; if (ui.ttc[brandId]) return;
  ui.ttc[brandId] = { loading: true };
  try { ui.ttc[brandId] = await api('GET', `/api/brands/${brandId}/tiktok`); } catch (e) { ui.ttc[brandId] = { error: e.message }; }
  if (ui.d && ui.d.brandId === brandId) { syncD(); drawer(); }
}
function ttDirectBlock(d, lock) {
  const t = d.tiktok || { mode: 'inbox' }, direct = t.mode === 'direct', dis = lock ? ' disabled' : '';
  let h = `<label class="f">How it goes to TikTok</label>
  <div class="ttmode"><label><input type="radio" name="ttmode" value="direct"${direct ? ' checked' : ''}${dis}> Post directly to my TikTok</label>
  <label><input type="radio" name="ttmode" value="inbox"${direct ? '' : ' checked'}${dis}> Send to my TikTok inbox (I tap Post myself)</label></div>`;
  if (!direct) return h;
  ui.ttc = ui.ttc || {};
  const c = ui.ttc[d.brandId];
  if (!c) { setTimeout(() => loadCreator(d.brandId)); return h + '<p class="note">Checking your TikTok account…</p>'; }
  if (c.loading) return h + '<p class="note">Checking your TikTok account…</p>';
  if (c.error) return h + `<p class="note er">${esc(c.error)}</p>`;
  const branded = t.disclose && t.branded;
  h += `<div class="ttwho">${c.avatar ? `<img src="${esc(c.avatar)}" alt="" referrerpolicy="no-referrer">` : ''}<div>Posting to <b>${esc(c.nickname)}</b>${c.username ? ` <span style="color:var(--mute)">@${esc(c.username)}</span>` : ''}</div></div>
  <p class="note">Your TikTok title is the text above. You can change it until the video is posted.</p>
  <label class="f" for="ttpriv">Who can see this video</label>
  <select id="ttpriv"${dis} style="width:100%"><option value=""${t.privacy ? '' : ' selected'} disabled>Choose who can see this</option>
  ${c.privacyOptions.map(o => `<option value="${o}"${t.privacy === o ? ' selected' : ''}${o === 'SELF_ONLY' && branded ? ' disabled title="Branded content visibility cannot be set to private."' : ''}>${esc(TT_PRIVACY[o] || o)}${o === 'SELF_ONLY' && branded ? ' (branded content can\'t be private)' : ''}</option>`).join('')}</select>
  ${branded && c.privacyOptions.includes('SELF_ONLY') ? '<p class="note">Branded content visibility cannot be set to private.</p>' : ''}
  <label class="f">Allow users to</label>
  <div class="ttchk">
    <label><input type="checkbox" id="ttcom"${t.comment && !c.commentOff ? ' checked' : ''}${c.commentOff ? ' disabled' : dis}> Comment</label>
    <label><input type="checkbox" id="ttduet"${t.duet && !c.duetOff ? ' checked' : ''}${c.duetOff ? ' disabled' : dis}> Duet</label>
    <label><input type="checkbox" id="ttstitch"${t.stitch && !c.stitchOff ? ' checked' : ''}${c.stitchOff ? ' disabled' : dis}> Stitch</label></div>
  ${c.commentOff || c.duetOff || c.stitchOff ? '<p class="note">Greyed out: turned off in this account\'s TikTok privacy settings.</p>' : ''}
  <label class="f"><input type="checkbox" id="ttdis"${t.disclose ? ' checked' : ''}${dis}> Disclose video content</label>
  <p class="note">Turn this on if this content promotes yourself, a brand, product or service.</p>
  ${t.disclose ? `<div class="ttchk" style="flex-direction:column;align-items:flex-start">
    <label><input type="checkbox" id="ttyb"${t.yourBrand ? ' checked' : ''}${dis}> <span><b>Your brand</b>: You are promoting yourself or your own business. This content will be classified as Brand Organic.</span></label>
    <label><input type="checkbox" id="ttbc"${t.branded ? ' checked' : ''}${t.privacy === 'SELF_ONLY' ? ' disabled' : dis}> <span><b>Branded content</b>: You are promoting another brand or a third party. This content will be classified as Branded Content.${t.privacy === 'SELF_ONLY' ? ' Visibility for branded content can\'t be private.' : ''}</span></label></div>
    ${!t.yourBrand && !t.branded ? '' : `<p class="note">Your photo/video will be labeled as '${branded ? 'Paid partnership' : 'Promotional content'}'</p>`}` : ''}`;
  setTimeout(() => { const v = document.querySelector('#drawer video.pvid'); if (!v) { ui.ttLong = 0; return; } const chk = () => { ui.ttLong = v.duration > c.maxSeconds ? Math.round(v.duration) : 0; ttGate(); }; if (v.readyState >= 1) chk(); else v.addEventListener('loadedmetadata', chk, { once: true }); });
  return h;
}
async function uploadClip(postId, file) {
  const r = await fetch(`/api/posts/${postId}/clip`, { method: 'PUT', credentials: 'same-origin', headers: { 'x-livehq-upload': '1', 'content-type': file.type || 'video/mp4' }, body: file });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'The video didn\'t upload. Try again.');
}
function ytBlock(d, lock) {
  const v = d.youtube || {}, file = ui.video;
  const state = file ? `Ready to upload: ${esc(file.name)} (${(file.size / 1048576).toFixed(1)} MB). It uploads when you save.`
    : v.videoId ? `Video uploaded to YouTube as private. It goes public when this post publishes.`
    : v.uploading ? 'An earlier upload didn\'t finish. Choose the video again.' : 'No video yet. YouTube needs a video.';
  return `<div class="ytb"><label class="f" for="dyt">YouTube title</label><input type="text" id="dyt" maxlength="100" value="${esc(d.youtubeTitle ?? v.title ?? '')}" placeholder="Uses the first line of the post if empty"${lock ? ' disabled' : ''} style="width:100%">
  ${lock ? '' : `<label class="f" for="dvid">YouTube video</label><input type="file" id="dvid" accept="video/*">`}
  <p class="note" id="dvidn">${state}</p></div>`;
}
const bodyOf = (d, status) => ({ brandId: d.brandId, text: d.text, platforms: d.platforms, scheduledAt: new Date(d.date + 'T' + d.time).toISOString(), status, ...(d.platforms.includes('yt') && d.youtubeTitle !== undefined ? { youtubeTitle: d.youtubeTitle } : {}), ...(d.platforms.includes('tt') && d.tiktok ? { tiktok: d.tiktok } : {}) });
async function saveD(status) {
  syncD(); const d = ui.d;
  if (!d.brandId) throw new Error('Add a brand first.');
  let saved = d.id ? await api('PATCH', '/api/posts/' + d.id, bodyOf(d, status)) : await api('POST', '/api/posts', bodyOf(d, status));
  ui.d = fromPost(saved);
  if (ui.photo || ui.dropPhoto) {
    if (ui.photo) await uploadPhoto(saved.id, ui.photo); else await api('DELETE', `/api/posts/${saved.id}/image`);
    resetPhoto(); saved = (await api('GET', '/api/posts?from=' + encodeURIComponent(new Date(0).toISOString()))).find(x => x.id === saved.id) || saved; ui.d = fromPost(saved);
  }
  if (ui.clip || ui.dropClip) {
    if (ui.clip) await uploadClip(saved.id, ui.clip); else await api('DELETE', `/api/posts/${saved.id}/clip`);
    resetClip(); saved = (await api('GET', '/api/posts?from=' + encodeURIComponent(new Date(0).toISOString()))).find(x => x.id === saved.id) || saved; ui.d = fromPost(saved);
  }
  if (ui.video && d.platforms.includes('yt')) { await uploadVideo(saved.id, ui.video, d.youtubeTitle); ui.video = null; saved = (await api('GET', '/api/posts?from=' + encodeURIComponent(new Date(0).toISOString()))).find(x => x.id === saved.id) || saved; ui.d = fromPost(saved); }
  return saved;
}
/* Sends the video to YouTube in 8 MB pieces through HQ Live, retrying a piece up to 3 times. */
async function uploadVideo(postId, file, title) {
  await api('POST', `/api/posts/${postId}/youtube/upload`, { size: file.size, type: file.type || 'video/mp4', ...(title ? { title } : {}) });
  const CH = 8 * 1024 * 1024; let off = 0, tries = 0;
  while (off < file.size) {
    toast(`Uploading video to YouTube… ${Math.floor(off / file.size * 100)}%`);
    try {
      const r = await fetch(`/api/posts/${postId}/youtube/chunk`, { method: 'PUT', credentials: 'same-origin', headers: { 'x-livehq-upload': '1', 'x-offset': String(off), 'content-type': 'application/octet-stream' }, body: file.slice(off, off + CH) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Upload failed (' + r.status + ')');
      if (j.videoId) { toast('Video uploaded to YouTube (private until the post publishes)'); return j.videoId; }
      off = j.received; tries = 0;
    } catch (e) { if (++tries >= 3) throw new Error('Video upload stopped: ' + e.message); await new Promise(r => setTimeout(r, 2000 * tries)); }
  }
}

/* ---------- AI composer ---------- */
const SAMPLE_SRC = "This winter we're launching a seasonal menu built around three drinks: a gingerbread latte made with real ginger and molasses, a maple oat cortado, and a spiced dark hot chocolate. Everything is made in-house, with no syrup pumps. The menu runs until January 31, and every drink is available iced.";
function outCard(o, i) {
  const n = [...o.text].length, l = PL[o.platform].limit;
  return `<div class="oc"><div class="och">${badge(o.platform)}<b>${esc(PL[o.platform].name)}</b>${connected(ui.c.brandId, o.platform) ? '' : '<span class="tag">Not connected</span>'}<span class="ai">${o.bestFromData ? 'Your best time' : 'Suggested time'}: ${fmtT(o.time)}</span></div>
  <textarea rows="${l <= 300 ? 3 : 6}" data-o="${i}" aria-label="${esc(PL[o.platform].name)} post">${esc(o.text)}</textarea>
  <div class="cnt${n > l ? ' bad' : ''}" id="oc-${i}">${n} / ${l}${n > l ? ' · over the limit' : ''}</div>
  <div class="ofoot"><input type="date" data-od="${i}" value="${o.date}" aria-label="Date"><input type="time" data-ot="${i}" value="${o.time}" aria-label="Time">
  <button class="btn sm" data-act="regen" data-i="${i}">Try another angle</button><button class="btn sm" data-act="crem" data-i="${i}">Remove</button></div></div>`;
}
async function vComp() {
  if (!aiOn()) return `<div class="head"><div><h1>AI is turned off</h1><p class="sub">Write posts yourself from the calendar, or turn AI on in Settings.</p></div></div>`;
  if (!BRANDS.length) return `<div class="head"><div><h1>Add a brand first</h1></div></div>` + welcome();
  ui.best = await api('GET', `/api/best-times?tz=${TZ}&brand=${encodeURIComponent(ui.c.brandId)}`);
  const c = ui.c, engineNote = !ME.ai.claude ? 'No Claude key is set up, so drafts come from the basic built-in writer. Add ANTHROPIC_API_KEY on the server for better drafts.' : 'Drafts are written by Claude. Review each one before it goes out.';
  return `<div class="head"><div><h1>One idea in, a post for every platform out</h1><p class="sub">Paste a blog post, a video script or rough notes. Optional: you can always write posts yourself from the calendar.</p></div></div>
  <div class="cmp"><div class="panel tint">
  <label class="f" for="src" style="margin-top:0">Source content</label><textarea id="src" rows="9" placeholder="${esc(SAMPLE_SRC)}">${esc(c.src)}</textarea>
  <div class="g2"><div><label class="f" for="cbrand">Brand</label><select id="cbrand" style="width:100%">${BRANDS.map(b => `<option value="${esc(b.id)}"${b.id === c.brandId ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}</select></div>
  <div><label class="f" for="tone">Tone</label><select id="tone" style="width:100%">${['Friendly', 'Professional', 'Playful'].map(t => `<option${t === c.tone ? ' selected' : ''}>${t}</option>`).join('')}</select></div></div>
  <label class="f">Platforms</label><div class="row">${PIDS.map(k => `<button class="chip" data-act="ctog" data-p="${k}" aria-pressed="${c.plats.includes(k)}">${badge(k)}${esc(PL[k].name)}</button>`).join('')}</div>
  <div class="row" style="margin-top:16px"><button class="btn pri" data-act="gen"${c.busy ? ' disabled' : ''}>${c.busy ? 'Drafting…' : 'Draft posts'}</button></div>
  <p class="note">${esc(engineNote)}</p></div>
  <div><div class="row" style="justify-content:space-between;margin-bottom:12px"><h2>${c.busy ? 'Drafting' : c.out.length + ' draft' + (c.out.length === 1 ? '' : 's')}</h2>
  <div class="row"><button class="btn red" data-act="sendall"${!c.out.length || c.busy ? ' disabled' : ''}>Send all for approval</button><button class="btn pri" data-act="schedall"${!c.out.length || c.busy ? ' disabled' : ''}>Schedule all</button></div></div>
  ${c.warning ? `<div class="warn">${esc(c.warning)}</div>` : ''}
  <div class="outs">${c.busy ? c.plats.map(() => '<div class="shim"></div>').join('') : c.out.length ? c.out.map(outCard).join('') : '<div class="empty">Paste your content, pick platforms and press Draft posts.</div>'}</div></div></div>`;
}
function slotFor(pid, i) {
  const d = add(new Date(), 1 + (i % 3)), bt = ui.best[(d.getDay() + 6) % 7] || { time: '09:00', fromData: false };
  return { date: ymd(d), time: bt.time, bestFromData: bt.fromData };
}
async function pushOuts(status) {
  const c = ui.c, outs = c.out.filter(o => o.text.trim());
  if (!outs.length) return;
  const links = [];
  for (const o of outs) {
    const p = await api('POST', '/api/posts', { brandId: c.brandId, text: o.text, platforms: [o.platform], scheduledAt: new Date(o.date + 'T' + o.time).toISOString(), status: status === 'approval' ? 'draft' : 'scheduled' });
    if (status === 'approval') { const r = await api('POST', `/api/posts/${p.id}/request-approval`, {}); ui.links[p.id] = r.url; links.push(r.url); }
  }
  const n = outs.length; c.out = [];
  if (status === 'approval') { go('approvals'); toast(n + ' post' + (n === 1 ? '' : 's') + ' sent for approval. Copy the links from Approvals.'); }
  else { focusDate(new Date(outs[0].date + 'T00:00')); go('calendar'); toast(n + ' post' + (n === 1 ? '' : 's') + ' scheduled'); }
}

/* ---------- Analytics ---------- */
let ro = null;
function drawChart(s, series) {
  const W = s.clientWidth, H = s.clientHeight; if (!W || !H) return;
  const v = series.map(x => x.engagement), L = 44, R = W < 520 ? 46 : 60, T = 18, Bm = 28;
  const mx0 = Math.max(1, ...v), p10 = 10 ** Math.floor(Math.log10(mx0)), mx = Math.ceil(mx0 / p10 * 2) / 2 * p10;
  const x = i => L + (W - L - R) * i / Math.max(1, v.length - 1), y = val => T + (H - T - Bm) * (1 - val / mx);
  let g = '';
  for (let k = 0; k <= 4; k++) { const val = mx * k / 4, yy = y(val).toFixed(1); g += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" style="stroke:var(--line)"/><text x="${L - 6}" y="${+yy + 4}" text-anchor="end">${kf(val)}</text>`; }
  const step = Math.ceil(v.length / (W < 520 ? 3 : 6));
  for (let i = 0; i < v.length; i += step) { const d = parseYmd(series[i].day); g += `<text x="${x(i).toFixed(1)}" y="${H - 8}" text-anchor="${i === 0 ? 'start' : 'middle'}">${MN[d.getMonth()]} ${d.getDate()}</text>`; }
  const bw = Math.max(2, Math.min(18, (W - L - R) / v.length * 0.7)), last = v.length - 1;
  s.innerHTML = g + v.map((val, i) => val ? `<rect x="${(x(i) - bw / 2).toFixed(1)}" y="${y(val).toFixed(1)}" width="${bw.toFixed(1)}" height="${(y(0) - y(val)).toFixed(1)}" rx="2" style="fill:${val === mx0 ? 'var(--red)' : 'var(--ink)'}"><title>${series[i].day}: ${val} interactions from ${series[i].posts} post${series[i].posts === 1 ? '' : 's'}</title></rect>` : '').join('') + `<line x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" style="stroke:var(--mute)"/>`;
}
let ANA = null;
async function vAna() {
  const a = ANA = await api('GET', `/api/analytics?days=${ui.range}&tz=${TZ}${brandQ()}${ui.explain ? '&explain=1' : ''}`);
  ui.explain = false;
  const k = a.kpis, ex = a.explanation;
  const ch = c => c === null ? '<span class="up">new</span>' : `<span class="${c >= 0 ? 'up' : 'dn'}">${c >= 0 ? '▲' : '▼'} ${Math.abs(c)}%</span>`;
  const head = `<div class="head"><div><h1>${esc(ex.headline)}</h1><p class="sub">${ui.brand === 'all' ? 'All brands' : esc(B(ui.brand).name)} · likes, reposts, replies and quotes, updated every 15 minutes</p></div>
  <div class="row" role="group" aria-label="Date range">${[7, 30, 90].map(r => `<button class="btn${ui.range === r ? ' pri' : ''}" data-act="range" data-r="${r}">${r} days</button>`).join('')}</div></div>`;
  if (!k.posts.value) return head + `<div class="welcome"><h2>Nothing published in this period</h2><p class="sub">Connect an account, publish a few posts and results show up here. ${BRANDS.some(b => b.demo) ? '' : 'Or <button class="link" data-act="demo">load sample data</button> to see how it looks.'}</p></div>`;
  const mxv = Math.max(1, ...a.platforms.map(p => p.avg));
  const canExplain = ME.ai.claude && aiOn() && ex.engine !== 'claude';
  return head + `<div class="kpis">
  <div class="kpi"><div class="k">Engagement</div><div class="v">${kf(k.engagement.value)}</div>${ch(k.engagement.change)}</div>
  <div class="kpi"><div class="k">Posts published</div><div class="v">${k.posts.value}</div>${ch(k.posts.change)}</div>
  <div class="kpi"><div class="k">Average per post</div><div class="v">${k.perPost.value}</div>${ch(k.perPost.change)}</div>
  <div class="kpi"><div class="k">Followers</div><div class="v">${kf(k.followers.value)}</div><span class="${k.followers.gained >= 0 ? 'up' : 'dn'}">${k.followers.gained >= 0 ? '+' : ''}${k.followers.gained} in ${a.days} days</span></div></div>
  <div class="ana"><div class="panel"><h3>Engagement by day posted</h3><div class="fig" id="chartbox"><svg id="chart" role="img" aria-label="Daily engagement chart"></svg></div></div>
  <div class="panel"><h3>Average engagement per post</h3><div style="margin-top:10px">${a.platforms.map((p, i) => `<div class="bar"><span>${esc(p.name)}</span><span class="tr"><span class="fl${i === 0 ? ' top' : ''}" style="display:block;width:${(p.avg / mxv * 100).toFixed(1)}%"></span></span><span class="n">${p.avg}</span></div>`).join('')}</div></div></div>
  <div class="row" style="justify-content:space-between;margin-top:28px"><h2>What happened, in plain language</h2>${canExplain ? '<button class="btn" data-act="explain">Explain with Claude</button>' : ''}</div>
  <div class="ins">${ex.insights.map(i => `<div class="in"><p><b>${esc(i.title)}.</b> ${esc(i.detail)}</p><span class="w">Next: ${esc(i.action)}</span></div>`).join('')}</div>
  <h2>Top posts</h2><div class="scroll"><table class="stack"><thead><tr><th>Post</th><th>Brand</th><th>Published</th><th class="num">Likes</th><th class="num">Reposts</th><th class="num">Replies</th></tr></thead><tbody>
  ${a.top.map(t => `<tr><td data-l="Post">${t.url ? `<a href="${esc(t.url)}" target="_blank" rel="noopener" style="color:inherit">${esc(short(t.text, 80))}</a>` : esc(short(t.text, 80))}</td><td data-l="Brand">${esc(B(t.brand_id).name)}</td><td data-l="Published">${esc(fmtWhen(t.published_at))}</td><td class="num" data-l="Likes">${t.likes}</td><td class="num" data-l="Reposts">${t.reposts}</td><td class="num" data-l="Replies">${t.replies}</td></tr>`).join('')}</tbody></table></div>`;
}

/* ---------- Website: visitors to the agency website ---------- */
/** Your websites as tiles, like the Apps page. Clicking one opens its visitor numbers in a pop-up. */
const WEBSITES = [
  { id: 'agency', name: 'HQ Live', url: '/', icon: '<img src="/hqlive-icon.svg" width="30" height="30" alt="">', note: 'Your agency website. Click to see its visitors.' },
  { id: 'games', name: 'HQ Live Games', url: '/hub/', icon: '<span aria-hidden="true" style="display:grid;place-items:center;width:30px;height:30px;border-radius:8px;background:#0b1a13;font-size:17px;flex:none">🎮</span>', note: 'Your games and LIVE overlays site. Click to see its visitors.' },
];
const webSite = () => WEBSITES.find(w => w.id === ui.webSite) || WEBSITES[0];
function vWeb() {
  return `<div class="head"><div><h1>Website</h1></div></div>
  <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px">
  ${WEBSITES.map(w => `<button type="button" data-act="webopen" data-site="${w.id}" aria-haspopup="dialog" class="panel tint" style="display:flex;gap:12px;align-items:center;font:inherit;text-align:left;cursor:pointer;color:inherit;padding:14px;margin:0">${w.icon}<span><b style="display:block">${w.name}</b><span class="note" style="display:block;margin-top:2px">${w.note}</span></span></button>`).join('')}
  </div>`;
}
let webSeq = 0, webHtml = '';
async function loadWeb(quiet) {
  const my = ++webSeq, box = $('#webbody');
  try {
    const html = await webStats();
    if (my !== webSeq || (quiet && html === webHtml)) return;
    box.innerHTML = webHtml = html;
  } catch (e) { if (my === webSeq && !quiet) box.innerHTML = webHtml = `<div class="empty">${esc(e.message)} <button class="link" data-act="webretry">Try again</button></div>`; }
}
function closeWeb() { webSeq++; if ($('#webpop').open) $('#webpop').close(); }
async function webStats() {
  const range = [7, 30, 90].includes(ui.range) ? ui.range : 30;
  const site = webSite(), games = site.id === 'games';
  const s = await api('GET', `/api/site-stats?site=${site.id}&days=${range}&tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Johannesburg')}`);
  const k = s.kpis;
  const ch = c => c === null ? '<span class="up">new</span>' : c === 0 ? '<span class="note">no change</span>' : `<span class="${c > 0 ? 'up' : 'dn'}">${c > 0 ? '▲' : '▼'} ${Math.abs(c)}%</span>`;
  const head = `<div class="head"><div><p class="sub">Visitors to ${games ? 'the games and overlays site' : 'your website'} in the last ${range} days, compared with the ${range} days before. Your own visits aren't counted.</p></div>
  <div class="row" role="group" aria-label="Date range">${[7, 30, 90].map(r => `<button class="btn${range === r ? ' pri' : ''}" data-act="range" data-r="${r}">${r} days</button>`).join('')}</div></div>`;
  const kpis = `<div class="kpis">
  <div class="kpi"><div class="k">Visitors</div><div class="v">${kf(k.visitors.value)}</div>${ch(k.visitors.change)}</div>
  <div class="kpi"><div class="k">Pages viewed</div><div class="v">${kf(k.views.value)}</div>${ch(k.views.change)}</div>
  <div class="kpi"><div class="k">WhatsApp taps</div><div class="v">${kf(k.whatsapp.value)}</div>${ch(k.whatsapp.change)}</div>
  ${games ? '' : `<div class="kpi"><div class="k">Enquiries</div><div class="v">${kf(k.leads.value)}</div>${ch(k.leads.change)}</div>`}</div>`;
  if (!k.views.value && games) return head + kpis + `<div class="empty">No visitors in this period yet. Visits to the games and overlays site are counted from today; share <b>${esc(location.origin)}/hub/</b> in your TikTok bio and LIVE, and they show up here within seconds.</div>`;
  if (!k.views.value) return head + kpis + `<div class="empty">No visitors in this period yet. Share your website link on Facebook, TikTok and WhatsApp, and visits show up here within seconds.</div>`;
  const mx = Math.max(1, ...s.daily.map(d => d.visitors));
  const dname = d => new Date(d + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  const every = s.daily.length > 31 ? 14 : s.daily.length > 10 ? 7 : 1;
  const bars = (rows, total) => { const m = Math.max(1, ...rows.map(r => r.n)); return rows.map((r, i) => `<div class="bar"><span title="${esc(r.name)}">${esc(r.name)}</span><span class="tr"><span class="fl${i === 0 ? ' top' : ''}" style="display:block;width:${(r.n / m * 100).toFixed(1)}%"></span></span><span class="n">${r.n}${total ? ` <span class="note">${Math.round(r.n / total * 100)}%</span>` : ''}</span></div>`).join(''); };
  const vis = k.visitors.value;
  const clickName = { whatsapp: 'WhatsApp', email: 'Email', facebook: 'Facebook' };
  return head + kpis + `<div class="panel"><h3>Visitors per day</h3>
    <div class="days" role="img" aria-label="Visitors per day chart">${s.daily.map((d, i) => `<div class="dcol" title="${esc(dname(d.day))}: ${d.visitors} visitor${d.visitors === 1 ? '' : 's'}, ${d.views} page${d.views === 1 ? '' : 's'}"><span class="dbar" style="height:${(d.visitors / mx * 100).toFixed(1)}%"></span><span class="dl">${i % every === 0 ? esc(new Date(d.day + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' })) : ''}</span></div>`).join('')}</div></div>
  <div class="web2">
    <div class="panel"><h3>Where visitors come from</h3><div style="margin-top:10px">${bars(s.sources.map(x => ({ name: x.name, n: x.visitors })), vis)}</div>
      <p class="note" style="margin-top:10px">Tip: add <b>?utm_source=tiktok</b> to the link in your TikTok bio, so TikTok visits are always counted as TikTok.</p></div>
    <div class="panel"><h3>Most viewed pages</h3><div style="margin-top:10px">${bars(s.pages.map(x => ({ name: x.name, n: x.views })))}</div></div>
    <div class="panel"><h3>Phone or computer</h3><div style="margin-top:10px">${bars(s.devices.map(x => ({ name: x.name, n: x.visitors })), vis)}</div></div>
    <div class="panel"><h3>Taps on your contact links</h3><div style="margin-top:10px">${bars(s.clicks.map(x => ({ name: clickName[x.kind] || x.kind, n: x.count })))}</div>
      ${games ? '' : `<p class="note" style="margin-top:10px">${k.leads.value} enquir${k.leads.value === 1 ? 'y' : 'ies'} through the contact form. <a href="#leads" style="color:inherit">See your leads</a>.</p>`}</div>
  </div>
  ${s.lastVisit ? `<p class="note" style="margin-top:14px">Last visit ${esc(ago(s.lastVisit))}. Visits are counted without cookies and nothing personal is stored.</p>` : ''}`;
}

/* ---------- Approvals ---------- */
/** A saved post's video (TikTok) or photo, for previews. */
const mediaOf = p => p.platforms.includes('tt') && p.clip
  ? `<video class="pvid" src="${esc(p.clip.url)}#t=0.1"${p.image ? ` poster="${esc(p.image.url)}"` : ''} controls playsinline loop preload="metadata" aria-label="The post's video"></video>`
  : p.image ? `<img class="pimg" src="${esc(p.image.url)}" alt="The post's photo">` : '';
/* ---------- Leads: enquiries from the website ---------- */
const LEAD_ST = { new: 'New', contacted: 'Contacted', won: 'Won', lost: 'Lost' };
const leadTabs = () => { const t = ui.leadTab || 'enq'; return `<div class="seg" role="group" aria-label="Leads"><button class="btn${t === 'enq' ? ' on' : ''}" data-act="ltab" data-t="enq" aria-pressed="${t === 'enq'}">Enquiries</button><button class="btn${t === 'find' ? ' on' : ''}" data-act="ltab" data-t="find" aria-pressed="${t === 'find'}">Find clients</button><button class="btn${t === 'research' ? ' on' : ''}" data-act="ltab" data-t="research" aria-pressed="${t === 'research'}">Research</button></div>`; };
async function vLeads() {
  if (ui.leadTab === 'find') return vFind();
  if (ui.leadTab === 'research') return vResearch();
  const [ls, al] = await Promise.all([api('GET', '/api/leads'), api('GET', '/api/leads/alerts')]);
  leadCount = ls.filter(l => l.status === 'new').length;
  const wa = p => { const d = (p || '').replace(/[^0-9]/g, '').replace(/^0/, '27'); return d.length >= 9 ? 'https://wa.me/' + d : null; };
  return `<div class="head"><div><h1>${leadCount ? `${leadCount} new enquir${leadCount === 1 ? 'y' : 'ies'}` : 'Leads'}</h1><p class="sub">People who filled in the form on your website. Newest first.</p></div><div class="row">${leadTabs()}<a class="btn" href="/" target="_blank" rel="noopener">Open the website</a></div></div>
  <div class="alertbar ${al.on ? 'on' : ''}">${al.on
    ? `<span><b>Email alerts are on.</b> Each new enquiry is emailed to ${esc(al.to || 'you')}.</span><button class="btn sm" data-act="alerttest">Send a test email</button>`
    : `<span><b>Email alerts are off.</b> Add RESEND_API_KEY in Cloudflare to get an email for every new enquiry.</span>`}</div>
  ${ls.length ? `<div class="leads">${ls.map(l => `<article class="lead${l.status === 'new' ? ' new' : ''}">
    <div class="lh"><div><h3>${esc(l.name)}${l.business ? ` <span>· ${esc(l.business)}</span>` : ''}</h3><p class="note" style="margin:2px 0 0">${esc(ago(l.created_at))}${l.services ? ' · ' + esc(l.services) : ''}</p></div>
      <label class="sr" for="ls-${esc(l.id)}">Status</label><select id="ls-${esc(l.id)}" class="lst" data-id="${esc(l.id)}">${Object.entries(LEAD_ST).map(([k, v]) => `<option value="${k}"${l.status === k ? ' selected' : ''}>${v}</option>`).join('')}</select></div>
    ${l.message ? `<p class="lm">${esc(l.message)}</p>` : ''}
    <div class="row"><a class="btn sm pri" href="mailto:${esc(l.email)}?subject=${encodeURIComponent('Your enquiry')}">Email ${esc(l.email)}</a>${l.phone ? `<a class="btn sm" href="tel:${esc(l.phone)}">Call ${esc(l.phone)}</a>` : ''}${wa(l.phone) ? `<a class="btn sm" href="${esc(wa(l.phone))}" target="_blank" rel="noopener">WhatsApp</a>` : ''}<button class="btn sm" data-act="brief" data-lead="${esc(l.id)}">Research</button></div>
  </article>`).join('')}</div>` : '<div class="empty">No enquiries yet. When someone fills in the form on your website, it shows up here.</div>'}`;
}

/* ---------- Leads: Find clients (businesses found on OpenStreetMap, checked and written to; you press Send) ---------- */
const FST = { ready: 'Ready to send', new: 'Waiting for a check', checking: 'Being checked', sending: 'Sending', no_email: 'No email address', strong: 'Already doing well', skipped: 'Skipped', sent: 'Sent', replied: 'Replied', won: 'Won', not_interested: 'Not interested', optout: 'Asked not to be contacted' };
const FGROUP = { ready: ['ready', 'sending'], sent: ['sent', 'replied', 'won', 'not_interested', 'optout'], noemail: ['no_email'], other: ['new', 'checking', 'strong', 'skipped'] };
const scoreTone = n => n == null ? 'var(--mute)' : n >= 4 ? '#15803D' : n >= 3 ? '#B45309' : '#B91C1C';
const httpUrl = u => /^https?:\/\//i.test(u || '') ? u : '';
const waLink = p => { const d = (p || '').replace(/[^0-9]/g, '').replace(/^0/, '27'); return d.length >= 9 ? 'https://wa.me/' + d : null; };
async function vFind() {
  const d = await api('GET', '/api/prospects'), c = d.counts, n = k => c[k] || 0, waiting = n('new') + n('checking');
  const f = ui.ff || 'ready', town = store.get('ftown', 'Pretoria'), kind = store.get('fkind', 'all'), rad = store.get('frad', 6);
  const groupN = g => FGROUP[g].reduce((a, k) => a + n(k), 0);
  const list = d.prospects.filter(p => FGROUP[f].includes(p.status));
  const where = p => esc(p.kind) + ' · ' + esc(p.area && p.area !== p.town ? p.area + ', ' + p.town : p.town);
  const facts = p => [p.overall != null ? `<b style="color:${scoreTone(p.overall)}">${p.overall}/5</b> ${esc(p.verdict || '')}` : '',
    httpUrl(p.website) ? `<a href="${esc(p.website)}" target="_blank" rel="noopener">${esc(p.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '').slice(0, 40))}</a>` : 'No website',
    p.socials.length ? 'On ' + esc(p.socials.join(', ')) : '', p.email ? esc(p.email) : '', p.phone ? esc(p.phone) : ''].filter(Boolean).join(' · ');
  const research = p => `<button class="btn sm" data-act="brief" data-prospect="${esc(p.id)}">Research</button>`;
  const card = p => {
    const head = `<div class="lh"><div><h3>${esc(p.name)} <span>· ${where(p)}</span></h3><p class="note" style="margin:2px 0 0">${facts(p)}</p></div>${FGROUP.sent.includes(p.status)
      ? `<label class="sr" for="pst-${esc(p.id)}">Status</label><select id="pst-${esc(p.id)}" class="pst" data-id="${esc(p.id)}">${FGROUP.sent.map(k => `<option value="${k}"${p.status === k ? ' selected' : ''}>${FST[k]}</option>`).join('')}</select>`
      : `<span class="note" style="margin:0">${FST[p.status] || esc(p.status)}</span>`}</div>`;
    if (p.status === 'ready' || p.status === 'sending') return `<article class="lead new">${head}
      ${p.error ? `<div class="warn" style="margin-top:10px">${esc(p.error)}</div>` : ''}
      <label class="note" for="ps-${esc(p.id)}" style="display:block;margin-top:12px">Subject</label><input type="text" id="ps-${esc(p.id)}" class="pedit" data-id="${esc(p.id)}" data-f="subject" value="${esc(p.subject)}" style="width:100%">
      <label class="note" for="pb-${esc(p.id)}" style="display:block;margin-top:10px">Email to ${esc(p.email)}</label><textarea id="pb-${esc(p.id)}" class="pedit" data-id="${esc(p.id)}" data-f="body" rows="15">${esc(p.body)}</textarea>
      <div class="row" style="margin-top:10px"><button class="btn sm pri" data-act="psend" data-id="${esc(p.id)}"${d.sender === 'gmail' ? '' : ' disabled'}>Send to ${esc(p.email)}</button><button class="btn sm" data-act="pset" data-id="${esc(p.id)}" data-s="skipped">Skip</button>${research(p)}</div></article>`;
    if (FGROUP.sent.includes(p.status)) return `<article class="lead">${head}<p class="note">Sent ${esc(ago(p.sentAt))}: <b>${esc(p.subject)}</b></p><details><summary class="note" style="cursor:pointer">Show the email</summary><p class="lm">${esc(p.body)}</p></details><div class="row" style="margin-top:10px">${research(p)}</div></article>`;
    const wa = waLink(p.phone);
    return `<article class="lead">${head}${p.error ? `<p class="note">${esc(p.error)}</p>` : ''}<div class="row" style="margin-top:10px">${p.phone ? `<a class="btn sm" href="tel:${esc(p.phone.replace(/[^+0-9]/g, ''))}">Call ${esc(p.phone)}</a>` : ''}${wa ? `<a class="btn sm" href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp</a>` : ''}${httpUrl(p.website) ? `<a class="btn sm" href="${esc(p.website)}" target="_blank" rel="noopener">Open website</a>` : ''}${['strong', 'skipped', 'no_email'].includes(p.status) ? `<button class="btn sm" data-act="pset" data-id="${esc(p.id)}" data-s="new">Check again</button>` : ''}${p.status === 'skipped' && p.body && p.email ? `<button class="btn sm" data-act="pset" data-id="${esc(p.id)}" data-s="ready">Back to ready</button>` : ''}${p.status === 'no_email' ? `<button class="btn sm" data-act="pset" data-id="${esc(p.id)}" data-s="skipped">Skip</button>` : ''}${research(p)}</div></article>`;
  };
  return `<div class="head"><div><h1>${n('ready') ? `${n('ready')} email${n('ready') === 1 ? '' : 's'} ready to send` : 'Find clients'}</h1><p class="sub">Local businesses in South Africa, found on OpenStreetMap. Each one's website gets the free page check and an email is written from it. Nothing is sent until you press Send.</p></div><div class="row">${leadTabs()}</div></div>
  <form id="findf" class="alertbar" style="justify-content:flex-start"><label class="sr" for="fkind">Kind of business</label><select id="fkind">${d.kinds.map(k => `<option value="${esc(k.id)}"${k.id === kind ? ' selected' : ''}>${esc(k.label[0].toUpperCase() + k.label.slice(1))}</option>`).join('')}</select>
    <span>near</span><label class="sr" for="ftown">Town</label><select id="ftown">${d.towns.map(t => `<option${t === town ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>
    <span>within</span><label class="sr" for="frad">Distance</label><select id="frad">${[3, 6, 10, 15].map(r => `<option value="${r}"${r === rad ? ' selected' : ''}>${r} km</option>`).join('')}</select>
    <button class="btn sm pri" type="submit">Find businesses</button></form>
  <div class="alertbar ${d.sender === 'gmail' ? 'on' : ''}">${d.sender === 'gmail'
    ? `<span><b>Sending from your Gmail.</b> ${d.sentToday} of ${d.cap} sent today. One email per business, never a follow-up, and never to anyone who said no.</span>`
    : `<span><b>Sending isn't set up yet.</b> Add GMAIL_SCRIPT_URL and GMAIL_SCRIPT_KEY in Cloudflare (Settings, Variables and Secrets) to send from your Gmail. You can find businesses and read the emails already.</span>`}</div>
  ${waiting ? `<p class="note" style="margin:0 0 14px">Checking websites: ${waiting} left, about ${Math.max(2, Math.ceil(waiting / 3) * 2)} minutes. They're checked in the background, so you can close this page. <button class="link" data-act="pcheck">Check 2 now</button></p>` : ''}
  <div class="seg" role="group" aria-label="Show" style="margin-bottom:14px">${[['ready', 'Ready'], ['sent', 'Sent'], ['noemail', 'No email'], ['other', 'Other']].map(([k, l]) => `<button class="btn sm${f === k ? ' on' : ''}" data-act="pfilter" data-f="${k}" aria-pressed="${f === k}">${l} (${groupN(k)})</button>`).join('')}</div>
  ${list.length ? `<div class="leads">${list.map(card).join('')}</div>` : `<div class="empty">${f === 'ready' ? (waiting ? 'Emails appear here as the websites are checked.' : 'Nothing ready yet. Pick a kind of business and a town above, then press Find businesses.') : f === 'sent' ? 'Nothing sent yet.' : f === 'noemail' ? 'Every business checked so far has an email address.' : 'Nothing here.'}</div>`}`;
}

/* ---------- Leads: Research (a one-page brief about a business, before you call it) ---------- */
async function vResearch() {
  if (ui.brief) return briefPage(await api('GET', '/api/briefs/' + encodeURIComponent(ui.brief)));
  const d = await api('GET', '/api/briefs'), selling = store.get('selling', d.selling);
  return `<div class="head"><div><h1>Research</h1><p class="sub">A one-page brief before you pick up the phone: who they are, what they do and what they probably need. It reads the company's own website.</p></div><div class="row">${leadTabs()}</div></div>
  <form id="brieff" class="panel" style="max-width:720px;margin-bottom:16px"><div class="g2"><div><label class="f" for="bfn" style="margin-top:0">Company</label><input type="text" id="bfn" maxlength="120" required style="width:100%" placeholder="e.g. Glow Hair Studio"></div>
    <div><label class="f" for="bfw" style="margin-top:0">Website</label><input type="text" id="bfw" maxlength="300" inputmode="url" style="width:100%" placeholder="glowhair.co.za"></div></div>
    <label class="f" for="bfs">What the seller offers</label><input type="text" id="bfs" maxlength="400" style="width:100%" value="${esc(selling)}">
    <p class="note">Making this for a client? Put what <b>they</b> sell here, and the brief says how it fits each lead.</p>
    <button class="btn pri" type="submit" style="margin-top:6px">Write the brief</button>${d.ai ? '' : '<p class="note">The AI isn\'t connected, so briefs only have the facts from the checks.</p>'}</form>
  ${d.briefs.length ? `<div class="leads">${d.briefs.map(b => `<article class="lead"><div class="lh"><div><h3>${esc(b.name)}</h3><p class="note" style="margin:2px 0 0">${b.score != null ? `<b style="color:${scoreTone(b.score)}">${b.score}/5 online</b> · ` : ''}${esc(ago(b.createdAt))}</p></div><div class="row"><button class="btn sm pri" data-act="briefopen" data-id="${esc(b.id)}">Open</button><button class="btn sm" data-act="briefdel" data-id="${esc(b.id)}">Delete</button></div></div><p class="lm">${esc(b.summary)}</p></article>`).join('')}</div>` : '<div class="empty">No briefs yet. Write one above, or press Research on a business under Find clients.</div>'}`;
}
const briefText = b => [`${b.name}: call brief`, '', b.summary, b.customers, ...(b.opener ? ['', 'Start with: ' + b.opener] : []),
  ...(b.needs.length ? ['', 'What they probably need'] : []), ...b.needs.map((n, i) => `${i + 1}. ${n.need}${n.why ? ` (${n.why})` : ''}`),
  ...(b.questions.length ? ['', 'Ask them'] : []), ...b.questions.map(q => '- ' + q), ...(b.offers.length ? ['', 'What they sell: ' + b.offers.join(', ')] : []),
  ...(b.people.length ? ['People: ' + b.people.join('; ')] : []), '', ...b.facts.map(f => `${f.label}: ${f.value}`),
  ...(b.gaps.length ? ['', 'Seen in the online check'] : []), ...b.gaps.map(g => '- ' + g)].filter((x, i, a) => x || a[i - 1]).join('\n');
function briefPage(b) {
  ui.briefData = b;
  const box = (t, inner) => inner ? `<section class="panel"><h3>${t}</h3>${inner}</section>` : '', ul = xs => xs.length ? `<ul class="bl">${xs.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
  return `<div class="head noprint"><div><button class="link" data-act="briefback">‹ All briefs</button></div><div class="row"><button class="btn" data-act="briefcopy">Copy as text</button><button class="btn pri" data-act="briefprint">Print or save as PDF</button></div></div>
  <div class="brief"><h1>${esc(b.name)}</h1><p class="sub">${esc(b.summary)}${b.customers ? ' ' + esc(b.customers) : ''}</p>
  ${b.note ? `<div class="warn" style="margin:12px 0">${esc(b.note)}</div>` : ''}
  ${b.opener ? `<div class="panel tint" style="margin:14px 0"><h3>Start the call with</h3><p style="margin:6px 0 0;font-size:17px">“${esc(b.opener)}”</p></div>` : ''}
  <div class="briefg">${box('What they probably need', b.needs.length ? `<ol class="bl">${b.needs.map(n => `<li><b>${esc(n.need)}</b>${n.why ? `<span class="note" style="display:block;margin:2px 0 0">${esc(n.why)}</span>` : ''}</li>`).join('')}</ol>` : '')}
  ${box('Ask them', ul(b.questions))}${box('What they sell', ul(b.offers))}${box('People', ul(b.people))}
  ${box('Contact', b.facts.length ? `<dl class="bf">${b.facts.map(f => `<dt>${esc(f.label)}</dt><dd>${httpUrl(f.value) ? `<a href="${esc(f.value)}" target="_blank" rel="noopener">${esc(f.value)}</a>` : esc(f.value)}</dd>`).join('')}</dl>` : '')}
  ${box(`Online check${b.score != null ? `: ${b.score}/5` : ''}`, ul(b.gaps))}</div>
  <p class="note">${b.written === 'ai' ? 'Written by AI from ' + (b.pages.length ? `their website (${b.pages.length} page${b.pages.length === 1 ? '' : 's'})` : 'their message') + '. Check anything important before you say it.' : 'From the automatic checks.'} ${esc(fmtWhen(b.createdAt))}</p></div>`;
}
async function makeBrief(body) {
  toast('Reading their website… about 20 seconds'); const b = await api('POST', '/api/briefs', { selling: store.get('selling', ''), ...body });
  ui.brief = b.id; ui.leadTab = 'research'; store.set('leadTab', 'research'); await render(); window.scrollTo(0, 0); toast('Brief ready');
}

async function vAppr() {
  const [ps, act] = await Promise.all([api('GET', '/api/posts?from=' + encodeURIComponent(add(new Date(), -60).toISOString())), api('GET', '/api/activity')]);
  const q = visible(ps).filter(p => p.status === 'approval' || p.status === 'changes');
  approvalCount = q.filter(p => p.status === 'approval').length;
  if (!q.find(p => p.id === ui.ap)) ui.ap = q[0] ? q[0].id : null;
  const s = q.find(p => p.id === ui.ap), br = s ? B(s.brandId) : null, link = s && ui.links[s.id];
  return `<div class="head"><div><h1>${q.length ? q.length + ' post' + (q.length === 1 ? '' : 's') + ' waiting on clients' : 'Nothing waiting on clients'}</h1><p class="sub">Clients review from a private link. No account and no login needed.</p></div></div>
  ${q.length ? `<div class="apg"><div>${q.map(p => `<button class="qi${p.id === ui.ap ? ' on' : ''}" data-act="apsel" data-id="${esc(p.id)}"><span class="pt"><span class="t">${esc(fmtWhen(p.scheduledAt))}</span>${pill(p.status)}</span><span class="tx">${p.image ? `<img class="qth" src="${esc(p.image.url)}" alt="" loading="lazy">` : ''}${esc(p.text)}</span><span class="pf"><span class="bn">${sw(B(p.brandId).color)}${esc(B(p.brandId).name)}</span><span class="bs">${p.platforms.map(badge).join('')}</span></span></button>`).join('')}</div>
  <div><div class="cv"><div class="cvbar"><b>Client review link</b>${link ? `<span class="url">${esc(link)}</span><button class="btn sm" data-act="copy" data-url="${esc(link)}">Copy link</button>` : `<span style="flex:1;color:var(--mute)">For security, links are shown once.</span><button class="btn sm" data-act="newlink" data-id="${esc(s.id)}">Create a new link</button>`}</div>
  <div class="cvin">${s.status === 'changes' ? `<div class="warn"><b>Client asked for changes:</b> ${esc(s.note)}</div>` : ''}
  <div class="row"><span class="av" style="background:${esc(br.color)}"></span><div><b>${esc(br.name)}</b><div style="font-size:13px;color:var(--mute)">Planned for ${esc(fmtWhen(s.scheduledAt))}</div></div></div>
  <div class="prev"><div class="ph">${s.platforms.map(badge).join('')}<span style="font-size:13px;color:var(--mute)">${s.platforms.map(k => esc(PL[k]?.name || k)).join(', ')}</span></div>${mediaOf(s)}<div class="pbody">${esc(s.text)}</div></div>
  <div class="row" style="margin-top:12px"><button class="btn pri" data-act="approve" data-id="${esc(s.id)}">Approve on client's behalf</button><button class="btn" data-act="open" data-id="${esc(s.id)}">Edit post</button></div></div></div></div></div>`
    : '<div class="empty">Everything is approved. Use Send for approval on any post to get a client link.</div>'}
  <h2 style="margin-top:28px">Activity</h2><ul class="log">${act.map(l => `<li><time>${esc(fmtWhen(l.at))}</time><span>${esc(l.message)}</span></li>`).join('') || '<li>No activity yet.</li>'}</ul>`;
}

/* ---------- Comments panel ---------- */
const ago = iso => { const m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
function openPanel(html) { ui.d = null; ui.panel = true; $('#drawer').innerHTML = html; $('#drawer').classList.add('on'); $('#scrim').classList.add('on'); }
function commentsHtml(r) {
  const list = r.comments;
  return `<div class="dtop"><h2>Comments</h2><button class="x" data-act="close" aria-label="Close">×</button></div>
  <p class="note" style="margin-top:4px">${badge('yt')} ${esc(r.channel)} · newest first · updates every 5 minutes</p>
  ${r.inbox ? `<div class="row" style="margin-top:10px"><a class="btn sm" href="${esc(r.inbox)}" target="_blank" rel="noopener">Reply in YouTube Studio</a></div>` : ''}
  <div class="cl">${!r.loaded ? '<div class="empty">Loading comments from YouTube. Check back in a minute.</div>' : list.length ? list.map(c => `<div class="cm${c.isNew ? ' new' : ''}">
    ${c.authorAvatar ? `<img src="${esc(c.authorAvatar)}" alt="" width="34" height="34" referrerpolicy="no-referrer">` : '<span class="av0"></span>'}
    <div><div class="ch"><b>${esc(c.author)}</b><span>${esc(ago(c.at))}</span>${c.isNew ? '<span class="tag nw">New</span>' : ''}</div>
    <p>${esc(c.text)}</p>
    <div class="cf">${c.postTitle ? `On “${esc(short(c.postTitle, 60))}” · ` : ''}${c.likes} like${c.likes === 1 ? '' : 's'}${c.replies ? ` · ${c.replies} repl${c.replies === 1 ? 'y' : 'ies'}` : ''} · <a href="${esc(c.url)}" target="_blank" rel="noopener">Open</a></div></div></div>`).join('') : '<div class="empty">No comments yet.</div>'}</div>`;
}

/* ---------- Comments page: every channel's comments that still need a reply ---------- */
async function vComments() {
  const chans = await api('GET', '/api/comments' + (ui.brand === 'all' ? '' : '?brand=' + encodeURIComponent(ui.brand)));
  const total = chans.reduce((n, c) => n + c.comments.length, 0);
  const head = `<div class="head"><div><h1>${total ? `${total} comment${total === 1 ? '' : 's'} waiting for a reply` : 'All caught up'}</h1><p class="sub">${ui.brand === 'all' ? 'All clients' : esc(B(ui.brand).name)} · comments your channels haven't replied to yet · updates every 5 minutes</p></div>
  <div class="row">${aiOn() && chans.some(ch => ch.canReply && ch.comments.some(c => c.suggestion == null)) ? '<button class="btn pri" data-act="replies">Draft replies</button>' : ''}${hasChannels() ? '<button class="btn" data-act="syncall">Check for new comments</button>' : ''}</div></div>`;
  if (!chans.length) return head + `<div class="empty">No channels with comments yet. Connect a YouTube channel under <a href="#connections" style="color:inherit">Connections</a>.</div>`;
  return head + chans.map(ch => `<section class="cpg" style="--cc:${esc(B(ch.brandId).color)}">
    <div class="cph">${ch.avatar ? `<img src="${esc(ch.avatar)}" alt="" width="36" height="36" referrerpolicy="no-referrer">` : badge(ch.platform)}
      <div><h2>${esc(ch.channel)}</h2><span>${badge(ch.platform)} ${esc(B(ch.brandId).name)} · ${ch.comments.length ? `${ch.comments.length} waiting` : 'all replied'}</span></div>
      ${ch.inbox ? `<a class="btn sm" href="${esc(ch.inbox)}" target="_blank" rel="noopener">Open in YouTube Studio</a>` : ''}</div>
    ${ch.comments.length ? ch.comments.map(c => `<div class="cm" data-cid="${esc(c.id)}">
      ${c.authorAvatar ? `<img src="${esc(c.authorAvatar)}" alt="" width="34" height="34" referrerpolicy="no-referrer">` : '<span class="av0"></span>'}
      <div style="flex:1;min-width:0"><div class="ch"><b>${esc(c.author)}</b><span>${esc(ago(c.at))}</span></div>
      <p>${esc(c.text)}</p>
      <div class="cf">${c.postTitle ? `On “${esc(short(c.postTitle, 70))}” · ` : ''}${c.likes} like${c.likes === 1 ? '' : 's'} · <a href="${esc(c.url)}" target="_blank" rel="noopener">Open on ${esc(PL[ch.platform]?.name || 'the network')}</a></div>
      ${ch.canReply && c.suggestion ? '<p class="note" style="margin:8px 0 0">Suggested by the Comment helper. Check it, change what you like, then press Reply.</p>' : ch.canReply && c.suggestion === '' ? '<p class="note" style="margin:8px 0 0">The Comment helper left this one for you.</p>' : ''}
      <form class="rep" data-acct="${esc(ch.accountId)}" data-cid="${esc(c.id)}">${ch.canReply ? `<textarea name="text" rows="${c.suggestion ? 2 : 1}" maxlength="10000" placeholder="Reply as ${esc(ch.channel)}" aria-label="Reply to ${esc(c.author)}">${esc(c.suggestion || '')}</textarea><button class="btn sm pri" type="submit">Reply</button>${aiOn() ? `<button class="btn sm" type="button" data-act="replies" data-acct="${esc(ch.accountId)}" data-cid="${esc(c.id)}">${c.suggestion ? 'Try another' : 'Draft a reply'}</button>` : ''}` : ''}<button class="btn sm" type="button" data-act="cdone" data-acct="${esc(ch.accountId)}" data-cid="${esc(c.id)}" title="Hide it here without replying">Mark done</button></form></div></div>`).join('')
      : '<div class="empty" style="padding:18px">Nothing waiting. Nice work.</div>'}</section>`).join('');
}

/* ---------- Team: the AI employees ---------- */
const TEAM = [
  { id: 'receptionist', icon: '☎️', name: 'Receptionist', job: 'Texts people back when a business misses their call, answers questions and books them in. Works in Ringza.', never: ['Make up a price, time or answer', 'Take payment or card details'], waits: 'It passes on anything it doesn\'t know to the business owner.' },
  { id: 'researcher', icon: '🔎', name: 'Researcher', job: 'Reads a company\'s website and writes a one-page brief before you call them.', never: ['Suggest something without showing where it saw it', 'Contact anyone'], waits: 'You decide who to call.' },
  { id: 'sales', icon: '✉️', name: 'Sales writer', job: 'Finds local businesses, checks their websites and writes each one a first email.', never: ['Send an email by itself', 'Write twice to the same business, or to anyone who said no'], waits: 'You read every email and press Send.' },
  { id: 'content', icon: '📝', name: 'Content writer', job: 'Writes draft posts for your brands for Facebook, Instagram, Threads, LinkedIn and X.', never: ['Post or schedule anything', 'Make up prices, offers or results'], waits: 'Its posts stay drafts until you schedule them.' },
  { id: 'comments', icon: '💬', name: 'Comment helper', job: 'Suggests a reply to each comment that\'s waiting on your channels.', never: ['Post a reply by itself', 'Answer complaints, rude comments or serious questions'], waits: 'You press Reply.' },
];
/** Saves what a brand is about, under the brand the text was shown for (not the one just picked). */
function saveAbout(t) {
  if (t.value === t.dataset.saved) return ui.tsave;
  t.dataset.saved = t.value; return ui.tsave = api('PUT', '/api/team/notes', { role: 'brand', key: t.dataset.key, notes: t.value }).catch(fail);
}
async function vTeam() {
  const d = await api('GET', '/api/team'), n = d.n, s = (k, one, many) => `${k} ${k === 1 ? one : many}`, off = !aiOn();
  const st = {
    receptionist: [d.twilio && n.phones ? 'ok' : 'setup', d.twilio ? (n.phones ? `Answering for ${s(n.phones, 'business', 'businesses')} · ${s(n.calls, 'missed call', 'missed calls')} this week` : 'Give a business a number to start') : 'Needs a Twilio account', `<a class="btn sm" href="/apps/ringza/admin.html" target="_blank" rel="noopener">${d.twilio && n.phones ? 'Open' : 'Finish setup'}</a>`],
    researcher: [d.ai ? 'ok' : 'setup', `${s(n.briefs, 'brief', 'briefs')} this week`, '<button class="btn sm" data-act="teamleads" data-t="research">Write a brief</button>'],
    sales: [d.gmail ? 'ok' : 'setup', `<b>${s(n.emails, 'email', 'emails')} waiting for you</b>${d.gmail ? ` · ${n.emailed} sent this week` : ' · connect Gmail to send them'}`, '<button class="btn sm" data-act="teamleads" data-t="find">Read them</button>'],
    content: [off || !d.ai ? 'setup' : 'ok', n.drafts ? `<b>${s(n.drafts, 'draft', 'drafts')} waiting for you</b>` : 'Nothing waiting', ''],
    comments: [off || !d.ai ? 'setup' : 'ok', n.comments ? `<b>${n.replies ? `${s(n.replies, 'reply', 'replies')} ready to check` : `${s(n.comments, 'comment', 'comments')} waiting`}</b>${n.left ? ` · ${n.left} left for you` : ''}` : 'No comments waiting', `${n.comments > n.replies + n.left && !off ? '<button class="btn sm pri" data-act="replies">Draft replies</button>' : ''}${n.comments ? '<a class="btn sm" href="#comments">Open comments</a>' : ''}`],
  };
  const rules = id => `<label class="f" for="tr-${id}">Your own rules for this one</label><textarea id="tr-${id}" class="tnote" data-role="${id}" rows="2" maxlength="1500" placeholder="${{ researcher: 'e.g. We don\'t work with restaurants', content: 'e.g. No emojis. Always friendly. Never mention other brands.', comments: 'e.g. Keep it short and funny. Say thanks in Afrikaans to Afrikaans comments.' }[id]}">${esc(d.notes[id] || '')}</textarea>`;
  const bid = BRANDS.some(b => b.id === ui.tb) ? ui.tb : ui.brand !== 'all' ? ui.brand : (BRANDS[0] || {}).id;
  const writer = BRANDS.length ? `<form id="writerf"><div class="g2"><div><label class="f" for="wb">Brand</label><select id="wb" style="width:100%">${BRANDS.map(b => `<option value="${esc(b.id)}"${b.id === bid ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}</select></div>
      <div><label class="f" for="wp">For</label><select id="wp" style="width:100%">${d.platforms.map(p => `<option value="${esc(p)}"${p === store.get('wp', 'fb') ? ' selected' : ''}>${esc(PL[p]?.name || p)}</option>`).join('')}</select></div></div>
      <label class="f" for="wa">What this brand is about</label><textarea id="wa" data-key="${esc(bid)}" data-saved="${esc(d.notes['brand:' + bid] || '')}" rows="3" maxlength="1500" placeholder="What it does, who it's for, and how it sounds. Only facts from here are used.">${esc(d.notes['brand:' + bid] || '')}</textarea>
      <div class="g2"><div><label class="f" for="wt">Topic (optional)</label><input type="text" id="wt" maxlength="500" style="width:100%" placeholder="e.g. Back to school"></div><div><label class="f" for="wn">How many</label><select id="wn" style="width:100%">${[1, 2, 3, 4, 5].map(k => `<option${k === 3 ? ' selected' : ''}>${k}</option>`).join('')}</select></div></div>
      <button class="btn pri" type="submit" style="margin-top:12px"${off ? ' disabled' : ''}>Write drafts</button></form>
      ${d.drafts.length ? `<div class="tdr">${d.drafts.map(p => `<button type="button" data-act="open" data-id="${esc(p.id)}">${badge(p.platform)}<span><b>${esc(B(p.brandId).name)}</b> ${esc(short(p.text, 110))}</span></button>`).join('')}</div>` : ''}` : '<p class="note">Add a brand first.</p>';
  return `<div class="head"><div><h1>Your AI team</h1><p class="sub">Each one has a job, things it may never do, and a point where it waits for you.</p></div></div>
  ${off ? '<div class="warn" style="margin-bottom:14px">AI is turned off in Settings, so the Content writer and Comment helper are resting.</div>' : ''}
  <div class="team">${TEAM.map(e => `<article class="panel tm" id="tm-${e.id}"><div class="tmh"><span class="tmi" aria-hidden="true">${e.icon}</span><div><h2>${e.name}</h2><span class="tms ${st[e.id][0]}">${st[e.id][0] === 'ok' ? 'Working' : 'Needs setup'}</span></div></div>
    <p>${e.job}</p><p class="tmw">${st[e.id][1]}</p>${st[e.id][2] ? `<div class="row">${st[e.id][2]}</div>` : ''}
    ${e.id === 'content' ? writer : ''}${e.id === 'comments' ? `<label class="f" style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" id="cauto"${d.notes.comments_auto === '1' ? ' checked' : ''}${off ? ' disabled' : ''}> <span>Work by itself: draft replies to new comments every 15 minutes. You still press Reply.</span></label>` : ''}
    <details><summary>Its rules</summary><p class="note"><b>Never allowed to:</b></p><ul class="bl">${e.never.map(x => `<li>${x}</li>`).join('')}</ul><p class="note"><b>Waits for you:</b> ${e.waits}</p>${['researcher', 'content', 'comments'].includes(e.id) ? rules(e.id) : ''}</details></article>`).join('')}</div>`;
}

/* ---------- Connections ---------- */
function ytCard(a) {
  const p = a.profile, n = v => v == null ? 'Hidden' : kf(v);
  const ago = p.updatedAt ? Math.max(0, Math.round((Date.now() - new Date(p.updatedAt)) / 60000)) : null;
  return `<div class="cc ytc"><div class="yh">${p.avatar ? `<img class="yav" src="${esc(p.avatar)}" alt="" referrerpolicy="no-referrer" width="48" height="48">` : badge('yt')}
    <div class="yn"><b>${esc(p.title || a.handle)}</b><span>${badge('yt')}${esc(p.handle || 'YouTube channel')}</span></div></div>
    <div class="yst"><div><b>${n(p.subscribers)}</b><span>Subscribers</span></div><div><b>${kf(p.views || 0)}</b><span>Views</span></div><div><b>${kf(p.videos || 0)}</b><span>Videos</span></div></div>
    ${a.last_error ? `<div class="warn" style="margin-top:10px">${esc(a.last_error)}</div>` : ''}
    <p>Connected ${esc(fmtD(new Date(a.created_at)))}${ago != null ? ` · updated ${ago < 2 ? 'just now' : ago < 60 ? ago + ' min ago' : Math.round(ago / 60) + ' h ago'}` : ''}</p>
    <div class="row"><button class="btn sm${a.new_comments ? ' pri' : ''}" data-act="comments" data-id="${esc(a.id)}">💬 Comments${a.new_comments ? ` <span class="nc">${a.new_comments} new</span>` : ''}</button><button class="btn sm" data-act="sync" data-id="${esc(a.id)}">Sync videos</button><a class="btn sm" href="${esc(p.url)}" target="_blank" rel="noopener">Open channel</a><a class="btn sm${a.last_error ? ' pri' : ''}" href="/api/oauth/youtube/start?brand=${encodeURIComponent(a.brand_id)}" title="Sign in with Google again, e.g. to grant new permissions">Reconnect</a><button class="btn sm" data-act="disconnect" data-id="${esc(a.id)}">Disconnect</button></div></div>`;
}
/** Card for a connected Facebook Page, Instagram, Threads, TikTok or LinkedIn account. */
function profCard(a) {
  const p = a.profile, name = PL[a.platform]?.name || a.platform, st = p.stats || [];
  const ago = p.updatedAt ? Math.max(0, Math.round((Date.now() - new Date(p.updatedAt)) / 60000)) : null;
  return `<div class="cc ytc"><div class="yh">${p.avatar ? `<img class="yav" src="${esc(p.avatar)}" alt="" referrerpolicy="no-referrer" width="48" height="48">` : badge(a.platform)}
    <div class="yn"><b>${esc(p.title || a.handle)}</b><span>${badge(a.platform)}${esc(p.handle || name)}</span></div></div>
    ${st.length ? `<div class="yst">${st.map(x => `<div><b>${kf(x.value)}</b><span>${esc(x.label)}</span></div>`).join('')}</div>` : ''}
    ${a.last_error ? `<div class="warn" style="margin-top:10px">${esc(a.last_error)}</div>` : ''}
    <p>${esc(name)} · connected ${esc(fmtD(new Date(a.created_at)))}${ago != null ? ` · updated ${ago < 2 ? 'just now' : ago < 60 ? ago + ' min ago' : Math.round(ago / 60) + ' h ago'}` : ''}</p>
    <div class="row">${a.has_comments ? `<a class="btn sm" href="#comments">💬 Comments${a.unreplied ? ` <span class="nc">${a.unreplied}</span>` : ''}</a>` : ''}<button class="btn sm" data-act="sync" data-id="${esc(a.id)}">Sync</button>${p.url ? `<a class="btn sm" href="${esc(p.url)}" target="_blank" rel="noopener">Open ${esc(name)}</a>` : ''}<a class="btn sm${a.last_error ? ' pri' : ''}" href="${esc(signInUrl(a.platform, a.brand_id))}">Reconnect</a><button class="btn sm" data-act="disconnect" data-id="${esc(a.id)}">Disconnect</button></div></div>`;
}
async function vConn() {
  ACCOUNTS = await api('GET', '/api/accounts');
  const live = ME.platforms.filter(p => p.availability === 'live'), wait = ME.platforms.filter(p => p.availability !== 'live');
  const one = ui.brand !== 'all' && BRANDS.some(b => b.id === ui.brand) ? B(ui.brand) : null, ytLive = live.some(p => p.id === 'yt');
  const sync = hasChannels() ? '<button class="btn" data-act="syncall">Sync all channels</button>' : '';
  if (one) return `<div class="head"><div><h1>${esc(one.name)}'s connections</h1><p class="sub">Everything connected for ${esc(one.name)}. Add more of their accounts below.</p></div><div class="row"><button class="btn pri" data-act="addnet" data-id="${esc(one.id)}">+ Add another channel to ${esc(one.name)}</button>${sync}</div></div>
  ${brandConn(one, live, wait)}`;
  return `<div class="head"><div><h1>All clients' connections</h1><p class="sub">${BRANDS.length} client${BRANDS.length === 1 ? '' : 's'} · each client's accounts, and what you can add for them</p></div>
  <div class="row">${ytLive ? '<a class="btn pri" href="/api/oauth/youtube/start?brand=new">+ Add a new client from YouTube</a>' : ''}${sync}</div></div>
  ${BRANDS.length ? BRANDS.map(b => brandConn(b, live, wait)).join('') : welcome()}`;
}
/** The "add a channel" picker: every network. Ready ones sign in; the others open their setup guide. */
const signInUrl = (pid, brandId) => `/api/oauth/start/${encodeURIComponent(pid)}?brand=${encodeURIComponent(brandId)}`;
function netAction(p, b, cls) {
  return p.availability === 'live'
    ? `<a class="${cls}" href="${esc(signInUrl(p.id, b.id))}">`
    : `<button type="button" class="${cls}" data-act="setup" data-p="${esc(p.id)}" data-b="${esc(b.id)}">`;
}
function addNetHtml(b) {
  const ps = [...ME.platforms].sort((x, y) => (x.availability === 'live' ? 0 : 1) - (y.availability === 'live' ? 0 : 1));
  return `<div class="dtop"><h2>Add a channel to ${esc(b.name)}</h2><button class="x" data-act="close" aria-label="Close">×</button></div>
  <p class="note" style="margin-top:4px">Pick the network. You sign in on that network's own page and choose ${esc(b.name)}'s account.</p>
  <div class="nets">${ps.map(p => `${netAction(p, b, 'net' + (p.availability === 'live' ? '' : ' setup'))}${badge(p.id)}<span class="nt"><b>${esc(p.name)}</b><small>${p.availability === 'live' ? `Sign in with ${p.id === 'yt' ? 'Google' : esc(p.name)}` : p.setup === 'x' || p.setup === 'pinterest' ? esc(p.note) : 'Set up once (about 15 minutes), then sign in'}</small></span><i>›</i>${p.availability === 'live' ? '</a>' : '</button>'}`).join('')}</div>`;
}
async function openSetup(pid, brandId) {
  const g = await api('GET', '/api/setup/' + encodeURIComponent(pid)), b = B(brandId);
  openPanel(`<div class="dtop"><h2>${esc(g.title)}</h2><button class="x" data-act="close" aria-label="Close">×</button></div>
  ${g.ready ? `<p class="note" style="margin-top:4px">${esc(g.name)} is switched on.</p><a class="btn pri" href="${esc(signInUrl(pid, brandId))}">Sign in with ${esc(g.name)}</a>`
    : g.noSignIn ? '' : `<p class="note" style="margin-top:4px">${esc(g.name)} needs a free developer app, made once for all your clients. It takes about ${g.minutes} minutes. Then ${esc(g.name)} turns into a Sign in button for every client.</p>`}
  ${g.redirect && !g.ready ? `<div class="copy"><label class="f">The address to paste when the steps ask for it</label><div class="row"><code id="redir">${esc(g.redirect)}</code><button class="btn sm" data-act="copy" data-t="${esc(g.redirect)}">Copy</button></div></div>` : ''}
  ${g.ready ? '' : `<ol class="steps">${g.steps.map(t => `<li>${esc(t)}</li>`).join('')}</ol>
  ${g.after ? `<p class="note">${esc(g.after)}</p>` : ''}
  <div class="row" style="margin-top:12px"><a class="btn${g.noSignIn ? '' : ' pri'}" href="${esc(g.console)}" target="_blank" rel="noopener">Open ${esc(g.name)}'s developer site</a>${g.noSignIn ? '' : `<button class="btn" data-act="addnet" data-id="${esc(b.id)}">Back</button>`}</div>`}`);
}
async function openPick(token) {
  const r = await api('GET', '/api/oauth/pending/' + encodeURIComponent(token)), name = PL[r.platform]?.name || 'account';
  openPanel(`<div class="dtop"><h2>Which ${esc(name)} ${r.platform === 'fb' ? 'Page' : 'account'} is ${esc(r.brand)}'s?</h2><button class="x" data-act="close" aria-label="Close">×</button></div>
  <p class="note" style="margin-top:4px">You manage several. Tick the ones that belong to ${esc(r.brand)}.</p>
  <form id="pickf" data-token="${esc(token)}"><div class="nets">${r.options.map(o => `<label class="net"><input type="checkbox" name="id" value="${esc(o.id)}"${r.options.length === 1 ? ' checked' : ''}>${o.avatar ? `<img src="${esc(o.avatar)}" alt="" width="32" height="32" referrerpolicy="no-referrer" class="pav">` : badge(r.platform)}<span class="nt"><b>${esc(o.title)}</b><small>${o.connectedTo ? `Connected to ${esc(o.connectedTo)}` : esc(o.handle || '')}</small></span></label>`).join('')}</div>
  <div class="row" style="margin-top:14px"><button class="btn pri" type="submit">Connect to ${esc(r.brand)}</button></div></form>`);
}
/** One client's box: what's connected, a button to add another channel, and the networks still to come. */
function brandConn(b, live, wait) {
  const acc = ACCOUNTS.filter(a => a.brand_id === b.id);
  return `<section class="cpg cbox" style="--cc:${esc(b.color)}">
  <div class="cph">${sw(b.color)}<div><h2><button class="link bh" data-act="brand" data-id="${esc(b.id)}" title="Show only ${esc(b.name)}">${esc(b.name)}</button></h2><span>${acc.length ? `${acc.length} account${acc.length === 1 ? '' : 's'} connected` : 'Nothing connected yet'}</span></div>
    <button class="btn sm${acc.length ? '' : ' pri'}" data-act="addnet" data-id="${esc(b.id)}">+ ${acc.length ? 'Add another channel' : 'Connect a channel'}</button></div>
  ${acc.length ? `<div class="conn">${acc.map(a => a.profile && a.platform === 'yt' ? ytCard(a) : a.profile && a.profile.title ? profCard(a) : `<div class="cc"><div class="h">${badge(a.platform)}${esc(a.handle)}${a.demo ? '<span class="tag">Sample</span>' : ''}</div><p>${esc(PL[a.platform]?.name)} · connected ${esc(fmtD(new Date(a.created_at)))}</p>${a.last_error ? `<p style="color:var(--redink)">Last error: ${esc(a.last_error)}</p>` : ''}<div class="row">${a.platform === 'yt' && !a.demo ? `<a class="btn sm pri" href="/api/oauth/youtube/start?brand=${encodeURIComponent(a.brand_id)}">Reconnect</a>` : ''}<button class="btn sm" data-act="disconnect" data-id="${esc(a.id)}">Disconnect</button></div></div>`).join('')}</div>` : ''}
  ${(() => { const todo = ME.platforms.filter(p => !acc.some(a => a.platform === p.id && !a.demo)); return todo.length ? `<div class="more-net"><span>Add for ${esc(b.name)}:</span>${todo.map(p => `${netAction(p, b, 'mn')}${badge(p.id)}${esc(p.name)}${p.availability === 'live' ? '</a>' : '</button>'}`).join('')}</div>` : ''; })()}
  </section>`;
}

/* ---------- Games ---------- */
// Paste a game's link; Claude reads the page, searches the web and writes a breakdown:
// genre, core loop, mechanics, art, business model, the indie side, reception, plus a build prompt.
const GS = { queued: ['s-draft', 'Waiting for Claude'], working: ['s-publishing', 'Claude is writing…'], done: ['s-scheduled', 'Ready'], failed: ['s-failed', 'Failed'] };
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
/* ---------- Apps (empty for now) ---------- */
function vApps() {
  return `<div class="head"><div><h1>Apps</h1></div></div>
  <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px">
  <a href="/apps/stockly/" target="_blank" rel="noopener" class="panel tint" style="display:flex;gap:12px;align-items:center;text-decoration:none;color:inherit;padding:14px;margin:0"><span style="font-size:30px;line-height:1" aria-hidden="true">📦</span><span><b style="display:block">Stockly</b><span class="note" style="display:block;margin-top:2px">What's in your fridge, and when it goes off.</span></span></a>
  <a href="/apps/capture/" target="_blank" rel="noopener" class="panel tint" style="display:flex;gap:12px;align-items:center;text-decoration:none;color:inherit;padding:14px;margin:0"><span style="font-size:30px;line-height:1" aria-hidden="true">📝</span><span><b style="display:block">Capture</b><span class="note" style="display:block;margin-top:2px">Any TikTok, Reel or Short to text, in seconds.</span></span></a>
  <a href="/apps/ringza/" target="_blank" rel="noopener" class="panel tint" style="display:flex;gap:12px;align-items:center;text-decoration:none;color:inherit;padding:14px;margin:0"><span style="font-size:30px;line-height:1" aria-hidden="true">☎️</span><span><b style="display:block">Ringza</b><span class="note" style="display:block;margin-top:2px">Missed a call? It texts back, answers and books them in.</span></span></a>
  <a href="/apps/slotza/" target="_blank" rel="noopener" class="panel tint" style="display:flex;gap:12px;align-items:center;text-decoration:none;color:inherit;padding:14px;margin:0"><span style="font-size:30px;line-height:1" aria-hidden="true">📅</span><span><b style="display:block">Slotza</b><span class="note" style="display:block;margin-top:2px">Online bookings: customers pick a free time and book themselves. Links with Ringza.</span></span></a>
  </div>
  <p class="note" style="margin-top:16px"><a href="/apps/ringza/admin.html" target="_blank" rel="noopener" style="color:inherit">Ringza numbers</a>: connect a business's phone to Ringza.</p>`;
}
async function vGames() {
  if (ui.game) {
    const g = await api('GET', '/api/games/' + encodeURIComponent(ui.game)).catch(() => null);
    if (!g) { ui.game = null; return vGames(); }
    ui.gameDoc = g;
    const back = '<button class="btn" data-act="gback">‹ All games</button>', src = `<a href="${esc(g.url)}" target="_blank" rel="noopener">${esc(host(g.url))}</a>`;
    if (g.status !== 'done') return `<div class="head"><div><h1>${esc(host(g.url))}</h1><p class="sub">${g.status === 'queued' ? `${src} is waiting in the queue. Claude checks it once a day (around 19:17 UTC) and writes the breakdown; this page updates by itself.` : g.status === 'working' ? `Claude is researching ${src} and writing the breakdown. It will appear here in a few minutes.` : 'This one didn\'t work.'}</p></div><div class="row">${back}</div></div>
    ${g.status !== 'failed' ? '<div class="shim"></div><div class="shim"></div>' : `<div class="warn">${esc(g.error || 'Something went wrong.')}</div><button class="btn pri" data-act="gretry" data-id="${esc(g.id)}">Try again</button>`}`;
    return `<div class="head"><div><h1>${esc(g.title || host(g.url))}</h1><p class="sub">From ${src} · ${esc(fmtWhen(g.finished_at || g.created_at))}</p></div>
    <div class="row">${back}<button class="btn" data-act="gcopy" data-w="report">Copy breakdown</button><button class="btn" data-act="gdl">Download .md</button></div></div>
    ${g.error ? `<div class="warn">${esc(g.error)}</div>` : ''}
    ${g.roblox ? `<section class="panel tint gsec"><div class="row" style="justify-content:space-between"><h2>Roblox Studio</h2><div class="row"><button class="btn" data-act="gclaude">Open Claude with prompt</button><button class="btn" data-act="gcopy" data-w="roblox">Copy prompt</button><button class="btn pri" data-act="groblox">Push to Roblox Studio</button></div></div>
    <p class="note" style="margin-top:4px">${g.place ? `Project: <a href="https://www.roblox.com/games/${esc(g.place.placeId)}" target="_blank" rel="noopener">place ${esc(g.place.placeId)}</a>. Push opens it in Roblox Studio, then opens Claude with the build prompt. <button class="link" data-act="gplace" data-clear="1">Unlink</button>` : `No Roblox project yet. Push downloads a new project file for this game (<b>${esc(placeName(g.title))}</b>): open it and Roblox Studio starts the project, with the game's design already inside. Then Claude opens with the build prompt.`}</p>
    <form id="gplacef" class="row" style="margin-top:8px"><input type="text" id="gplace" placeholder="${g.place ? 'Link a different Roblox game' : 'Already published it? Paste its Roblox or Creator Hub link'}" maxlength="500" style="flex:1;min-width:220px"><button class="btn">${g.place ? 'Change' : 'Link project'}</button></form>
    <ol class="steps"><li>Click <b>Push to Roblox Studio</b>.${g.place ? ' Roblox Studio opens your project.' : ' Click the downloaded <b>.rbxlx</b> file in your browser\'s downloads list: Roblox Studio opens it as the game\'s project. Browsers never open downloads on their own, but in Chrome or Edge you can choose <b>Always open files of this type</b> in that file\'s menu in the downloads list, and from then on Push opens it straight away. In Studio, use File → Publish to Roblox, then paste its link above so next time Push opens it directly.'}</li><li>The Claude desktop app opens with the Roblox build prompt filled in. Press Enter, and Claude builds the game in the open project step by step, telling you when to press Play to test.</li></ol>
    <p class="note">One-time setup: install the Claude desktop app, turn on the Studio MCP server in Roblox Studio's settings, and connect it to Claude Desktop (Assistant Settings → MCP Servers → Quick connect). If Claude doesn't open, <button class="link" data-act="gclaude">open Claude with the prompt</button> or <button class="link" data-act="gcopy" data-w="roblox">copy the Roblox prompt</button>.</p></section>` : ''}
    <section class="panel gsec gmd">${md(g.report.replace(/^#{1,3}\s*(\d+\.\s*)?Build Prompt[\s\S]*$/im, ''))}</section>
    ${g.prompt ? `<section class="panel tint gsec"><div class="row" style="justify-content:space-between"><h2>Build prompt</h2><button class="btn pri" data-act="gcopy" data-w="prompt">Copy prompt</button></div>
    <p class="note" style="margin-top:4px">A prompt for building your own original game in the same genre, with similar mechanics. Paste it into your AI tool.</p><pre class="gpre">${esc(g.prompt)}</pre></section>` : ''}`;
  }
  const list = await api('GET', '/api/games');
  return `<div class="head"><div><h1>Game store</h1><p class="sub">Paste a link to any game: Steam, itch.io, Google Play, the App Store, Epic or its own site. It goes in a queue, and once a day (around 19:17 UTC) Claude researches the games waiting and writes a breakdown: genre, core loop, mechanics, art style, how it makes money, the studio and indie story, reception, and a prompt for building your own similar game.</p></div></div>
  <section class="panel gsec"><div class="row" style="justify-content:space-between"><h2>Game hub</h2><a class="btn pri" href="/hub/" target="_blank" rel="noopener">Open full screen</a></div>
  <p class="note" style="margin-top:4px">Your own games, ready to play: a store, a library and saved best scores. Anyone can play at <a href="/hub/" target="_blank" rel="noopener">/hub/</a>. Libraries and scores are saved in each player's browser.</p>
  <iframe src="/hub/" title="Game hub" loading="lazy" style="display:block;width:100%;height:min(80vh,720px);border:0;border-radius:12px;margin-top:12px;background:#0b1a13"></iframe></section>
  <form id="gamef" class="panel tint gsec">
  <div class="g2"><div><label class="f" for="gurl" style="margin-top:0">Game link</label><input type="text" id="gurl" placeholder="https://store.steampowered.com/app/…" maxlength="500" style="width:100%" required></div>
  <div><label class="f" for="gnote" style="margin-top:0">Anything you want to know most? (optional)</label><input type="text" id="gnote" placeholder="e.g. how it makes money, how they launched it" maxlength="300" style="width:100%"></div></div>
  <div class="row" style="margin-top:14px"><button class="btn pri" type="submit">Add to Claude's queue</button></div></form>
  ${list.length ? `<div class="conn">${list.map(g => `<div class="cc"><div class="h">🎮 ${esc(g.title || host(g.url))} <span class="pill ${GS[g.status][0]}">${GS[g.status][1]}</span></div>
    <p>${esc(host(g.url))} · ${esc(ago(g.created_at))}</p>${g.status === 'failed' && g.error ? `<p style="color:var(--redink)">${esc(g.error)}</p>` : ''}
    <div class="row">${g.status === 'failed' ? `<button class="btn sm pri" data-act="gretry" data-id="${esc(g.id)}">Try again</button>` : `<button class="btn sm${g.status === 'done' ? ' pri' : ''}" data-act="gopen" data-id="${esc(g.id)}">${g.status === 'done' ? 'Open' : 'View'}</button>`}<button class="btn sm" data-act="gdel" data-id="${esc(g.id)}">Delete</button></div></div>`).join('')}</div>`
    : '<div class="empty">No games yet. Paste a game\'s link above.</div>'}`;
}
/* TikTok LIVE games (public/tiktok/, exported from thesportsgame-youtube's tiktok-live). They play a demo here;
   on a LIVE they run in TikTok LIVE Studio or OBS, linked to the bridge on your own computer with ?bridge=localhost:8080. */
const TT_GAMES = [
  { id: 'zombie-party', name: '🧟 Zombie Block Party', about: 'Every like sends a level 1 zombie with the viewer\'s name and profile photo down a night street at your hero. The hero shoots on their own; kills give XP and the hero levels up from 1, with new guns at levels 4, 8 and 12 (shotgun, minigun, laser). Fast kills make streaks (DOUBLE KILL to APOCALYPSE). Gifts send runners, crawlers, exploders, armoured zombies and bosses with the sender\'s name on a big health bar, or help with medkits, grenades, shields, turrets, rapid fire and airstrikes. Survive the night (3 minutes) for a win, then a recap puts tonight\'s top 3 players on a podium. Every night has its own weather (clear, rain, thunderstorm, burning cars), bosses get a camera swoop and turn the night blood red, the barricade breaks plank by plank, and the hero gets a helmet, armour and an aura as they level up. Chat votes 1, 2 or 3 for the next night\'s twist, everyone\'s likes fill a goal bar that calls in an airstrike, viewers have 15 seconds to revive the hero when the barricade falls, and the top gifter wears the crown. Real music tracks change with the action. Records and the current run are saved between streams; add &reset=1 to start over, &lite=1 for a slow PC.',
    gifts: [['Every like', '1 zombie Lv 1 (bad)'], ['Rose', 'runner zombie Lv 2 (bad)'], ['GG', 'random gun 20 s'], ['Ice Cream Cone', 'medkit +30 HP'], ['Finger Heart', 'grenade'], ['Rosa', 'brute zombie Lv 3 (bad)'], ['Perfume', 'shield 15 s'], ['Doughnut', 'crawler pack (bad)'], ['Paper Crane', 'turret 30 s'], ['Confetti', 'exploder pack (bad)'], ['Hand Hearts', 'rapid fire 15 s'], ['Sunglasses', 'armoured zombie Lv 4 (bad)'], ['Corgi', 'boss zombie Lv 5 (bad)'], ['Money Gun', 'airstrike'], ['1,000+ coins', 'hero +1 level']] },
  { id: 'snow-day', name: '❄️ Snow Day Stadium', about: 'The pitch is buried under 1,000,000 kg of snow and the viewers clear it before kick-off. Likes and comments put the viewer on the pitch with a named shovel (likes also speed up the groundskeeper\'s snowblower), follows and shares bring a squad and a snowblower, and gifts send plow trucks or sabotage with blizzards, snowmen and avalanches.',
    gifts: [['Rose', 'shovel helper'], ['Ice Cream Cone', 'snowball the keeper (bad)'], ['Finger Heart', 'snowblower helper'], ['Rosa', 'shovel squad ×5'], ['Perfume', 'snow cloud (bad)'], ['Doughnut', 'snow plow'], ['Paper Crane', 'blizzard (bad)'], ['Confetti', 'giant snowman (bad)'], ['Hand Hearts', 'plow fleet ×3'], ['Corgi', 'heat wave'], ['Money Gun', 'avalanche (bad)']] },
  { id: 'bomb-run', name: '💣 Bomb Run', about: 'A runner carries a lit bomb through a 10-level obstacle course. Likes make them run faster; gifts boost, add fuse time, shield or skip levels, or sabotage: drop the bomb, freeze the runner, or send them back a level.',
    gifts: [['Rose', 'speed boost'], ['Finger Heart', 'more fuse time'], ['Rosa', 'shield'], ['Perfume', 'drop the bomb (bad)'], ['Doughnut', 'freeze (bad)'], ['Paper Crane', 'skip half a level'], ['Hand Hearts', 'back a level (bad)'], ['Confetti', 'skip a level'], ['Corgi', 'detonate (bad)'], ['Money Gun', 'skip 2 levels']] },
  { id: 'goal-rush', name: '⚽ Goal Rush', about: 'Four teams race their balls into the net. Viewers comment 1, 2, 3 or 4 to join a team; their comments, likes, follows, shares and gifts push the team\'s ball forward. First team to 3 goals wins the round.',
    gifts: [['Any gift', 'pushes the sender\'s team forward (3 per coin)'], ['30+ coins (Doughnut…)', 'power shot'], ['100+ coins (Hand Hearts, Corgi…)', 'super strike: instant goal']] },
  { id: 'last-stand', name: '⚔️ Last Stand Arena', about: 'A free-for-all arena. Viewers comment (or join the LIVE) during the join phase to spawn in as a fighter with their name and health bar; fighters battle by themselves. Likes heal, follows give a shield, shares a speed boost. Last fighter standing wins the round; a gift brings a fallen fighter back.',
    gifts: [['Under 10 coins (Rose…)', 'weapon +1 tier'], ['10 to 99 coins (Doughnut…)', 'weapon +2 tiers'], ['100+ coins (Hand Hearts, Corgi…)', 'MEGA: Plasma Blade, shield, bigger fighter'], ['Any gift while knocked out', 'revive into the fight']] },
];
/* Creators: invite links (the 7-day pass starts on the first click), each creator's pass and their LIVE stats. */
/* Beta testers → the owner's own Google Sheet, through an Apps Script web app in that sheet (no Google login stored here). */
const sheetScript = (token) => `// HQ Live beta testers: your website sends the whole list here every 15 minutes.
const SECRET = '${token}';
function doPost(e) {
  const data = JSON.parse(e.postData.contents);
  if (data.token !== SECRET) return ContentService.createTextOutput('no');
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  sheet.clearContents();
  sheet.getRange(1, 1, data.rows.length, data.rows[0].length).setNumberFormat('@').setValues(data.rows);
  sheet.setFrozenRows(1);
  return ContentService.createTextOutput('ok');
}`;
function betaSheetBox(sh) {
  const last = sh.last, when = last && last.at ? new Date(last.at).toLocaleString() : '';
  const status = !sh.url ? '<span class="note">Not connected yet.</span>'
    : last && last.ok ? `<b>Connected.</b> <span class="note">Last sent ${esc(when)}${last.rows != null ? ` · ${last.rows} tester${last.rows === 1 ? '' : 's'}` : ''}. It updates every 15 minutes when something changes.</span>`
    : `<b style="color:#b42318">Not working:</b> <span class="note">${esc((last && last.error) || 'not sent yet')}</span>`;
  return `<details class="card" style="margin:6px 0 12px;padding:12px"${sh.url && last && last.ok ? '' : ' open'}><summary style="cursor:pointer"><b>Save to a Google Sheet</b> · ${status}</summary>
  <ol style="margin:10px 0 0;padding-left:20px;line-height:1.7">
    <li>Make a new Google Sheet: <a href="https://sheets.new" target="_blank" rel="noopener">sheets.new</a>. Name it e.g. “HQ Live beta testers”.</li>
    <li>In the sheet: <b>Extensions → Apps Script</b>. Delete what’s there, paste this script, and press Save. <button class="btn" data-act="btsheetcopy">Copy script</button></li>
  </ol>
  <pre id="sheetScript" style="white-space:pre-wrap;font-size:12px;background:#f6f6f6;padding:10px;border-radius:8px;max-height:160px;overflow:auto;margin:8px 0 8px 20px">${esc(sheetScript(sh.token))}</pre>
  <ol start="3" style="margin:0;padding-left:20px;line-height:1.7">
    <li><b>Deploy → New deployment</b>, type <b>Web app</b>. Execute as: <b>Me</b>. Who has access: <b>Anyone</b>. Press Deploy and allow access.</li>
    <li>Copy the <b>Web app URL</b> and paste it here:</li>
  </ol>
  <div class="row" style="gap:8px;flex-wrap:wrap"><input type="url" id="sheetUrl" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(sh.url || '')}" style="flex:1;min-width:260px"><button class="btn pri" data-act="btsheetsave">Save and send</button>${sh.url ? '<button class="btn" data-act="btsheetsync">Sync now</button><button class="btn" data-act="btsheetoff">Disconnect</button>' : ''}</div>
  <p class="note" style="margin:8px 0 0">“Anyone” only lets the script receive the list. The secret code in the script means only your website can write to it, and nobody can read the sheet unless you share it.</p></details>`;
}

async function ttCreators() {
  let d = await api('GET', '/api/tiktok/creators').catch(e => ({ error: e.message }));
  const ok = await api('GET', '/api/overlays/keys').catch(() => ({ keys: [], themes: {} }));
  const mc = await api('GET', '/api/mc-testers').catch(() => ({ testers: [] }));
  const bt = await api('GET', '/api/beta-testers').catch(() => ({ products: {}, testers: [], checkins: [], feedback: [], sheet: null }));
  if (d.error) return `<section class="panel gsec"><h2>Creators</h2><p class="note">${esc(d.error)}</p></section>`;
  const nowT = Date.now(), n = x => Number(x || 0).toLocaleString();
  const left = iso => { if (!iso) return ''; const ms = Date.parse(iso) - nowT; if (ms <= 0) return 'ended'; const h = Math.round(ms / 3600000); return h >= 48 ? Math.round(h / 24) + ' days left' : h + ' hours left'; };
  const when = iso => iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–';
  const stat = Object.fromEntries((d.stats || []).map(x => [x.username, x]));
  const link = code => location.origin + d.seedBase + code;
  const gname = id => id ? (TT_GAMES.find(g => g.id === id) || { name: id }).name : 'All games';
  const gsel = (sel, attrs) => `<select ${attrs}><option value="">All games</option>${TT_GAMES.map(g => `<option value="${g.id}"${g.id === sel ? ' selected' : ''}>${esc(g.name)}</option>`).join('')}</select>`;
  const users = code => (d.streamers || []).filter(c => c.invite === code);
  const inv = d.invites.map(i => {
    if (i.max_uses) { const u = users(i.code);
      return `<tr><td data-l="Creator"><b>${esc(i.label || i.code)}</b> <span class="pill">Shared link</span> <button class="link" data-act="ttrename" data-code="${esc(i.code)}" data-label="${esc(i.label)}">Rename</button></td>
      <td data-l="Game">${esc(gname(i.game))}</td><td data-l="Status"><span class="pill" style="background:${u.length >= i.max_uses ? '#fee2e2;color:#991b1b' : '#dcfce7;color:#166534'}">${u.length} of ${i.max_uses} joined</span></td>
      <td data-l="Opened">${when(i.opened_at)}</td><td data-l="TikTok">${u.length ? u.map(c => '@' + esc(c.username) + ` <span class="note">(${Date.parse(c.expires_at) > nowT ? left(c.expires_at) : 'ended'})</span>`).join('<br>') : '–'}</td><td data-l="Clicks">${n(i.clicks)}</td>
      <td data-l="Link"><button class="btn sm" data-act="ttcopy" data-t="${esc(link(i.code))}">Copy link</button></td></tr>`; }
    const status = !i.opened_at ? '<span class="pill">Not opened yet</span>' : Date.parse(i.expires_at) > nowT ? `<span class="pill" style="background:#dcfce7;color:#166534">Active · ${left(i.expires_at)}</span>` : '<span class="pill" style="background:#fee2e2;color:#991b1b">Ended</span>';
    return `<tr><td data-l="Creator"><b>${esc(i.label || i.code)}</b> <button class="link" data-act="ttrename" data-code="${esc(i.code)}" data-label="${esc(i.label)}">Rename</button></td>
      <td data-l="Game">${i.opened_at ? esc(gname(i.game)) : gsel(i.game, `data-act="ttgame" data-code="${esc(i.code)}" aria-label="Game for this invite"`)}</td>
      <td data-l="Status">${status}</td><td data-l="Opened">${when(i.opened_at)}</td><td data-l="TikTok">${i.username ? '@' + esc(i.username) : '–'}</td><td data-l="Clicks">${n(i.clicks)}</td>
      <td data-l="Link"><button class="btn sm" data-act="ttcopy" data-t="${esc(link(i.code))}">Copy link</button>${i.opened_at ? '' : ` <button class="link" data-act="ttdelinv" data-code="${esc(i.code)}">Remove</button>`}</td></tr>`;
  }).join('');
  const cr = (d.streamers || []).map(c => { const x = stat[c.username] || {};
    return `<tr><td data-l="Creator"><b>@${esc(c.username)}</b><br><span class="note">${esc(c.name)} · ${esc(c.email)}</span></td><td data-l="Plan">${esc(c.plan)}<br><span class="note">${esc(c.games ? c.games.split(',').map(gname).join(', ') : 'All games')}</span></td>
      <td data-l="Pass">${Date.parse(c.expires_at) > nowT ? left(c.expires_at) : '<b>ended</b>'}<br><span class="note">until ${when(c.expires_at)}</span></td>
      <td data-l="LIVEs">${n(x.streams)}</td><td data-l="Minutes">${n(Math.round(x.minutes || 0))}</td><td data-l="Last LIVE">${when(x.last_live)}</td>
      <td data-l="Peak viewers">${n(x.peak_viewers)}</td><td data-l="Players">${n(x.players)}</td><td data-l="Likes">${n(x.likes)}</td><td data-l="Gifts">${n(x.gifts)} <span class="note">(${n(x.diamonds)} coins)</span></td>
      <td data-l="Games">${esc(x.games || '–')}</td><td data-l=""><button class="btn sm" data-act="ttextend" data-u="${esc(c.username)}">+30 days games</button></td></tr>`; }).join('');
  const fbs = (d.feedback || []).map(f => `<tr><td data-l="Creator">@${esc(f.username)}<br><span class="note">${when(f.created_at)}</span></td><td data-l="Game">${esc(gname(f.game))}</td><td data-l="Rating"><b>${'★'.repeat(f.rating)}</b>${'☆'.repeat(5 - f.rating)}</td>
    <td data-l="Liked">${esc(f.liked || '–')}</td><td data-l="Improve">${esc(f.improve || '–')}</td><td data-l="Would pay">${esc(f.would_pay || '–')}</td></tr>`).join('');
  const avg = (d.feedback || []).length ? ((d.feedback.reduce((a, f) => a + f.rating, 0) / d.feedback.length).toFixed(1) + '★ from ' + d.feedback.length) : '';
  const rec = (d.recent || []).map(r => `<tr><td data-l="Creator">@${esc(r.username)}</td><td data-l="Game">${esc(r.game)}</td><td data-l="Started">${when(r.started_at)}</td>
    <td data-l="Minutes">${n(Math.round((Date.parse(r.last_at) - Date.parse(r.started_at)) / 60000))}</td><td data-l="Peak viewers">${n(r.peak_viewers)}</td><td data-l="Likes">${n(r.likes)}</td><td data-l="Gifts">${n(r.gifts)} <span class="note">(${n(r.diamonds)} coins)</span></td></tr>`).join('');
  return `<section class="panel gsec"><div class="row" style="justify-content:space-between"><h2>Creators</h2><a class="btn" href="/tiktok-games" target="_blank" rel="noopener">Open the games page</a></div>
  <p class="note" style="margin-top:4px">Send creators an invite link: one per creator (their 7 days start when they first open it), or one shared link for a group (each creator's 7 days start when they enter their TikTok username). A LIVE is counted once a game has been connected to it for 2 minutes.</p>
  <h2 style="font-size:16px;margin-top:14px">Invite links</h2>
  <form id="ttinvf" class="row" style="margin:6px 0 10px"><input type="text" id="ttinvn" placeholder="Creator's name or @username" maxlength="80" style="flex:1;min-width:200px">${gsel('zombie-party', 'id="ttinvg" aria-label="Game"')}<label class="note" style="display:flex;align-items:center;gap:6px">For <input type="number" id="ttinvm" value="1" min="1" max="500" style="width:70px"> creator(s)</label><button class="btn pri" type="submit">New invite link</button></form>
  <table class="stack"><thead><tr><th>Creator</th><th>Game</th><th>Status</th><th>Opened</th><th>TikTok</th><th>Clicks</th><th></th></tr></thead><tbody>${inv || '<tr><td colspan="7" class="note">No invite links yet.</td></tr>'}</tbody></table>
  <h2 style="font-size:16px;margin-top:18px">Creators using the games</h2>
  <table class="stack"><thead><tr><th>Creator</th><th>Plan</th><th>Pass</th><th>LIVEs</th><th>Minutes</th><th>Last LIVE</th><th>Peak viewers</th><th>Players</th><th>Likes</th><th>Gifts</th><th>Games</th><th></th></tr></thead><tbody>${cr || '<tr><td colspan="12" class="note">Nobody yet. When a creator enters their username on the games page, they show up here.</td></tr>'}</tbody></table>
  <h2 style="font-size:16px;margin-top:18px">Theme keys <span class="note">(Advanced overlay themes, R149 each, pay once)</span></h2>
  <p class="note">When someone pays for a theme, make a key here and send it to them. They paste it into the link builder on the Overlays tab.</p>
  <div class="row" style="margin:6px 0 10px"><select id="okt" aria-label="Theme">${Object.entries(ok.themes || {}).map(([id, t]) => `<option value="${esc(id)}">${esc(t.name)}</option>`).join('')}</select><input type="text" id="okb" placeholder="Buyer: name or @username" maxlength="120" style="flex:1;min-width:200px"><button class="btn pri" data-act="okmake">Make key</button></div>
  <table class="stack"><thead><tr><th>Key</th><th>Theme</th><th>Buyer</th><th>Made</th><th></th></tr></thead><tbody>${(ok.keys || []).map(k => `<tr><td data-l="Key"><b>${esc(k.code)}</b>${k.revoked ? ' <span class="note">(cancelled)</span>' : ''}</td><td data-l="Theme">${esc((ok.themes[k.theme] || {}).name || k.theme)}</td><td data-l="Buyer">${esc(k.buyer || '–')}</td><td data-l="Made">${when(k.created_at)}</td><td data-l="">${k.revoked ? '' : `<button class="btn sm" data-act="ttcopy" data-t="${esc(k.code)}">Copy</button> <button class="link" data-act="okrevoke" data-code="${esc(k.code)}">Cancel</button>`}</td></tr>`).join('') || '<tr><td colspan="5" class="note">No theme keys yet.</td></tr>'}</tbody></table>
  <h2 style="font-size:16px;margin-top:18px">Multi-chat testers <span class="note">(${mc.testers.filter(t => !t.waitlist && !t.revoked).length} testers · signups from /multi-chat)</span></h2>
  <table class="stack"><thead><tr><th>Name</th><th>Streams on</th><th>Contact</th><th>Code</th><th>Signed up</th><th></th></tr></thead><tbody>${mc.testers.map(t => `<tr><td data-l="Name"><b>${esc(t.name)}</b>${t.handle ? ` <span class="note">@${esc(t.handle)}</span>` : ''}${t.note ? `<div class="note">${esc(t.note)}</div>` : ''}</td><td data-l="Streams on">${esc(t.platforms.split(',').join(', '))}</td><td data-l="Contact">${esc(t.contact)}</td><td data-l="Code">${t.revoked ? '<span class="note">removed</span>' : t.waitlist ? '<span class="note">waiting list</span>' : `<b>${esc(t.code)}</b>`}</td><td data-l="Signed up">${when(t.created_at)}</td><td>${t.revoked || t.waitlist ? `<button class="btn sm" data-act="mcaccept" data-id="${esc(t.id)}">Let in</button>` : `<button class="btn sm" data-act="mcrevoke" data-id="${esc(t.id)}" data-n="${esc(t.name)}">Remove</button>`}</td></tr>`).join('') || '<tr><td colspan="6" class="note">No signups yet. Testers sign up on /beta/multi-chat/ or /multi-chat/.</td></tr>'}</tbody></table>
  <h2 style="font-size:16px;margin-top:18px">Beta testers <span class="note">(beta week Mon 4 – Sun 10 Jan · signups from the beta pages)</span></h2>
  <p class="row" style="margin:4px 0 8px;flex-wrap:wrap;gap:6px"><span class="note" style="margin:0">Open a beta page (no email needed while you’re logged in):</span>${[["stockly","Stockly"],["ringza","Ringza"],["slotza","Slotza"],["multi-chat","Multi-chat"],["tiktok-games","TikTok games"],["overlays","Overlays"]].map(([s, n]) => `<a class="btn" href="/beta/${s}/" target="_blank" rel="noopener">${n}</a>`).join("")}</p>
  <p class="row" style="margin:4px 0 8px"><a class="btn" href="/api/beta-testers/export.csv" download>Download emails (CSV)</a><span class="note">Every tester from all six beta pages and Multi-chat. Only email people marked “yes” under Launch news about anything after the beta.</span></p>
  ${bt.sheet ? betaSheetBox(bt.sheet) : ''}
  ${bt.checkins.length ? `<p class="note" style="margin:4px 0"><b>Check-ins to send today</b> (day 1, 3 and 7 after signup; emailed when possible, these need WhatsApp):</p><table class="stack"><thead><tr><th>Tester</th><th>Product</th><th>Check-in</th><th></th></tr></thead><tbody>${bt.checkins.map(k => { const pn = k.product === 'multichat' ? 'Multi-chat' : ((bt.products[k.product] || {}).name || k.product); const link = location.origin + '/beta/feedback/?c=' + encodeURIComponent(k.code); const d = String(k.contact || '').replace(/\D/g, ''); const wa = 'https://wa.me/' + (d.startsWith('0') ? '27' + d.slice(1) : d) + '?text=' + encodeURIComponent(`Hi ${String(k.name).split(' ')[0]}, thanks for testing ${pn}! Two quick questions for day ${k.day}, about a minute: ${link}`); return `<tr><td data-l="Tester"><b>${esc(k.name)}</b> <span class="note">${esc(k.contact)}</span></td><td data-l="Product">${esc(pn)}</td><td data-l="Check-in">Day ${k.day}</td><td><a class="btn sm" href="${esc(wa)}" target="_blank" rel="noopener">Send on WhatsApp</a> <button class="link" data-act="btdone" data-id="${esc(k.tester_id)}" data-day="${k.day}">Mark sent</button></td></tr>`; }).join('')}</tbody></table>` : ''}
  <table class="stack"><thead><tr><th>Name</th><th>Product</th><th>Contact</th><th>Launch news</th><th>Status</th><th>Feedback</th><th>Signed up</th><th></th></tr></thead><tbody>${bt.testers.map(t => `<tr><td data-l="Name"><b>${esc(t.name)}</b>${t.handle ? ` <span class="note">@${esc(t.handle)}</span>` : ''}</td><td data-l="Product">${esc((bt.products[t.product] || {}).name || t.product)}</td><td data-l="Contact">${esc(t.contact)}</td><td data-l="Launch news">${t.news ? '<b>yes</b>' : '<span class="note">no</span>'}</td><td data-l="Status">${t.status === 'pending' ? '<b>waiting for you</b>' : t.status === 'in' ? 'in' + (t.grant_code ? ` <span class="note">${esc(t.grant_code)}</span>` : '') : `<span class="note">${esc(t.status === 'waitlist' ? 'waiting list' : 'removed')}</span>`}</td><td data-l="Feedback">${t.feedback || 0}</td><td data-l="Signed up">${when(t.created_at)}</td><td>${t.status === 'in' ? `<button class="btn sm" data-act="btrevoke" data-id="${esc(t.id)}" data-n="${esc(t.name)}">Remove</button>` : `<button class="btn sm" data-act="btaccept" data-id="${esc(t.id)}">Let in</button>`}</td></tr>`).join('') || '<tr><td colspan="8" class="note">No beta testers yet. Share a beta page, e.g. hqlive.hq-live-639.workers.dev/beta/ringza/</td></tr>'}</tbody></table>
  ${bt.feedback.length ? `<p class="note" style="margin:10px 0 4px"><b>Beta feedback</b></p><table class="stack"><thead><tr><th>Tester</th><th>Product</th><th>Day</th><th>Answers</th><th>When</th></tr></thead><tbody>${bt.feedback.map(f => { let a = {}; try { a = JSON.parse(f.answers); } catch { } const q = (bt.checkinDays.find(c => c.day === f.day) || { q: ['', ''] }).q; return `<tr><td data-l="Tester">${esc(f.name || '')}</td><td data-l="Product">${esc(f.product === 'multichat' ? 'Multi-chat' : ((bt.products[f.product] || {}).name || f.product))}</td><td data-l="Day">${f.day}</td><td data-l="Answers">${(a.a || []).map((x, i) => x ? `<div><span class="note">${esc(q[i])}</span><br>${esc(x)}</div>` : '').join('')}${a.extra ? `<div><span class="note">Anything else</span><br>${esc(a.extra)}</div>` : ''}</td><td data-l="When">${when(f.created_at)}</td></tr>`; }).join('')}</tbody></table>` : ''}
  <h2 style="font-size:16px;margin-top:18px">Feedback ${avg ? `<span class="note">(${avg})</span>` : ''}</h2>
  <table class="stack"><thead><tr><th>Creator</th><th>Game</th><th>Rating</th><th>Liked</th><th>Improve</th><th>Would pay</th></tr></thead><tbody>${fbs || '<tr><td colspan="6" class="note">No feedback yet. Creators get a feedback form under their game link.</td></tr>'}</tbody></table>
  ${rec ? `<h2 style="font-size:16px;margin-top:18px">Recent LIVEs</h2><table class="stack"><thead><tr><th>Creator</th><th>Game</th><th>Started</th><th>Minutes</th><th>Peak viewers</th><th>Likes</th><th>Gifts</th></tr></thead><tbody>${rec}</tbody></table>` : ''}
  </section>`;
}
async function vTikTok() {
  const st = await api('GET', '/api/tiktok/settings').catch(() => ({}));
  const creators = await ttCreators();
  const g = TT_GAMES.find(x => x.id === ui.tt) || TT_GAMES[0], url = `/tiktok/${g.id}/`, live = location.origin + url + '?bridge=localhost:8080';
  const ready = st.username && st.hasKey, cloud = location.origin + url + '?tiktok=' + encodeURIComponent(st.username || 'yourname');
  return `<div class="head"><div><h1>TikTok</h1><p class="sub">Interactive games for TikTok LIVE: viewers play through comments, likes, follows, shares and gifts. Each one plays a demo here with a pretend crowd; tap <b>▸ Simulator</b> at the top of a game to send test gifts yourself.</p></div></div>
  <div class="row" style="margin-bottom:14px">${TT_GAMES.map(x => `<button class="btn${x.id === g.id ? ' pri' : ''}" data-act="ttpick" data-id="${x.id}"${x.id === g.id ? ' aria-pressed="true"' : ''}>${esc(x.name)}</button>`).join('')}</div>
  <section class="panel gsec"><div class="row" style="justify-content:space-between"><h2>${esc(g.name)}</h2><a class="btn pri" href="${url}" target="_blank" rel="noopener">Open full screen</a></div>
  <p class="note" style="margin-top:4px">${esc(g.about)}</p>
  <div style="display:flex;flex-wrap:wrap;gap:16px;margin-top:12px;align-items:flex-start">
  <iframe src="${url}" title="${esc(g.name)}" allow="autoplay; fullscreen" style="display:block;height:min(80vh,860px);aspect-ratio:9/16;max-width:100%;border:0;border-radius:12px;background:#0b1020"></iframe>
  <div style="flex:1;min-width:240px"><h2 style="font-size:16px">Gifts</h2><table class="stack" style="margin-top:6px"><tbody>${g.gifts.map(([n, e]) => `<tr><td data-l="Gift">${esc(n)}</td><td data-l="Does">${esc(e)}</td></tr>`).join('')}</tbody></table></div></div></section>
  <section class="panel tint gsec"><div class="row" style="justify-content:space-between"><h2>Go live: cloud connection</h2>${ready ? `<span class="pill" style="background:#dcfce7;color:#166534">Ready for @${esc(st.username)}</span>` : '<span class="pill" style="background:#fef3c7;color:#92400e">Not set up yet</span>'}</div>
  <p class="note" style="margin-top:4px">Nothing to install: the game reads your LIVE's comments, likes and gifts through Euler Stream, a TikTok LIVE service, and your Euler key stays here in HQ. You only need TikTok LIVE Studio (or OBS).</p>
  <form id="ttf" class="g2" style="margin-top:10px"><div><label class="f" for="ttu" style="margin-top:0">Your TikTok username</label><input type="text" id="ttu" value="${esc(st.username || '')}" placeholder="yourname (without the @)" maxlength="100" style="width:100%" required></div>
  <div><label class="f" for="ttk" style="margin-top:0">Euler Stream API key${st.hasKey ? ` <span class="note">(saved, ends ${esc(st.keyHint)}; leave empty to keep it)</span>` : ''}</label><input type="password" id="ttk" autocomplete="off" placeholder="${st.hasKey ? 'Paste a new key to replace it' : 'Paste the key from your Euler Stream dashboard'}" maxlength="300" style="width:100%"${st.hasKey ? '' : ' required'}></div>
  <div class="row" style="grid-column:1/-1"><button class="btn pri" type="submit">${ready ? 'Save changes' : 'Save and connect'}</button></div></form>
  <ol class="steps"><li>${st.hasKey ? '✅ Euler Stream key saved.' : 'Make a free account at <a href="https://www.eulerstream.com/register" target="_blank" rel="noopener">eulerstream.com</a>, open its Dashboard, create an API key and paste it above with your TikTok username.'}</li>
  <li>In TikTok LIVE Studio (or OBS), add a <b>Link / Browser source</b> of 1080 × 1920 with this address: <code>${esc(cloud)}</code> <button class="btn sm" data-act="ttcopy" data-t="${esc(cloud)}"${ready ? '' : ' disabled'}>Copy</button></li>
  <li>Go live. Within a few seconds the game shows <b>@${esc(st.username || 'yourname')}</b> at the top; before your LIVE starts it says <i>waiting for LIVE</i>.</li></ol>
  <details style="margin-top:12px"><summary class="note" style="cursor:pointer">Or use the bridge on your own computer instead</summary>
  <ol class="steps"><li>On the computer you stream from, in <b>tiktok-live</b> (thesportsgame-youtube repo) run <code>npm install</code> once, then <code>npm start -- @yourname</code>.</li>
  <li>Use this address in LIVE Studio instead: <code>${esc(live)}</code> <button class="btn sm" data-act="ttcopy" data-t="${esc(live)}">Copy</button></li></ol></details></section>
  ${creators}`;
}
/** Small, safe Markdown renderer for breakdowns: headings, tables, lists, quotes, code, bold, italics, links. Everything is escaped first. */
function md(src) {
  const inl = t => esc(t).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, a, h) => `<a href="${h}" target="_blank" rel="noopener">${a}</a>`)
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (_, p, h) => `${p}<a href="${h}" target="_blank" rel="noopener">${h}</a>`);
  const L = src.replace(/\r/g, '').split('\n'), out = [];
  for (let i = 0; i < L.length;) {
    const l = L[i];
    if (/^```/.test(l)) { const c = []; i++; while (i < L.length && !/^```/.test(L[i])) c.push(L[i++]); i++; out.push(`<pre class="gpre">${esc(c.join('\n'))}</pre>`); continue; }
    const h = /^(#{1,4})\s+(.*)$/.exec(l); if (h) { const n = Math.min(h[1].length + 1, 4); out.push(`<h${n}>${inl(h[2])}</h${n}>`); i++; continue; }
    if (/^\s*\|/.test(l)) { const rows = []; while (i < L.length && /^\s*\|/.test(L[i])) rows.push(L[i++]); const cells = r => r.trim().replace(/^\||\|$/g, '').split('|').map(x => x.trim());
      const body = rows.filter(r => !/^\s*\|[\s:|-]+\|\s*$/.test(r)).map(cells).filter(r => r.some(Boolean));
      out.push(`<table class="gtab">${body.map(r => `<tr>${r.map((x, k) => k === 0 && r.length === 2 ? `<th>${inl(x)}</th>` : `<td>${inl(x)}</td>`).join('')}</tr>`).join('')}</table>`); continue; }
    if (/^\s*([-*]|\d+\.)\s+/.test(l)) { const ol = /^\s*\d+\./.test(l), it = []; while (i < L.length && /^\s*([-*]|\d+\.)\s+/.test(L[i])) it.push(L[i++].replace(/^\s*([-*]|\d+\.)\s+(\[[ x]\]\s*)?/, '')); out.push(`<${ol ? 'ol' : 'ul'}>${it.map(x => `<li>${inl(x)}</li>`).join('')}</${ol ? 'ol' : 'ul'}>`); continue; }
    if (/^>\s?/.test(l)) { const q = []; while (i < L.length && /^>\s?/.test(L[i])) q.push(L[i++].replace(/^>\s?/, '')); out.push(`<blockquote>${inl(q.join(' '))}</blockquote>`); continue; }
    if (!l.trim()) { i++; continue; }
    const p = []; while (i < L.length && L[i].trim() && !/^(#{1,4}\s|```|\s*\||\s*([-*]|\d+\.)\s|>)/.test(L[i])) p.push(L[i++]); out.push(`<p>${inl(p.join(' '))}</p>`);
  }
  return out.join('');
}

/* ---------- Settings ---------- */
async function vSet() {
  const hasDemo = BRANDS.some(b => b.demo);
  const keys = await api('GET', '/api/keys').catch(() => []);
  return `<div class="head"><div><h1>Settings</h1></div></div>
  <div class="price"><div class="panel"><h3>Workspace</h3><form id="wsf"><label class="f" for="wsn">Name</label><div class="row"><input type="text" id="wsn" value="${esc(ME.workspace.name)}" maxlength="80" style="flex:1"><button class="btn" type="submit">Save</button></div></form>
  ${BRANDS.length ? `<h3 style="margin-top:24px">Client colours</h3><p class="note" style="margin-top:4px">Each client's posts are outlined in this colour on the calendar. Pick their brand colour.</p>
  <div class="ccol">${BRANDS.map(b => `<label class="row"><input type="color" class="bcol" data-id="${esc(b.id)}" value="${esc(b.color)}" aria-label="Colour for ${esc(b.name)}"><span>${esc(b.name)}</span></label>`).join('')}</div>` : ''}
  <h3 style="margin-top:24px">AI assistance</h3>
  <label class="switch"><input type="checkbox" id="aitog"${aiOn() ? ' checked' : ''}><span>Show AI features (composer, rewrite, plain-language insights)</span></label>
  <p class="note">AI is optional. With it off, everything else works the same and you write every post yourself. ${ME.ai.claude ? 'A Claude key is set up on this server.' : 'No Claude key is set up on this server, so AI features use a basic built-in writer.'}</p>
  <h3 style="margin-top:24px">Sample data</h3>
  <p class="note" style="margin-top:4px">${hasDemo ? 'Sample brands are loaded. Removing them deletes only sample brands, posts and accounts.' : 'Load two sample brands with a month of posts and analytics to explore.'}</p>
  <div style="margin-top:10px">${hasDemo ? '<button class="btn" data-act="undemo">Remove sample data</button>' : '<button class="btn" data-act="demo">Load sample data</button>'}</div></div>
  <div class="panel tint"><h3>Plan</h3><div class="big">$29<span style="font-size:20px;font-weight:600;letter-spacing:0">/month</span></div>
  <ul class="feat"><li>Unlimited brands and social accounts</li><li>Client approval links, no client logins</li><li>Optional AI drafts and plain-language analytics</li></ul>
  <h3 style="margin-top:24px">Your account</h3><p style="margin:6px 0 12px">${esc(ME.user.name)} · ${esc(ME.user.email)}</p><button class="btn" data-act="logout">Log out</button>
  <h3 style="margin-top:24px">Claude access</h3>
  <p class="note" style="margin-top:4px">An API key lets Claude create, schedule and publish posts here for you. Give it to Claude only through the secure form Claude shows you, never in a chat. Remove a key to switch its access off straight away.</p>
  ${ui.newKey ? `<div class="keybox"><p style="margin:0 0 6px"><b>Your new key. Copy it now: it won't be shown again.</b></p><div class="linkbox" style="margin:0"><span class="url" id="newkey">${esc(ui.newKey)}</span><button class="btn sm" data-act="copy" data-url="${esc(ui.newKey)}">Copy key</button></div></div>` : ''}
  ${keys.length ? `<ul class="keys">${keys.map(k => `<li><div><b>${esc(k.name)}</b> <span class="note">…${esc(k.hint)} · made ${esc(ago(k.created_at))} · ${k.last_used_at ? 'last used ' + esc(ago(k.last_used_at)) : 'not used yet'}</span></div><button class="btn sm" data-act="keydel" data-id="${esc(k.id)}">Remove</button></li>`).join('')}</ul>` : ''}
  <form id="keyf" class="row" style="margin-top:10px;max-width:420px"><input type="text" id="keyn" value="Claude" maxlength="60" aria-label="Key name" style="flex:1"><button class="btn" type="submit">Create a key</button></form>
  <h3 style="margin-top:24px">Change password</h3>
  <form id="pwf" style="max-width:340px"><label class="f" for="pwc">Current password</label><input type="password" id="pwc" autocomplete="current-password" required style="width:100%">
  <label class="f" for="pwn">New password</label><input type="password" id="pwn" autocomplete="new-password" required minlength="8" style="width:100%"><p class="note">At least 8 characters. This logs you out on every other device.</p>
  <button class="btn" type="submit" style="margin-top:8px">Change password</button></form></div></div>`;
}

/* ---------- Render & routing ---------- */
const VIEWS = { calendar: vCal, leads: vLeads, team: vTeam, website: vWeb, comments: vComments, compose: vComp, analytics: vAna, approvals: vAppr, connections: vConn, apps: vApps, games: vGames, tiktok: vTikTok, settings: vSet };
let seq = 0;
let lastHtml = '';
async function render(quiet) {
  side(); const my = ++seq;
  try {
    const html = await VIEWS[ui.view]();
    if (my !== seq) return;
    if (quiet && html === lastHtml) return; // nothing changed: leave the page as it is
    lastHtml = html;
    const one = ui.brand !== 'all' && !['calendar', 'settings'].includes(ui.view) && BRANDS.some(b => b.id === ui.brand) ? B(ui.brand) : null;
    $('#main').innerHTML = (one ? `<div class="only">${sw(one.color)}Showing only <b>${esc(one.name)}</b><button class="link" data-act="brand" data-id="all">Show all clients</button></div>` : '') + html;
    if (ro) { ro.disconnect(); ro = null; }
    if (ui.view === 'analytics' && $('#chart')) { const s = $('#chart'), data = ANA.series; ro = new ResizeObserver(() => drawChart(s, data)); ro.observe($('#chartbox')); }
    side();
  } catch (e) { if (my === seq) { $('#main').innerHTML = `<div class="empty">${esc(e.message)} <button class="link" data-act="retry">Try again</button></div>`; } }
}
function route() {
  const h = location.hash.slice(1);
  ui.view = VIEWS[h] && (h !== 'compose' || aiOn()) ? h : 'calendar';
  if (ui.view !== 'settings') ui.newKey = null; // a new key is only shown once
  if (ui.view !== 'games') ui.game = null;
  closeD(); closeWeb(); render(); refreshApprovalCount(); window.scrollTo(0, 0);
}
addEventListener('hashchange', () => { if (ME) route(); });

/* Auto update: every 30 seconds (and when you come back to the tab) the page fetches the latest posts,
   videos, comments and approvals, and redraws only if something changed. It waits while you're editing. */
const AUTO_VIEWS = ['leads', 'website', 'calendar', 'comments', 'approvals', 'connections', 'analytics', 'games'];
let autoBusy = false;
async function autoRefresh() {
  if (!ME || autoBusy || document.hidden || ui.d || ui.panel || dragId) return;
  const f = document.activeElement;
  if (f && f.matches('input, textarea, select') && $('#main').contains(f)) return;
  if ([...document.querySelectorAll('.rep textarea')].some(t => t.value.trim() !== t.defaultValue.trim())) return; // a reply is half written
  autoBusy = true;
  try {
    if (ui.view !== 'connections') { ACCOUNTS = await api('GET', '/api/accounts'); }
    if ($('#webpop').open) await loadWeb(true);
    else if (AUTO_VIEWS.includes(ui.view)) await render(true);
    await refreshApprovalCount(); await refreshLeadCount();
  } catch { /* offline for a moment; try again next time */ } finally { autoBusy = false; }
}
setInterval(autoRefresh, 30_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) autoRefresh(); });
const go = v => { if (location.hash.slice(1) === v) route(); else location.hash = v; };
async function reloadAll() { await loadBase(); render(); refreshApprovalCount(); }

const handlers = {
  async brand(el) { ui.brand = el.dataset.id; store.set('brand', ui.brand); if (BRANDS.some(b => b.id === ui.brand)) ui.c.brandId = ui.brand; closeD(); render(); refreshApprovalCount(); },
  prev() { if (ui.cal === 'month') ui.ms = new Date(ui.ms.getFullYear(), ui.ms.getMonth() - 1, 1); else ui.ws = add(ui.ws, -7); render(); },
  next() { if (ui.cal === 'month') ui.ms = new Date(ui.ms.getFullYear(), ui.ms.getMonth() + 1, 1); else ui.ws = add(ui.ws, 7); render(); },
  today() { focusDate(new Date()); render(); },
  calmode(el) { ui.cal = el.dataset.m; store.set('cal', ui.cal); if (ui.cal === 'month') ui.ms = firstOfMonth(add(ui.ws, 3)); else if (mon(new Date()) >= mon(ui.ms) && new Date() < new Date(ui.ms.getFullYear(), ui.ms.getMonth() + 1, 1)) ui.ws = mon(new Date()); else ui.ws = mon(ui.ms); render(); },
  weekof(el) { ui.cal = 'week'; store.set('cal', 'week'); ui.ws = mon(parseYmd(el.dataset.date)); render(); },
  async syncall() {
    toast('Syncing all channels with YouTube…');
    const r = await api('POST', '/api/sync-all', {});
    ACCOUNTS = await api('GET', '/api/accounts');
    if (ui.view === 'comments') { await render(); const n = unreplied(); return toast(r.errors.length ? `Checked with problems: ${r.errors[0]}` : n ? `${n} comment${n === 1 ? '' : 's'} waiting for a reply` : 'No comments waiting. All caught up.'); }
    focusDate(r.next ? new Date(r.next) : new Date());
    if (ui.view !== 'calendar') go('calendar'); else render();
    toast(r.errors.length ? `Synced with problems: ${r.errors[0]}` : `Synced ${r.channels} channel${r.channels === 1 ? '' : 's'}: ${r.scheduled} scheduled and ${r.published} published video${r.published === 1 ? '' : 's'} on your calendar.`);
  },
  new() { newPost(); }, slot(el) { newPost(el.dataset.date, el.dataset.time); },
  async open(el) {
    let p = ui.posts.find(x => x.id === el.dataset.id);
    if (!p) { const all = await api('GET', '/api/posts?from=' + encodeURIComponent(add(new Date(), -400).toISOString())); p = all.find(x => x.id === el.dataset.id); }
    if (p) openD(fromPost(p));
  },
  close() { closeD(); },
  dtog(el) { syncD(); const ps = ui.d.platforms, i = ps.indexOf(el.dataset.p); if (i >= 0) ps.splice(i, 1); else ps.push(el.dataset.p); drawer(); },
  async dsave(el) { const s = await saveD(el.dataset.s); closeD(); focusDate(new Date(s.scheduledAt)); render(); toast(el.dataset.s === 'draft' ? 'Draft saved' : 'Scheduled for ' + fmtWhen(s.scheduledAt)); },
  async dsend() { const s = await saveD(ui.d.status === 'changes' ? 'changes' : 'draft'); const r = await api('POST', `/api/posts/${s.id}/request-approval`, {}); ui.links[s.id] = r.url; ui.d.status = 'approval'; drawer(); render(); refreshApprovalCount(); toast('Approval link ready. Copy it and send it to your client.'); },
  async dapprove() { const s = await saveD(ui.d.status); await api('POST', `/api/posts/${s.id}/approve`, {}); closeD(); render(); refreshApprovalCount(); toast('Approved and scheduled'); },
  async dpub() { const s = await saveD(ui.d.status === 'draft' ? 'scheduled' : ui.d.status); toast('Publishing…'); const r = await api('POST', `/api/posts/${s.id}/publish-now`, {}); ui.d = fromPost(r); drawer(); $('#drawer').scrollTop = 0; render(); toast(r.status === 'published' ? 'Published' : r.status === 'partial' ? 'Published to some platforms. See the details.' : 'Couldn\'t publish. See the details.'); },
  ddup() { syncD(); const d = ui.d, date = d.date < ymd(new Date()) ? ymd(add(new Date(), 1)) : d.date; openD({ ...d, id: null, status: 'draft', note: '', targets: [], demo: false, youtube: null, date }); toast('Copy ready to edit'); },
  async ddel() {
    const d = ui.d; await api('DELETE', '/api/posts/' + d.id); closeD(); render();
    toast('Post deleted', async () => { try { await api('POST', '/api/posts', bodyOf(d, d.status === 'scheduled' ? 'scheduled' : 'draft')); render(); } catch (e) { fail(e); } });
  },
  dai() { syncD(); ui.c.src = ui.d.text; ui.c.brandId = ui.d.brandId; ui.c.plats = [...ui.d.platforms]; ui.c.out = []; closeD(); go('compose'); },
  ctog(el) { const c = ui.c, p = el.dataset.p, i = c.plats.indexOf(p); if (i >= 0) { c.plats.splice(i, 1); c.out = c.out.filter(o => o.platform !== p); } else c.plats.push(p); render(); },
  async gen() {
    const c = ui.c; if (!c.src.trim()) { c.src = SAMPLE_SRC; }
    if (!c.plats.length) return toast('Pick at least one platform');
    c.busy = true; c.warning = ''; render();
    try {
      const r = await api('POST', '/api/ai/drafts', { source: c.src, platforms: c.plats, tone: c.tone, brandId: c.brandId });
      c.out = r.drafts.map((d, i) => ({ ...d, ...slotFor(d.platform, i), v: 0 })); c.engine = r.engine; c.warning = r.warning || '';
    } finally { c.busy = false; if (ui.view === 'compose') render(); }
  },
  async regen(el) { const o = ui.c.out[+el.dataset.i]; o.v++; const r = await api('POST', '/api/ai/variant', { source: ui.c.src, platform: o.platform, tone: ui.c.tone, variant: o.v, brandId: ui.c.brandId }); o.text = r.text; render(); },
  crem(el) { const o = ui.c.out.splice(+el.dataset.i, 1)[0]; ui.c.plats = ui.c.plats.filter(p => p !== o.platform); render(); },
  schedall() { return pushOuts('scheduled'); }, sendall() { return pushOuts('approval'); },
  async webopen(el) { ui.webSite = el && el.dataset.site || 'agency'; $('#webh').textContent = webSite().name + ' website'; $('#webgo').href = webSite().url; $('#webgo').textContent = 'Enter ' + webSite().name + ' →'; $('#webbody').innerHTML = webHtml = '<p class="sub">Loading…</p>'; $('#webpop').showModal(); $('#webpop').scrollTop = 0; await loadWeb(); },
  webclose() { closeWeb(); }, webretry() { return loadWeb(); },
  range(el) { ui.range = +el.dataset.r; return $('#webpop').open ? loadWeb() : render(); }, explain() { ui.explain = true; toast('Asking Claude…'); render(); },
  apsel(el) { ui.ap = el.dataset.id; render(); },
  async approve(el) { await api('POST', `/api/posts/${el.dataset.id}/approve`, {}); ui.ap = null; render(); refreshApprovalCount(); toast('Approved and scheduled'); },
  async newlink(el) { const r = await api('POST', `/api/posts/${el.dataset.id}/request-approval`, {}); ui.links[el.dataset.id] = r.url; render(); toast('New link created. Older links for this post no longer work.'); },
  async copy(el) { const u = el.dataset.url; try { await navigator.clipboard.writeText(u); toast('Link copied'); } catch { toast('Copy blocked by the browser. Select the link and copy it.'); } },
  async sync(el) { const ac = ACCOUNTS.find(x => x.id === el.dataset.id), nm = PL[ac?.platform]?.name || 'the network', what = ac?.platform === 'yt' || ac?.platform === 'tt' ? 'video' : 'post'; toast(`Syncing from ${nm}…`); const r = await api('POST', `/api/accounts/${el.dataset.id}/sync`, {}); await reloadAll(); toast(r.warning ? `Synced (${r.found}). ${r.warning}` : `Synced: ${r.found} recent ${what}${r.found === 1 ? '' : 's'} checked. See the Calendar.`); },
  addnet(el) { openPanel(addNetHtml(B(el.dataset.id))); },
  async setup(el) { await openSetup(el.dataset.p, el.dataset.b); },
  async copy(el) { try { await navigator.clipboard.writeText(el.dataset.t); toast('Copied'); } catch { const r = document.createRange(); r.selectNodeContents($('#redir')); getSelection().removeAllRanges(); getSelection().addRange(r); toast('Selected: press Ctrl+C to copy'); } },
  async cdone(el) {
    await api('POST', `/api/accounts/${encodeURIComponent(el.dataset.acct)}/comments/${encodeURIComponent(el.dataset.cid)}/done`, {});
    ACCOUNTS = await api('GET', '/api/accounts'); await render(); toast('Marked done');
  },
  async comments(el) {
    const id = el.dataset.id, r = await api('GET', `/api/accounts/${id}/comments`);
    openPanel(commentsHtml(r));
    if (r.comments.some(c => c.isNew)) { await api('POST', `/api/accounts/${id}/comments/seen`, {}); const a = ACCOUNTS.find(x => x.id === id); if (a) a.new_comments = 0; side(); if (ui.view === 'connections') render(); }
  },
  async disconnect(el) { await api('DELETE', '/api/accounts/' + el.dataset.id); await reloadAll(); toast('Account disconnected'); },
  async demo() { await api('POST', '/api/demo', {}); ui.brand = 'all'; store.set('brand', 'all'); await reloadAll(); toast('Sample data loaded'); },
  async undemo() { await api('DELETE', '/api/demo'); await reloadAll(); toast('Sample data removed'); },
  async alerttest(el) {
    el.disabled = true; el.textContent = 'Sending…';
    try { const r = await api('POST', '/api/leads/alerts/test', {}); toast('Test email sent to ' + r.to + '. Check your inbox (and spam).'); }
    catch (err) { fail(err); }
    finally { el.disabled = false; el.textContent = 'Send a test email'; }
  },
  async dclipx() { syncD(); resetClip(); ui.dropClip = !!(ui.d && ui.d.clip); drawer(); },
  async dphotox() { syncD(); if (ui.photoUrl) URL.revokeObjectURL(ui.photoUrl); ui.photo = null; ui.photoUrl = null; ui.dropPhoto = !!(ui.d && ui.d.image); drawer(); },
  async keydel(el) { if (!confirm('Remove this key? Anything using it stops working straight away.')) return; await api('DELETE', '/api/keys/' + encodeURIComponent(el.dataset.id)); ui.newKey = null; await render(); toast('Key removed'); },
  async logout() { await api('POST', '/api/auth/logout', {}); ME = null; location.replace('/login'); },
  gopen(el) { ui.game = el.dataset.id; render(); window.scrollTo(0, 0); },
  gback() { ui.game = null; render(); },
  ttpick(el) { ui.tt = el.dataset.id; render(); },
  async ttrename(el) { const v = prompt('Name for this invite (the creator\'s name or @username):', el.dataset.label || ''); if (v === null) return; await api('PATCH', `/api/tiktok/invites/${el.dataset.code}`, { label: v }); render(); },
  async ttdelinv(el) { if (!confirm('Remove this invite link? Nobody has opened it yet.')) return; await api('DELETE', `/api/tiktok/invites/${el.dataset.code}`); toast('Invite link removed'); render(); },
  async okmake() { const theme = document.getElementById('okt').value, buyer = document.getElementById('okb').value.trim(); const r = await api('POST', '/api/overlays/keys', { theme, buyer }); try { await navigator.clipboard.writeText(r.code); } catch { } toast('Key ' + r.code + ' made and copied'); render(); },
  async mcrevoke(el) { if (!confirm(`Remove ${el.dataset.n} from the Multi-chat beta? Their code stops working for TikTok.`)) return; await api('POST', `/api/mc-testers/${encodeURIComponent(el.dataset.id)}/revoke`, {}); toast('Removed'); render(); },
  async btaccept(el) { const r = await api('POST', `/api/beta-testers/${encodeURIComponent(el.dataset.id)}/accept`, {}); if (r.grant) { try { await navigator.clipboard.writeText(r.grant); } catch { } toast('Let in: ' + r.grant + (r.grant.startsWith('HQ-') ? ' (key copied, send it to them)' : '')); } else toast('Let in'); render(); },
  async btrevoke(el) { if (!confirm(`Remove ${el.dataset.n} from the beta? Games access ends and overlay keys stop working.`)) return; await api('POST', `/api/beta-testers/${encodeURIComponent(el.dataset.id)}/revoke`, {}); toast('Removed'); render(); },
  async btsheetcopy() { try { await navigator.clipboard.writeText(document.getElementById('sheetScript').textContent); toast('Script copied'); } catch { toast('Select the script and copy it'); } },
  async btsheetsave() { const url = document.getElementById('sheetUrl').value.trim(); const r = await api('POST', '/api/beta-testers/sheet', { url }); toast(r.ok ? (url ? 'Sent to your Google Sheet' : 'Saved') : (r.error || 'That didn\'t work')); render(); },
  async btsheetsync() { const r = await api('POST', '/api/beta-testers/sheet/sync', {}); toast(r.ok ? 'Sent to your Google Sheet' : (r.error || 'That didn\'t work')); render(); },
  async btsheetoff() { if (!confirm('Stop sending testers to the Google Sheet? The sheet keeps what it has.')) return; await api('POST', '/api/beta-testers/sheet', { url: '' }); toast('Disconnected'); render(); },
  async btdone(el) { await api('POST', `/api/beta-testers/checkins/${encodeURIComponent(el.dataset.id)}/${el.dataset.day}/done`, {}); toast('Marked as sent'); render(); },
  async mcaccept(el) { const r = await api('POST', `/api/mc-testers/${encodeURIComponent(el.dataset.id)}/accept`, {}); try { await navigator.clipboard.writeText(r.code); } catch { } toast('Let in: code ' + r.code + ' copied. Send it to them.'); render(); },
  async okrevoke(el) { if (!confirm(`Cancel key ${el.dataset.code}? Links using it go back to Basic.`)) return; await api('POST', `/api/overlays/keys/${encodeURIComponent(el.dataset.code)}/revoke`, {}); toast('Key cancelled'); render(); },
  async ttoverlays(el) { if (!confirm(`Give @${el.dataset.u} 30 more days of the Overlays plan?`)) return; const r = await api('POST', `/api/tiktok/streamers/${encodeURIComponent(el.dataset.u)}/overlays`, { days: 30 }); toast('Overlays until ' + new Date(r.overlays_until).toLocaleDateString()); render(); },
  async ttextend(el) { if (!confirm(`Give @${el.dataset.u} 30 more days of the games?`)) return; const r = await api('POST', `/api/tiktok/streamers/${encodeURIComponent(el.dataset.u)}/extend`, { days: 30 }); toast('Extended until ' + new Date(r.expires).toLocaleDateString()); render(); },
  async ttcopy(el) { try { await navigator.clipboard.writeText(el.dataset.t); toast('Link copied'); } catch { toast('Copy blocked by the browser. Select the link and copy it.'); } },
  async gdel(el) { if (!confirm('Delete this game breakdown?')) return; await api('DELETE', '/api/games/' + encodeURIComponent(el.dataset.id)); await render(); toast('Deleted'); },
  async gretry(el) { await api('POST', '/api/games/' + encodeURIComponent(el.dataset.id) + '/retry', {}); await render(); toast('Back in the queue. Claude picks it up at the next daily run (around 19:17 UTC).'); },
  async gcopy(el) { const t = ui.gameDoc?.[el.dataset.w] || ''; try { await navigator.clipboard.writeText(t); toast(el.dataset.w === 'roblox' ? 'Roblox prompt copied' : el.dataset.w === 'prompt' ? 'Build prompt copied' : 'Breakdown copied'); } catch { toast('Copy blocked by the browser. Select the text and copy it.'); } },
  async groblox() {
    // 1) Start the project in Roblox Studio: the linked place (roblox-studio: link, edit mode), or a new starter place file to open.
    // 2) Then open the Claude desktop app with the Roblox prompt filled in (claude:// link). The prompt is copied too.
    const g = ui.gameDoc; if (!g?.roblox) return;
    try { await navigator.clipboard.writeText(g.roblox); } catch { }
    if (g.place) {
      location.href = `roblox-studio:1+launchmode:edit+task:EditPlace+placeId:${g.place.placeId}+universeId:${g.place.universeId}`;
      toast('Opening your project in Roblox Studio… Claude opens next.');
    } else {
      const a = document.createElement('a'); a.href = '/api/games/' + encodeURIComponent(g.id) + '/starter.rbxlx'; a.download = placeName(g.title);
      document.body.append(a); a.click(); a.remove();
      toast('Project file downloaded. Click it in your browser\'s downloads list to open it in Roblox Studio. Claude opens next.');
    }
    setTimeout(() => handlers.gclaude(), 3000);
  },
  async gclaude() { const t = ui.gameDoc?.roblox || ''; if (!t) return; try { await navigator.clipboard.writeText(t); } catch { } toast('Opening Claude… The prompt is also copied: paste it with Ctrl+V if Claude opens empty.'); location.href = 'claude://claude.ai/new?q=' + encodeURIComponent(t.slice(0, 13500)); },
  async gplace(el) {
    const id = ui.gameDoc?.id; if (!id) return;
    if (el.dataset.clear && !confirm('Unlink this Roblox project? Push will make a new project file instead.')) return;
    const link = el.dataset.clear ? '' : (document.getElementById('gplace')?.value || '').trim();
    if (!el.dataset.clear && !link) { toast('Paste your game\'s Roblox link first.'); return; }
    const r = await api('PUT', '/api/games/' + encodeURIComponent(id) + '/roblox', { link });
    await render(); toast(r.place ? 'Project linked. Push now opens it in Roblox Studio.' : 'Project unlinked');
  },
  gdl() { const g = ui.gameDoc; if (!g) return; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([g.report], { type: 'text/markdown' })); a.download = (g.title || 'game').replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '') + '-breakdown.md'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); },
  retry() { render(); },
  teamleads(el) { ui.brief = null; ui.leadTab = el.dataset.t; store.set('leadTab', ui.leadTab); go('leads'); },
  async replies(el) {
    toast(el.dataset.cid ? 'Writing a reply…' : 'Writing replies…');
    const r = await api('POST', '/api/team/replies', el.dataset.cid ? { accountId: el.dataset.acct, commentId: el.dataset.cid } : {});
    if (ui.view === 'team') go('comments'); else await render();
    toast(r.written ? `${r.written} repl${r.written === 1 ? 'y' : 'ies'} ready to check${r.left ? `, ${r.left} left for you` : ''}` : r.left ? 'Left for you: this needs a person' : 'Nothing new to reply to');
  },
  brief(el) { return makeBrief(el.dataset.lead ? { leadId: el.dataset.lead } : { prospectId: el.dataset.prospect }); },
  briefopen(el) { ui.brief = el.dataset.id; window.scrollTo(0, 0); return render(); }, briefback() { ui.brief = null; return render(); },
  async briefdel(el) { if (!confirm('Delete this brief?')) return; await api('DELETE', '/api/briefs/' + encodeURIComponent(el.dataset.id)); await render(); toast('Brief deleted'); },
  async briefcopy() { await navigator.clipboard.writeText(briefText(ui.briefData)); toast('Copied. Paste it in WhatsApp or an email.'); }, briefprint() { window.print(); },
  ltab(el) { ui.brief = null; ui.leadTab = el.dataset.t; store.set('leadTab', ui.leadTab); render(); },
  pfilter(el) { ui.ff = el.dataset.f; render(); },
  async pcheck() { toast('Checking 2 websites…'); const r = await api('POST', '/api/prospects/check', {}); await render(); toast(r.checked ? 'Checked ' + r.checked : 'Nothing waiting'); },
  async pset(el) { await api('PATCH', '/api/prospects/' + encodeURIComponent(el.dataset.id), { status: el.dataset.s }); await render(); toast(el.dataset.s === 'skipped' ? 'Skipped' : el.dataset.s === 'new' ? 'It will be checked again in a few minutes' : 'Moved back to Ready'); },
  async psend(el) {
    const id = el.dataset.id, subject = $('#ps-' + id).value.trim(), body = $('#pb-' + id).value.trim(), to = el.textContent.replace(/^Send to /, '');
    if (!confirm('Send this email to ' + to + ' from your Gmail?')) return;
    el.textContent = 'Sending…';
    const r = await api('POST', '/api/prospects/' + encodeURIComponent(id) + '/send', { subject, body });
    await render(); toast('Sent to ' + to + '. ' + r.sentToday + ' sent today.');
  },
};
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]'); if (!el || el.disabled) return;
  const h = handlers[el.dataset.act]; if (!h) return;
  if (el.tagName === 'A' && el.dataset.act === 'close') { closeD(); return; }
  e.preventDefault();
  const btn = el.tagName === 'BUTTON' ? el : null; if (btn) btn.disabled = true;
  try { await h(el); } catch (err) { fail(err); } finally { if (btn && btn.isConnected) btn.disabled = false; }
});
$('#webpop').addEventListener('click', e => { if (e.target === e.currentTarget) closeWeb(); }); // a click outside the pop-up
document.addEventListener('keydown', e => { if (e.key === 'Escape' && (ui.d || ui.panel)) closeD(); if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role=button]')) { e.preventDefault(); e.target.click(); } });
document.addEventListener('input', e => {
  const t = e.target, ds = t.dataset;
  if (t.id === 'q') { ui.q = t.value; $('#grid').innerHTML = grid(); }
  else if (t.id === 'src') ui.c.src = t.value;
  else if (ds.o !== undefined) { const o = ui.c.out[+ds.o]; o.text = t.value; const n = [...o.text].length, l = PL[o.platform].limit, c = $('#oc-' + ds.o); c.textContent = n + ' / ' + l + (n > l ? ' · over the limit' : ''); c.classList.toggle('bad', n > l); }
  else if (ds.od !== undefined) ui.c.out[+ds.od].date = t.value;
  else if (ds.ot !== undefined) ui.c.out[+ds.ot].time = t.value;
  else if (t.id === 'dtext' && ui.d) { ui.d.text = t.value; const cl = countLine(ui.d), c = $('#dcnt'); c.className = cl.cls; c.textContent = cl.txt; $('#dprev').textContent = t.value; }
});
document.addEventListener('change', async e => {
  if (ui.d && (e.target.name === 'ttmode' || ['ttdis', 'ttyb', 'ttbc', 'ttpriv'].includes(e.target.id))) { syncD(); drawer(); return; }
  const t = e.target;
  if (t.dataset && t.dataset.act === 'ttgame') { try { await api('PATCH', '/api/tiktok/invites/' + t.dataset.code, { game: t.value || null }); toast(t.value ? 'This invite now unlocks ' + t.options[t.selectedIndex].text + ' only' : 'This invite now unlocks all games'); } catch (err) { fail(err); } return; }
  if (t.id === 'tone') ui.c.tone = t.value;
  if (t.id === 'cbrand') { ui.c.brandId = t.value; render(); }
  if (t.id === 'dbrand' && ui.d) { syncD(); drawer(); }
  if (t.id === 'dclip' && ui.d) { const f = t.files[0]; if (f) { if (!/^video\/(mp4|quicktime)$/.test(f.type)) { toast('Use an MP4 or MOV video.'); t.value = ''; return; } if (f.size > 8 * 1048576) { toast('That video is too big. Use one under 8 MB.'); t.value = ''; return; } syncD(); resetClip(); ui.clip = f; ui.clipUrl = URL.createObjectURL(f); drawer(); } }
  if (t.id === 'dphoto' && ui.d) { const f = t.files[0]; if (f) { if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { toast('Use a JPG, PNG or WebP photo.'); t.value = ''; return; } syncD(); resetPhoto(); ui.photo = f; ui.photoUrl = URL.createObjectURL(f); drawer(); } }
  if (t.id === 'dvid' && ui.d) { ui.video = t.files[0] || null; const n = $('#dvidn'); if (n && ui.video) n.textContent = `Ready to upload: ${ui.video.name} (${(ui.video.size / 1048576).toFixed(1)} MB). It uploads when you save.`; }
  if (t.classList.contains('bcol')) { try { await api('PATCH', '/api/brands/' + encodeURIComponent(t.dataset.id), { color: t.value }); await loadBase(); side(); toast('Colour saved'); } catch (err) { fail(err); } }
  if (t.classList.contains('pst')) { try { await api('PATCH', '/api/prospects/' + encodeURIComponent(t.dataset.id), { status: t.value }); await render(); } catch (err) { fail(err); } }
  if (t.classList.contains('pedit')) { try { await api('PATCH', '/api/prospects/' + encodeURIComponent(t.dataset.id), { [t.dataset.f]: t.value }); } catch (err) { fail(err); } }
  if (['ftown', 'fkind', 'frad'].includes(t.id)) store.set(t.id, t.id === 'frad' ? +t.value : t.value);
  if (t.classList.contains('lst')) { try { await api('PATCH', '/api/leads/' + encodeURIComponent(t.dataset.id), { status: t.value }); await render(); } catch (err) { fail(err); } }
  if (t.id === 'cauto') { try { await api('PUT', '/api/team/notes', { role: 'comments_auto', notes: t.checked ? '1' : '' }); toast(t.checked ? 'It now drafts replies by itself' : 'It waits until you ask'); } catch (err) { t.checked = !t.checked; fail(err); } return; }
  if (t.classList.contains('tnote')) { try { await api('PUT', '/api/team/notes', { role: t.dataset.role, notes: t.value }); toast('Rules saved'); } catch (err) { fail(err); } return; }
  if (t.id === 'wa') { saveAbout(t); return; }
  if (t.id === 'wb') { ui.tb = t.value; await saveAbout($('#wa')); render(); return; }
  if (t.id === 'aitog') { try { await api('PATCH', '/api/settings', { aiEnabled: t.checked }); ME.workspace.aiEnabled = t.checked; side(); toast(t.checked ? 'AI features on' : 'AI features off. Everything else works the same.'); } catch (err) { t.checked = !t.checked; fail(err); } }
});
document.addEventListener('submit', async e => {
  const f = e.target; e.preventDefault();
  try {
    if (f.id === 'addb' || f.id === 'firstbrand') {
      const inp = f.id === 'addb' ? $('#nb') : $('#fbn'), name = inp.value.trim(); if (!name) return;
      const r = await api('POST', '/api/brands', { name }); inp.value = ''; ui.brand = r.id; store.set('brand', r.id); ui.c.brandId = r.id;
      await reloadAll(); toast(name + ' added. Still $29/month.');
    } else if (f.id === 'pickf') {
      const ids = [...f.querySelectorAll('input[name=id]:checked')].map(i => i.value);
      if (!ids.length) return toast('Tick at least one.');
      const r = await api('POST', '/api/oauth/pending/' + encodeURIComponent(f.dataset.token), { ids });
      closeD(); await reloadAll(); toast('Connected ' + r.connected.join(', '));
    } else if (f.classList.contains('rep')) {
      const btn = f.querySelector('button[type=submit]'), text = f.text.value.trim(); if (!text) return;
      btn.disabled = true; btn.textContent = 'Sending…';
      try { await api('POST', `/api/accounts/${encodeURIComponent(f.dataset.acct)}/comments/${encodeURIComponent(f.dataset.cid)}/reply`, { text }); f.text.value = ''; ACCOUNTS = await api('GET', '/api/accounts'); await render(); toast('Reply posted on YouTube'); }
      finally { if (btn.isConnected) { btn.disabled = false; btn.textContent = 'Reply'; } }
    } else if (f.id === 'writerf') {
      const btn = f.querySelector('[type=submit]'), brandId = $('#wb').value, count = +$('#wn').value; btn.disabled = true; btn.textContent = 'Writing…'; store.set('wp', $('#wp').value);
      try {
        await saveAbout($('#wa'));
        const r = await api('POST', '/api/team/content', { brandId, topic: $('#wt').value, count, platform: $('#wp').value });
        ui.tb = brandId; await render(); toast(`${r.written} draft${r.written === 1 ? '' : 's'} ready${r.written < r.asked ? `. ${r.asked - r.written} weren't good enough to keep` : ''}`);
      } finally { if (btn.isConnected) { btn.disabled = false; btn.textContent = 'Write drafts'; } }
    } else if (f.id === 'brieff') {
      const selling = $('#bfs').value.trim(), btn = f.querySelector('[type=submit]'); store.set('selling', selling); btn.disabled = true;
      try { await makeBrief({ name: $('#bfn').value.trim(), website: $('#bfw').value.trim(), selling }); } finally { btn.disabled = false; }
    } else if (f.id === 'findf') {
      const btn = f.querySelector('button[type=submit]'), town = $('#ftown').value, kindSel = $('#fkind');
      btn.disabled = true; btn.textContent = 'Searching…';
      try {
        const r = await api('POST', '/api/prospects/find', { town, kind: kindSel.value, radius: +$('#frad').value });
        ui.ff = 'ready'; await render();
        const what = kindSel.selectedOptions[0].textContent.toLowerCase();
        toast(r.added ? `Found ${r.added} new ${what} near ${town}. Their websites are being checked now.` : r.found ? `No new ones: the ${r.found} ${what} near ${town} with a website or email are already in your list.` : `No ${what} with a website or email near ${town} on OpenStreetMap. Try a bigger distance or another town.`);
      } finally { if (btn.isConnected) { btn.disabled = false; btn.textContent = 'Find businesses'; } }
    } else if (f.id === 'gplacef') {
      await handlers.gplace({ dataset: {} });
    } else if (f.id === 'ttf') {
      const btn = f.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Checking…';
      try { const r = await api('PUT', '/api/tiktok/settings', { username: $('#ttu').value, eulerKey: $('#ttk').value || undefined }); await render(); toast(r.hasKey ? `Ready: the games will connect to @${r.username}` : 'Saved. Add your Euler Stream key to connect.'); }
      finally { if (btn.isConnected) { btn.disabled = false; btn.textContent = 'Save'; } }
    } else if (f.id === 'ttinvf') {
      const r = await api('POST', '/api/tiktok/invites', { label: $('#ttinvn').value, game: $('#ttinvg').value || undefined, max_uses: Number($('#ttinvm').value) || 1 }); const u = location.origin + '/tiktok-games?invite=' + r.code;
      try { await navigator.clipboard.writeText(u); toast('Invite link made and copied'); } catch { toast('Invite link made'); }
      await render();
    } else if (f.id === 'gamef') {
      const btn = f.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Starting…';
      try { const r = await api('POST', '/api/games', { url: $('#gurl').value, note: $('#gnote').value }); f.reset(); await render(); toast('Added to the queue. Claude picks it up at the next daily run (around 19:17 UTC).'); }
      finally { if (btn.isConnected) { btn.disabled = false; btn.textContent = "Add to Claude's queue"; } }
    } else if (f.id === 'keyf') {
      const r = await api('POST', '/api/keys', { name: $('#keyn').value }); ui.newKey = r.key; await render(); toast('Key created. Copy it now.');
    } else if (f.id === 'pwf') {
      await api('POST', '/api/account/password', { current: $('#pwc').value, next: $('#pwn').value }); f.reset(); toast('Password changed');
    } else if (f.id === 'wsf') {
      await api('PATCH', '/api/settings', { workspaceName: $('#wsn').value }); ME.workspace.name = $('#wsn').value.trim(); side(); toast('Saved');
    } else if (f.dataset.connect) {
      const btn = f.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Checking…';
      try { const r = await api('POST', '/api/accounts', { brandId: f.dataset.connect, platform: f.dataset.p, handle: f.handle.value, secret: f.secret.value }); await reloadAll(); toast('Connected @' + r.handle); }
      finally { if (btn.isConnected) { btn.disabled = false; btn.textContent = 'Connect'; } }
    }
  } catch (err) { fail(err); }
});
let dragId = null;
document.addEventListener('dragstart', e => { const c = e.target.closest && e.target.closest('.pc'); if (!c) return; dragId = c.dataset.id; try { e.dataTransfer.setData('text/plain', dragId); e.dataTransfer.effectAllowed = 'move'; } catch { } });
document.addEventListener('dragover', e => { const d = e.target.closest && e.target.closest('.day'); if (!d || !dragId) return; e.preventDefault(); document.querySelectorAll('.day.over').forEach(x => x !== d && x.classList.remove('over')); d.classList.add('over'); });
document.addEventListener('dragend', () => { dragId = null; document.querySelectorAll('.day.over').forEach(x => x.classList.remove('over')); });
document.addEventListener('drop', async e => {
  const d = e.target.closest && e.target.closest('.day'); if (!d || !dragId) return; e.preventDefault();
  const p = ui.posts.find(x => x.id === dragId); dragId = null; document.querySelectorAll('.day.over').forEach(x => x.classList.remove('over'));
  if (!p) return;
  const nd = d.dataset.date, old = new Date(p.scheduledAt), when = new Date(nd + 'T' + hm(old));
  if (ymd(old) === nd) return;
  if (when < new Date()) return toast('Pick a time in the future');
  try {
    await api('PATCH', '/api/posts/' + p.id, { scheduledAt: when.toISOString() }); render();
    toast('Moved to ' + fmtWhen(when.toISOString()), async () => { try { await api('PATCH', '/api/posts/' + p.id, { scheduledAt: old.toISOString() }); render(); } catch (err) { fail(err); } });
  } catch (err) { fail(err); }
});
boot();
}
