// Goal Rush LIVE: an interactive football race for TikTok LIVE.
// Viewers join one of four teams by commenting 1-4, then push their team's ball up the pitch with
// comments, likes, follows, shares and gifts. A ball that reaches the net is a goal; first to N goals wins the round.
(() => {
'use strict';

// ---------------- settings (override with URL params, e.g. ?goals=5&sim=1) ----------------
const Q = (() => {
  const q = new URLSearchParams(location.search);
  // A hosted copy (window.TIKTOK_HOSTED, set by export-hosted.mjs) plays a demo with a bot crowd unless ?bridge= is given
  if (window.TIKTOK_HOSTED && !q.has('bridge') && !q.has('tiktok') && !q.has('sim')) { q.set('sim', '1'); q.set('auto', '1'); }
  return q;
})();
// ?bridge=localhost:8080 links this page to a bridge server at another address (a hosted copy linking to your own computer)
const BRIDGE = Q.get('bridge');
const WS_URL = BRIDGE ? (/^wss?:\/\//.test(BRIDGE) ? BRIDGE : 'ws://' + BRIDGE).replace(/\/(ws)?$/, '') + '/ws' : (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
// ?tiktok=yourname connects through the HQ app and Euler Stream instead (shared/tiktok-cloud.js)
const CLOUD = Q.get('tiktok');
const USE_BRIDGE = !CLOUD && !!BRIDGE || (!window.TIKTOK_HOSTED && /^https?:$/.test(location.protocol));
const CFG = {
  goalsToWin: +Q.get('goals') || 3,
  sim: Q.has('sim'),
  pts: {                // how far (in % of the pitch) each action pushes the ball
    comment: 1.5,       // any comment from a team member (once per 2 s per viewer)
    like: 0.35,         // per like tap
    follow: 10,
    share: 8,
    diamond: 3,         // per coin value of a gift
  },
  powerShot: 30,        // a gift worth this many coins or more = POWER SHOT banner
  superStrike: 100,     // this many coins or more = instant goal
  commentCooldown: 2000,
  winScreenMs: 9000,
};

const TEAMS = [
  { key: '1', words: ['1', 'red', 'lions', 'lion'],     name: 'RED LIONS',    c: '#ef4444', d: '#7f1d1d', emoji: '🦁' },
  { key: '2', words: ['2', 'blue', 'sharks', 'shark'],  name: 'BLUE SHARKS',  c: '#3b82f6', d: '#1e3a8a', emoji: '🦈' },
  { key: '3', words: ['3', 'green', 'vipers', 'viper'], name: 'GREEN VIPERS', c: '#22c55e', d: '#14532d', emoji: '🐍' },
  { key: '4', words: ['4', 'gold', 'eagles', 'eagle'],  name: 'GOLD EAGLES',  c: '#f59e0b', d: '#78350f', emoji: '🦅' },
];

// ---------------- canvas ----------------
const cv = document.getElementById('c');
const g = cv.getContext('2d');
const W = 1080, H = 1920;
const FONT = 'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';

// ---------------- state ----------------
const S = {
  round: 1,
  teams: TEAMS.map(t => ({ ...t, pos: 0, shown: 0, score: 0, members: 0, kicker: null, kickT: 0, shake: 0 })),
  players: new Map(),   // id -> {id,name,avatar,team,pts,lastComment}
  feed: [],             // recent events
  banners: [],          // big center messages
  particles: [],
  winner: null, winT: 0,
  viewers: 0, connected: false, username: null, mode: 'offline',
  totalLikes: 0,
};

// ---------------- avatars ----------------
const imgCache = new Map();
function avatarImg(url) {
  if (!url) return null;
  if (!imgCache.has(url)) {
    const im = new Image();
    im.referrerPolicy = 'no-referrer';
    im.src = url;
    imgCache.set(url, im);
  }
  const im = imgCache.get(url);
  return im.complete && im.naturalWidth ? im : null;
}
function drawAvatar(p, x, y, r, ring) {
  g.save();
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.closePath();
  const im = p && avatarImg(p.avatar);
  if (im) { g.clip(); g.drawImage(im, x - r, y - r, r * 2, r * 2); }
  else {
    g.fillStyle = ring || '#475569'; g.fill();
    g.fillStyle = '#fff'; g.font = `800 ${r}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(((p && p.name) || '?').trim().charAt(0).toUpperCase() || '?', x, y + 2);
  }
  g.restore();
  if (ring) { g.lineWidth = Math.max(3, r / 7); g.strokeStyle = ring; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke(); }
}

// ---------------- sound (tiny synth, no files) ----------------
let actx = null;
function beep(freq, dur, type = 'square', vol = 0.06, when = 0) {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const t = actx.currentTime + when;
    const o = actx.createOscillator(), v = actx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(v).connect(actx.destination); o.start(t); o.stop(t + dur);
  } catch {}
}
const sfx = {
  goal() { [523, 659, 784, 1047].forEach((f, i) => beep(f, 0.25, 'square', 0.07, i * 0.09)); },
  power() { beep(180, 0.35, 'sawtooth', 0.08); beep(90, 0.5, 'sine', 0.1, 0.05); },
  win() { [392, 523, 659, 784, 659, 1047].forEach((f, i) => beep(f, 0.3, 'triangle', 0.09, i * 0.14)); },
  ping() { beep(880, 0.08, 'sine', 0.04); },
};
addEventListener('pointerdown', () => { try { actx = actx || new AudioContext(); actx.resume(); } catch {} });

// ---------------- game logic ----------------
function player(u) {
  let p = S.players.get(u.id);
  if (!p) { p = { id: u.id, name: u.name || 'viewer', avatar: u.avatar || '', team: -1, pts: 0, lastComment: 0 }; S.players.set(u.id, p); }
  if (u.avatar) p.avatar = u.avatar;
  if (u.name) p.name = u.name;
  return p;
}
function joinTeam(p, ti) {
  if (p.team === ti) return;
  if (p.team >= 0) S.teams[p.team].members--;
  p.team = ti; S.teams[ti].members++;
  addFeed(p, `joined ${S.teams[ti].emoji} ${S.teams[ti].name}`, S.teams[ti].c);
}
function autoTeam(p) {
  if (p.team < 0) {
    let best = 0;
    S.teams.forEach((t, i) => { if (t.members < S.teams[best].members) best = i; });
    joinTeam(p, best);
  }
  return p.team;
}
function teamFromText(text) {
  const words = String(text).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  if (!words.length) return -1;
  // "1", "join 2", "team blue", "go green!" all work, but only if the message is short (not a sentence that happens to contain "1").
  if (words.length > 3) return -1;
  for (const w of words) { const i = TEAMS.findIndex(t => t.words.includes(w)); if (i >= 0) return i; }
  return -1;
}
function push(p, amount, label) {
  if (S.winner) return;
  const ti = autoTeam(p), t = S.teams[ti];
  t.pos += amount; p.pts += amount;
  t.kicker = p; t.kickT = 1.6;
  if (amount >= 5) t.shake = 0.4;
  if (t.pos >= 100) goal(ti, p, label);
}
function goal(ti, p) {
  const t = S.teams[ti];
  t.score++; t.pos = 0; t.shown = 0;
  burst(940, laneY(ti) + 135, t.c, 60);
  if (t.score >= CFG.goalsToWin) return win(ti);
  sfx.goal(); window.HYPE && HYPE.confetti(540, 700, 110);
  banner(`GOAL!`, `${t.emoji} ${t.name}  ·  scored by ${p.name}`, t.c, 2.2, p);
}
function win(ti) {
  const t = S.teams[ti];
  S.winner = t; S.winT = CFG.winScreenMs / 1000;
  sfx.win(); window.HYPE && HYPE.celebrate();
  for (let i = 0; i < 6; i++) setTimeout(() => burst(200 + Math.random() * 680, 500 + Math.random() * 700, i % 2 ? t.c : '#fde047', 80), i * 250);
}
function newRound() {
  S.round++;
  S.winner = null;
  S.teams.forEach(t => { t.pos = 0; t.shown = 0; t.score = 0; t.kicker = null; });
  S.players.forEach(p => { p.pts = 0; });   // teams are kept so viewers don't have to re-join
  banner(`ROUND ${S.round}`, 'Comment 1, 2, 3 or 4 to pick your team!', '#fde047', 2.5);
}

const HM = () => (window.HYPE ? HYPE.mult() : 1);   // HYPE MODE doubles likes (shared/hype.js)
function handle(ev) {
  if (!ev || !ev.type) return;
  if (ev.type === 'status') { if ('connected' in ev) S.connected = ev.connected; if ('note' in ev) S.note = ev.note; if (ev.username) S.username = ev.username; return; }
  if (ev.type === 'viewers') { S.viewers = ev.count; return; }
  if (!ev.user) return;
  if (window.HYPE) HYPE.feed(ev);
  const p = player(ev.user);
  switch (ev.type) {
    case 'join': return;
    case 'comment': {
      const ti = teamFromText(ev.text);
      if (ti >= 0) { joinTeam(p, ti); sfx.ping(); return; }
      const now = performance.now();
      if (p.team >= 0 && now - p.lastComment > CFG.commentCooldown) { p.lastComment = now; push(p, CFG.pts.comment, 'comment'); }
      return;
    }
    case 'like': {
      const n = Math.min(ev.count || 1, 50) * HM();
      S.totalLikes += n;
      push(p, n * CFG.pts.like, 'likes');
      if (n >= 10) addFeed(p, `sent ${n} likes ❤️`, '#f472b6');
      return;
    }
    case 'follow':
      push(p, CFG.pts.follow, 'follow');
      addFeed(p, `followed! +${CFG.pts.follow} ➕`, '#a78bfa');
      banner('THANKS FOR THE FOLLOW', `${p.name} boosts ${S.teams[p.team].emoji} ${S.teams[p.team].name}`, '#a78bfa', 1.6, p, true);
      return;
    case 'share':
      push(p, CFG.pts.share, 'share');
      addFeed(p, `shared the LIVE ↗️ +${CFG.pts.share}`, '#38bdf8');
      return;
    case 'gift': {
      const d = ev.diamonds || 1;
      addFeed(p, `sent ${ev.count > 1 ? ev.count + '× ' : ''}${ev.gift} 🎁`, '#fde047');
      autoTeam(p);
      const t = S.teams[p.team];
      if (d >= CFG.superStrike) {
        sfx.power();
        banner('SUPER STRIKE!', `${p.name} fires ${t.emoji} ${t.name} straight into the net`, '#fde047', 2.4, p);
        push(p, Math.max(100 - t.pos, d * CFG.pts.diamond), 'gift');
      } else {
        if (d >= CFG.powerShot) { sfx.power(); banner('POWER SHOT', `${p.name} · ${ev.gift}`, t.c, 1.8, p, true); }
        push(p, d * CFG.pts.diamond, 'gift');
      }
      return;
    }
  }
}

// ---------------- effects ----------------
function addFeed(p, text, color) {
  S.feed.unshift({ p, text, color, t: 0 });
  if (S.feed.length > 6) S.feed.length = 6;
}
function banner(title, sub, color, dur, p, small) {
  if (small && S.banners.some(b => !b.small)) return;      // don't cover a goal with a follow banner
  S.banners = S.banners.filter(b => small ? !b.small : false);   // a big banner replaces everything
  S.banners.push({ title, sub, color, dur, t: 0, p, small });
}
function burst(x, y, color, n) {
  const cols = [color, '#ffffff', '#fde047'];
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = 300 + Math.random() * 700;
    S.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 300, life: 1 + Math.random(), c: cols[i % 3], r: 6 + Math.random() * 8, rot: Math.random() * 6 });
  }
}

// ---------------- drawing ----------------
const LANE_TOP = 270, LANE_H = 238, PITCH_X0 = 60, PITCH_X1 = 1020;
const laneY = i => LANE_TOP + i * LANE_H;

function rr(x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }
function text(s, x, y, size, color, weight = 800, align = 'left', base = 'alphabetic') {
  g.font = `${weight} ${size}px ${FONT}`; g.fillStyle = color; g.textAlign = align; g.textBaseline = base; g.fillText(s, x, y);
}
function fit(s, max, size, weight = 800) {
  g.font = `${weight} ${size}px ${FONT}`;
  if (g.measureText(s).width <= max) return s;
  while (s.length > 1 && g.measureText(s + '…').width > max) s = s.slice(0, -1);
  return s + '…';
}

function drawBackground(time) {
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0b1220'); bg.addColorStop(1, '#020617');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  // stadium lights
  for (const x of [120, 960]) {
    const r = g.createRadialGradient(x, 40, 0, x, 40, 520);
    r.addColorStop(0, `rgba(255,255,255,${0.10 + 0.02 * Math.sin(time * 2 + x)})`); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, W, 700);
  }
}

function drawHeader(time) {
  text('GOAL RUSH', W / 2, 110, 104, '#fff', 900, 'center');
  g.save(); g.globalAlpha = 0.9;
  rr(W / 2 - 92, 128, 184, 48, 24); g.fillStyle = '#ef4444'; g.fill();
  text('● LIVE', W / 2, 162, 30, '#fff', 900, 'center');
  g.restore();
  text(`ROUND ${S.round}  ·  FIRST TO ${CFG.goalsToWin} GOALS WINS`, W / 2, 228, 34, '#cbd5e1', 700, 'center');
  // connection + viewers
  const dot = S.connected ? '#22c55e' : S.mode === 'sim' ? '#f59e0b' : '#64748b';
  g.fillStyle = dot; g.beginPath(); g.arc(46, 46, 10, 0, 7); g.fill();
  const label = S.connected ? (S.username ? '@' + S.username : 'connected') : S.note || (S.mode === 'sim' ? 'simulator' : 'waiting for LIVE');
  text(label, 66, 56, 26, '#94a3b8', 600);
  text(`👀 ${S.viewers}   ❤️ ${S.totalLikes}`, W - 34, 56, 26, '#94a3b8', 600, 'right');
}

function drawLane(i, time, dt) {
  const t = S.teams[i], y = laneY(i);
  t.shown += (Math.min(t.pos, 100) - t.shown) * Math.min(1, dt * 8);
  const shake = t.shake > 0 ? (Math.random() - 0.5) * 14 * t.shake : 0;
  // card
  rr(30, y, W - 60, LANE_H - 18, 26); g.fillStyle = 'rgba(15,23,42,0.85)'; g.fill();
  g.lineWidth = 3; g.strokeStyle = t.c + '88'; g.stroke();
  // team label
  text(`${t.key}`, 66, y + 52, 40, t.c, 900);
  text(`${t.emoji} ${t.name}`, 110, y + 50, 36, '#fff', 900);
  text(`${t.members} fan${t.members === 1 ? '' : 's'}`, 110, y + 82, 24, '#94a3b8', 600);
  // score pips
  for (let k = 0; k < CFG.goalsToWin; k++) {
    const cx = W - 70 - (CFG.goalsToWin - 1 - k) * 44;
    g.beginPath(); g.arc(cx, y + 42, 15, 0, 7);
    g.fillStyle = k < t.score ? t.c : 'rgba(148,163,184,0.25)'; g.fill();
    if (k < t.score) text('⚽', cx, y + 51, 22, '#fff', 400, 'center');
  }
  // pitch
  const py = y + 100, ph = 100;
  g.save(); rr(PITCH_X0, py, PITCH_X1 - PITCH_X0, ph, 16); g.clip();
  for (let k = 0; k < 12; k++) { g.fillStyle = k % 2 ? '#15803d' : '#16a34a'; g.fillRect(PITCH_X0 + k * 80, py, 80, ph); }
  g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 3;
  g.beginPath(); g.moveTo((PITCH_X0 + PITCH_X1) / 2, py); g.lineTo((PITCH_X0 + PITCH_X1) / 2, py + ph); g.stroke();
  g.beginPath(); g.arc((PITCH_X0 + PITCH_X1) / 2, py + ph / 2, 30, 0, 7); g.stroke();
  // progress trail in team colour
  const bx = PITCH_X0 + 50 + (t.shown / 100) * (PITCH_X1 - PITCH_X0 - 140);
  const tr = g.createLinearGradient(PITCH_X0, 0, bx, 0);
  tr.addColorStop(0, t.c + '00'); tr.addColorStop(1, t.c + 'aa');
  g.fillStyle = tr; g.fillRect(PITCH_X0, py + ph / 2 - 10, bx - PITCH_X0, 20);
  g.restore();
  // goal net
  const gx = PITCH_X1 - 46;
  g.fillStyle = 'rgba(255,255,255,0.15)'; g.fillRect(gx, py + 12, 40, ph - 24);
  g.strokeStyle = '#fff'; g.lineWidth = 5; g.strokeRect(gx, py + 12, 40, ph - 24);
  g.lineWidth = 1; g.strokeStyle = 'rgba(255,255,255,0.5)';
  for (let k = 1; k < 4; k++) { g.beginPath(); g.moveTo(gx + k * 10, py + 12); g.lineTo(gx + k * 10, py + ph - 12); g.stroke(); }
  // kicker avatar behind the ball
  if (t.kicker && t.kickT > 0) {
    g.save(); g.globalAlpha = Math.min(1, t.kickT * 2);
    drawAvatar(t.kicker, bx - 62 + shake, py + ph / 2, 30, t.c);
    g.restore();
    t.kickT -= dt;
  }
  // HYPE MODE: the balls are on fire
  if (HM() > 1) {
    for (let k = 0; k < 7; k++) {
      const fl = (time * 9 + k * 0.37 + t.shown) % 1, fx = bx - 18 - fl * 90, fy = py + ph / 2 + Math.sin(time * 20 + k * 2) * 10 * fl;
      g.save(); g.globalAlpha = (1 - fl) * 0.85; g.fillStyle = fl < 0.35 ? '#fde047' : fl < 0.7 ? '#f97316' : '#ef4444';
      g.shadowColor = '#f97316'; g.shadowBlur = 20; g.beginPath(); g.arc(fx + shake, fy, 26 * (1 - fl * 0.6), 0, 7); g.fill(); g.restore();
    }
  }
  // ball
  const spin = time * 6 + t.shown / 6;
  g.save(); g.translate(bx + shake, py + ph / 2); g.rotate(spin);
  g.shadowColor = t.c; g.shadowBlur = 24;
  text('⚽', 0, 2, 56, '#fff', 400, 'center', 'middle');
  g.restore();
  // percent
  text(`${Math.floor(t.shown)}%`, PITCH_X1, y + 86, 24, '#cbd5e1', 700, 'right');
  if (t.shake > 0) t.shake -= dt;
}

function drawHowTo(y) {
  rr(30, y, W - 60, 300, 26); g.fillStyle = 'rgba(15,23,42,0.9)'; g.fill();
  text('HOW TO PLAY', 66, y + 54, 34, '#fde047', 900);
  const rows = [
    ['💬', 'Comment 1 2 3 4 to join a team', 'then every comment kicks'],
    ['❤️', 'Tap tap tap! Likes push your ball', `+${CFG.pts.like} per like`],
    ['➕', 'Follow', `+${CFG.pts.follow}`],
    ['↗️', 'Share the LIVE', `+${CFG.pts.share}`],
    ['🎁', 'Gifts = power shots', `${CFG.superStrike}+ coins: instant goal`],
  ];
  rows.forEach(([ic, a, b], k) => {
    const ry = y + 100 + k * 42;
    text(ic, 70, ry, 30, '#fff', 400);
    text(a, 120, ry, 28, '#f1f5f9', 700);
    text(b, W - 66, ry, 24, '#94a3b8', 600, 'right');
  });
}

function drawBottom(y) {
  // top fans
  rr(30, y, 500, 330, 26); g.fillStyle = 'rgba(15,23,42,0.9)'; g.fill();
  text('🏆 TOP FANS', 60, y + 50, 32, '#fde047', 900);
  const top = [...S.players.values()].filter(p => p.pts > 0).sort((a, b) => b.pts - a.pts).slice(0, 5);
  if (!top.length) text('Be the first on the board!', 60, y + 110, 26, '#94a3b8', 600);
  top.forEach((p, k) => {
    const ry = y + 96 + k * 48, col = p.team >= 0 ? S.teams[p.team].c : '#64748b';
    text(`${k + 1}`, 62, ry + 10, 26, '#94a3b8', 800);
    drawAvatar(p, 112, ry, 19, col);
    text(fit(p.name, 260, 26, 700), 144, ry + 10, 26, '#fff', 700);
    text(`${Math.round(p.pts)}`, 506, ry + 10, 26, col, 900, 'right');
  });
  // live feed
  rr(550, y, 500, 330, 26); g.fillStyle = 'rgba(15,23,42,0.9)'; g.fill();
  text('⚡ LIVE FEED', 580, y + 50, 32, '#fde047', 900);
  if (!S.feed.length) text('Waiting for the first fan…', 580, y + 110, 26, '#94a3b8', 600);
  S.feed.forEach((f, k) => {
    const ry = y + 96 + k * 40;
    g.save(); g.globalAlpha = Math.max(0.35, 1 - k * 0.13);
    drawAvatar(f.p, 596, ry, 16, f.color);
    text(fit(f.p.name, 140, 22, 800), 622, ry + 8, 22, f.color, 800);
    g.font = `800 22px ${FONT}`;
    const nw = g.measureText(fit(f.p.name, 140, 22, 800)).width;
    text(fit(f.text, 1030 - (630 + nw), 22, 600), 630 + nw, ry + 8, 22, '#e2e8f0', 600);
    g.restore();
  });
}

function drawBanners(dt) {
  S.banners = S.banners.filter(b => (b.t += dt) < b.dur);
  for (const b of S.banners) {
    const k = Math.min(1, b.t / 0.18), out = Math.min(1, (b.dur - b.t) / 0.25);
    const a = Math.min(k, out), scale = 0.7 + 0.3 * k;
    const cy = b.small ? 1180 : 760;
    g.save(); g.globalAlpha = a; g.translate(W / 2, cy); g.scale(scale, scale);
    const h = b.small ? 150 : 300;
    rr(-470, -h / 2, 940, h, 34); g.fillStyle = 'rgba(2,6,23,0.92)'; g.fill();
    g.lineWidth = 6; g.strokeStyle = b.color; g.stroke();
    if (b.p) drawAvatar(b.p, -390, 0, b.small ? 46 : 64, b.color);
    const tx = b.p ? 40 : 0;
    text(b.title, tx, b.small ? -6 : 10, b.small ? 50 : 118, b.color, 900, 'center');
    text(fit(b.sub, 760, b.small ? 28 : 34, 700), tx, b.small ? 40 : 80, b.small ? 28 : 34, '#e2e8f0', 700, 'center');
    g.restore();
  }
}

function drawParticles(dt) {
  S.particles = S.particles.filter(p => (p.life -= dt) > 0);
  for (const p of S.particles) {
    p.vy += 1400 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.98; p.rot += dt * 8;
    g.save(); g.globalAlpha = Math.min(1, p.life); g.translate(p.x, p.y); g.rotate(p.rot);
    g.fillStyle = p.c; g.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); g.restore();
  }
}

function drawWinner(dt) {
  if (!S.winner) return;
  S.winT -= dt;
  const t = S.winner;
  g.fillStyle = 'rgba(2,6,23,0.94)'; g.fillRect(0, 0, W, H);
  text('🏆', W / 2, 560, 200, '#fff', 400, 'center');
  text(`${t.name}`, W / 2, 720, 96, t.c, 900, 'center');
  text('WIN THE ROUND!', W / 2, 810, 64, '#fff', 900, 'center');
  const mvps = [...S.players.values()].filter(p => p.team === S.teams.indexOf(t) && p.pts > 0).sort((a, b) => b.pts - a.pts).slice(0, 3);
  if (mvps.length) {
    text('TEAM MVPs', W / 2, 920, 36, '#fde047', 900, 'center');
    mvps.forEach((p, k) => {
      const x = W / 2 + (k - (mvps.length - 1) / 2) * 300;
      drawAvatar(p, x, 1030, k === 0 ? 76 : 60, t.c);
      text(fit(p.name, 270, 30, 800), x, 1150, 30, '#fff', 800, 'center');
      text(`${Math.round(p.pts)} pts`, x, 1190, 26, '#94a3b8', 700, 'center');
    });
  }
  text(`Next round in ${Math.max(0, Math.ceil(S.winT))}…`, W / 2, 1320, 40, '#cbd5e1', 700, 'center');
  text('Comment 1 2 3 or 4 to switch teams', W / 2, 1380, 32, '#94a3b8', 600, 'center');
  if (S.winT <= 0) newRound();
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const time = now / 1000;
  drawBackground(time);
  drawHeader(time);
  for (let i = 0; i < 4; i++) drawLane(i, time, dt);
  drawHowTo(1236);
  drawBottom(1556);
  drawParticles(dt);
  drawBanners(dt);
  drawWinner(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------------- connection to the bridge server ----------------
let ws = null;
function connect() {
  if (!USE_BRIDGE) return;
  try { ws = new WebSocket(WS_URL); } catch { return; }
  ws.onmessage = e => { try { handle(JSON.parse(e.data)); } catch {} };
  ws.onclose = () => { ws = null; S.connected = false; setTimeout(connect, 3000); };
  ws.onerror = () => {};
}
if (CLOUD && window.TikTokCloud) TikTokCloud.start(CLOUD, handle); else connect();

// ---------------- simulator ----------------
const NAMES = ['Kai', 'Zara', 'Leo', 'Maya', 'Thabo', 'Lena', 'Omar', 'Sofia', 'Jay', 'Nia', 'Luca', 'Aiden', 'Priya', 'Mateo', 'Amara', 'Finn', 'Yuki', 'Sipho', 'Chloe', 'Ravi', 'Ivy', 'Ben', 'Noor', 'Tariq'];
const SURN = ['_fc', '10', '_goals', '.ball', '_ultra', '99', '_7', 'xo', '_kicks', ''];
const COMMENTS = ['lets gooo', 'GOAL GOAL', 'push push!', 'come on!!', '🔥🔥🔥', 'we got this', 'faster!', 'unstoppable', 'hahaha', 'kick it!'];
const pick = a => a[Math.floor(Math.random() * a.length)];
const simUsers = Array.from({ length: 40 }, (_, i) => ({ id: 'sim' + i, name: pick(NAMES) + pick(SURN), avatar: '' }));
function simSend(ev) {
  ev.sim = true;
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(ev)); else handle(ev);   // server echoes it back to every page
}
const randUser = () => pick(simUsers);
const SIM = {
  join1: () => simSend({ type: 'comment', user: randUser(), text: '1' }),
  join2: () => simSend({ type: 'comment', user: randUser(), text: '2' }),
  join3: () => simSend({ type: 'comment', user: randUser(), text: '3' }),
  join4: () => simSend({ type: 'comment', user: randUser(), text: '4' }),
  comment: () => simSend({ type: 'comment', user: randUser(), text: pick(COMMENTS) }),
  likes: () => simSend({ type: 'like', user: randUser(), count: 15 }),
  follow: () => simSend({ type: 'follow', user: randUser() }),
  share: () => simSend({ type: 'share', user: randUser() }),
  rose: () => simSend({ type: 'gift', user: randUser(), gift: 'Rose', count: 1, diamonds: 1 }),
  mid: () => simSend({ type: 'gift', user: randUser(), gift: 'Donut', count: 1, diamonds: 30 }),
  big: () => simSend({ type: 'gift', user: randUser(), gift: 'Lion', count: 1, diamonds: 299 }),
};
let storm = null;
let tapStorm = 0;
function toggleStorm() {
  const btn = document.getElementById('stormBtn');
  if (storm) { clearInterval(storm); storm = null; btn.textContent = '🤖 Start bot crowd'; return; }
  btn.textContent = '⏹ Stop bot crowd';
  storm = setInterval(() => {
    // now and then the bot crowd goes wild for a few seconds (a tap storm), as a real LIVE does
    if (Math.random() < 0.004) tapStorm = 30;
    if (tapStorm > 0) { tapStorm--; for (let k = 0; k < 3; k++) simSend({ type: 'like', user: randUser(), count: 15 + Math.floor(Math.random() * 20) }); }
    const r = Math.random();
    if (r < 0.18) simSend({ type: 'comment', user: randUser(), text: String(1 + Math.floor(Math.random() * 4)) });
    else if (r < 0.45) SIM.comment();
    else if (r < 0.88) simSend({ type: 'like', user: randUser(), count: 1 + Math.floor(Math.random() * 15) });
    else if (r < 0.92) SIM.share();
    else if (r < 0.95) SIM.follow();
    else if (r < 0.993) SIM.rose();
    else SIM.mid();
  }, 220);
}
if (CFG.sim) {
  S.mode = 'sim';
  document.getElementById('sim').style.display = 'block';
  document.querySelectorAll('#sim button').forEach(b => b.onclick = () => b.dataset.t === 'storm' ? toggleStorm() : SIM[b.dataset.t]());
  addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    if ('1234'.includes(k)) SIM['join' + k]();
    else if (k === 'c') SIM.comment(); else if (k === 'l') SIM.likes(); else if (k === 'f') SIM.follow();
    else if (k === 's') SIM.share(); else if (k === 'g') SIM.rose(); else if (k === 'b') toggleStorm();
    else if (k === 'r') { S.round--; newRound(); }
  });
  { // the panel folds away: tap its title (a hosted copy starts folded so the game shows in full)
    const box = document.getElementById('sim'), h = box.querySelector('h3'), t = h.textContent;
    const set = min => { box.classList.toggle('min', min); h.textContent = (min ? '▸ ' : '▾ ') + t; };
    h.onclick = () => set(!box.classList.contains('min')); set(!!window.TIKTOK_HOSTED);
  }
  if (Q.has('auto')) toggleStorm();
}
window.goalRush = { handle, state: S, sim: SIM };
})();
