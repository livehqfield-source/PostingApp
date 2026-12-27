// Last Stand Arena LIVE: an interactive free-for-all arena for TikTok LIVE (an HQ Live original).
// Viewers spawn as fighters by commenting (or joining the LIVE) during the join phase. Fighters battle by
// themselves; likes heal your fighter, gifts upgrade your weapon (a gift also brings a fallen fighter back),
// follows give a shield and shares a speed boost. Last fighter standing wins the round.
(() => {
'use strict';

// ---------------- settings (URL params override, e.g. ?join=30&sim=1) ----------------
const Q = (() => {
  const q = new URLSearchParams(location.search);
  if (window.TIKTOK_HOSTED && !q.has('bridge') && !q.has('tiktok') && !q.has('sim')) { q.set('sim', '1'); q.set('auto', '1'); }
  return q;
})();
const BRIDGE = Q.get('bridge');
const WS_URL = BRIDGE ? (/^wss?:\/\//.test(BRIDGE) ? BRIDGE : 'ws://' + BRIDGE).replace(/\/(ws)?$/, '') + '/ws' : (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
const CLOUD = Q.get('tiktok');
const USE_BRIDGE = !CLOUD && !!BRIDGE || (!window.TIKTOK_HOSTED && /^https?:$/.test(location.protocol));
const CFG = {
  joinSecs: Math.max(10, +Q.get('join') || 25),   // join phase length
  maxFighters: Math.min(120, +Q.get('max') || 60),
  healPerLike: 2,
  shieldSecs: 10, speedSecs: 10, megaSecs: 15,
  shrinkAfter: 75,          // seconds into a fight before the safe zone starts closing
  winSecs: 7,
  sim: Q.has('sim'),
};
const TIERS = [
  { name: 'Fists', dmg: 4, reach: 34, cd: 0.55, col: '#cbd5e1', len: 10 },
  { name: 'Dagger', dmg: 6, reach: 40, cd: 0.5, col: '#e2e8f0', len: 20 },
  { name: 'Sword', dmg: 8, reach: 50, cd: 0.6, col: '#93c5fd', len: 34 },
  { name: 'Axe', dmg: 11, reach: 52, cd: 0.75, col: '#fbbf24', len: 36 },
  { name: 'War Hammer', dmg: 15, reach: 56, cd: 0.95, col: '#f97316', len: 40 },
  { name: 'Plasma Blade', dmg: 18, reach: 64, cd: 0.6, col: '#22d3ee', len: 48 },
];
const MAXT = TIERS.length - 1;

// ---------------- canvas ----------------
const W = 1080, H = 1920;
const cv = document.getElementById('c'), cx = cv.getContext('2d');
const AR = { x: 540, y: 930, r: 470 };   // the arena
const TAU = Math.PI * 2;
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------------- state ----------------
const S = { phase: 'join', t: CFG.joinSecs, fightT: 0, zone: AR.r, round: 1, connected: false, mode: 'live', note: '', username: '', viewers: 0, lastWinner: null, totalLikes: 0 };
const players = new Map();     // every viewer we've seen: wins, kills, etc.
let fighters = [];             // fighters in this round
const feed = [], parts = [], floats = [], banners = [];
const COLORS = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#06b6d4', '#3b82f6', '#8b5cf6', '#d946ef', '#ec4899', '#84cc16', '#f43f5e'];

function player(u) {
  const id = String(u.id || u.uniqueId || u.name || '?');
  let p = players.get(id);
  if (!p) { p = { id, name: String(u.name || u.nickname || u.uniqueId || 'viewer').slice(0, 16), wins: 0, kills: 0, col: COLORS[players.size % COLORS.length], f: null }; players.set(id, p); }
  return p;
}
function spawn(p) {
  if (p.f && p.f.alive) return p.f;
  if (fighters.filter(f => f.alive).length >= CFG.maxFighters) return null;
  const a = rnd(0, TAU), d = Math.sqrt(Math.random()) * (AR.r - 60);
  const f = { p, x: AR.x + Math.cos(a) * d, y: AR.y + Math.sin(a) * d, vx: 0, vy: 0, hp: 100, max: 100, tier: 0, alive: true, cool: rnd(0, .5), swing: 0, face: rnd(0, TAU), shield: 0, speed: 0, mega: 0, hit: 0, wob: rnd(0, TAU), kills: 0, spawnT: 0.6 };
  if (p.f && !p.f.alive) fighters = fighters.filter(x => x !== p.f);
  fighters.push(f); p.f = f;
  burst(f.x, f.y, p.col, 14);
  return f;
}
function addFeed(text, col) { feed.unshift({ text, col, t: 6 }); if (feed.length > 6) feed.pop(); }
function float(x, y, text, col) { floats.push({ x, y, text, col, t: 1.2 }); }
function banner(text, sub, col) { banners.push({ text, sub, col, t: 2.4 }); }
function burst(x, y, col, n) { for (let i = 0; i < n; i++) { const a = rnd(0, TAU), s = rnd(80, 340); parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, t: rnd(.3, .8), col, r: rnd(3, 7) }); } }

// ---------------- sound (tiny WebAudio blips; browsers start it after the first tap/key) ----------------
let ac = null;
const beep = (f, d, type = 'square', v = .04) => { try { ac = ac || new AudioContext(); const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.value = f; g.gain.value = v; g.gain.exponentialRampToValueAtTime(.0001, ac.currentTime + d); o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + d); } catch { } };
addEventListener('pointerdown', () => { try { ac = ac || new AudioContext(); ac.resume(); } catch { } });

// ---------------- rounds ----------------
function startFight() {
  if (fighters.filter(f => f.alive).length < 2) { S.t = 10; return; }   // wait for more fighters
  S.phase = 'fight'; S.fightT = 0; S.zone = AR.r;
  banner('FIGHT!', `${fighters.length} fighters`, '#f43f5e'); beep(220, .4, 'sawtooth', .06);
}
function endRound(w) {
  S.phase = 'win'; S.t = CFG.winSecs;
  if (w) { w.p.wins++; S.lastWinner = { name: w.p.name, kills: w.kills, col: w.p.col }; banner('🏆 ' + w.p.name, `wins round ${S.round} with ${w.kills} KOs`, '#facc15'); window.HYPE && HYPE.celebrate(); }
  else banner('DRAW', 'nobody survived', '#94a3b8');
  [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => beep(f, .25, 'triangle', .05), i * 120));
}
function newRound() {
  S.round++; S.phase = 'join'; S.t = CFG.joinSecs; S.zone = AR.r;
  const back = fighters.map(f => f.p); fighters = [];
  back.forEach(p => { p.f = null; spawn(p); });     // last round's fighters are back in automatically
  banner('ROUND ' + S.round, 'comment to join the arena', '#38bdf8');
}

// ---------------- events ----------------
const HM = () => (window.HYPE ? HYPE.mult() : 1);
function handle(ev) {
  if (!ev || !ev.type) return;
  if (ev.type === 'status') { if ('connected' in ev) S.connected = ev.connected; if ('note' in ev) S.note = ev.note; if (ev.username) S.username = ev.username; return; }
  if (ev.type === 'viewers') { S.viewers = ev.count; return; }
  if (!ev.user) return;
  if (window.HYPE) HYPE.feed(ev);
  const p = player(ev.user), f = p.f && p.f.alive ? p.f : null;
  switch (ev.type) {
    case 'join': case 'comment':
      if (!f && S.phase === 'join') { if (spawn(p)) { addFeed(`${p.name} entered the arena`, '#94a3b8'); beep(660, .08); } }
      return;
    case 'like': {
      const n = Math.min(ev.count || 1, 50) * HM(); S.totalLikes += n;
      if (!f && S.phase === 'join') spawn(p);
      const g = p.f && p.f.alive ? p.f : null;
      if (g && g.hp < g.max) { const h = Math.min(g.max - g.hp, n * CFG.healPerLike); g.hp += h; if (h >= 1) float(g.x, g.y - 60, '+' + Math.round(h), '#4ade80'); }
      return;
    }
    case 'follow': {
      const g = f || (S.phase === 'join' ? spawn(p) : null);
      if (g) { g.shield = CFG.shieldSecs; float(g.x, g.y - 60, 'SHIELD', '#a78bfa'); addFeed(`${p.name} followed: shield 🛡️`, '#a78bfa'); }
      return;
    }
    case 'share': {
      const g = f || (S.phase === 'join' ? spawn(p) : null);
      if (g) { g.speed = CFG.speedSecs; float(g.x, g.y - 60, 'SPEED', '#38bdf8'); addFeed(`${p.name} shared: speed ⚡`, '#38bdf8'); }
      return;
    }
    case 'gift': {
      const coins = ev.diamonds || 1;
      let g = f;
      if (!g && S.phase !== 'win') { g = spawn(p); if (g && S.phase === 'fight') { addFeed(`${p.name} came back with a gift!`, '#facc15'); banner('REVIVED', p.name, '#facc15'); } }
      if (!g) return;
      if (coins >= 100) { g.tier = MAXT; g.mega = CFG.megaSecs; g.shield = Math.max(g.shield, CFG.megaSecs); g.hp = g.max = 160; banner('MEGA ' + p.name, 'Plasma Blade + shield', '#22d3ee'); addFeed(`${p.name} went MEGA 💥`, '#22d3ee'); beep(110, .6, 'sawtooth', .07); }
      else { const up = coins >= 10 ? 2 : 1; const before = g.tier; g.tier = Math.min(MAXT, g.tier + up * (ev.count > 1 ? Math.min(3, ev.count) : 1)); g.hp = Math.min(g.max, g.hp + 25); if (g.tier > before) { float(g.x, g.y - 64, TIERS[g.tier].name.toUpperCase(), TIERS[g.tier].col); addFeed(`${p.name} got a ${TIERS[g.tier].name} (${ev.gift || 'gift'})`, TIERS[g.tier].col); } beep(880, .12, 'triangle', .05); }
      burst(g.x, g.y, '#facc15', 18);
      return;
    }
  }
}

// ---------------- simulation ----------------
function step(dt) {
  if (S.phase === 'join') { S.t -= dt; if (S.t <= 0) startFight(); }
  else if (S.phase === 'win') { S.t -= dt; if (S.t <= 0) newRound(); }
  else {
    S.fightT += dt;
    if (S.fightT > CFG.shrinkAfter) S.zone = Math.max(70, S.zone - dt * 9);
    const alive = fighters.filter(f => f.alive);
    if (alive.length <= 1) endRound(alive[0]);
  }
  const alive = fighters.filter(f => f.alive);
  for (const f of alive) {
    f.spawnT = Math.max(0, f.spawnT - dt); f.cool -= dt; f.swing = Math.max(0, f.swing - dt * 4); f.hit = Math.max(0, f.hit - dt * 5);
    f.shield = Math.max(0, f.shield - dt); f.speed = Math.max(0, f.speed - dt); f.mega = Math.max(0, f.mega - dt);
    if (f.mega <= 0 && f.max > 100) { f.max = 100; f.hp = Math.min(f.hp, 100); }
    const T = TIERS[f.tier], sp = (f.speed > 0 ? 190 : 120) * (f.mega > 0 ? 1.1 : 1);
    let tx = AR.x, ty = AR.y;
    if (S.phase === 'fight') {
      let best = null, bd = 1e9;
      for (const o of alive) if (o !== f) { const d = (o.x - f.x) ** 2 + (o.y - f.y) ** 2; if (d < bd) { bd = d; best = o; } }
      if (best) {
        tx = best.x; ty = best.y; const d = Math.sqrt(bd); f.face = Math.atan2(best.y - f.y, best.x - f.x);
        const reach = T.reach + (f.mega > 0 ? 12 : 0) + 20;
        if (d < reach) { tx = f.x; ty = f.y; if (f.cool <= 0) attack(f, best); }
      }
    } else { tx = f.x + Math.cos(f.wob) * 40; ty = f.y + Math.sin(f.wob) * 40; f.wob += rnd(-1, 1) * dt * 2; }
    const dx = tx - f.x, dy = ty - f.y, dl = Math.hypot(dx, dy) || 1;
    f.vx += (dx / dl * sp - f.vx) * Math.min(1, dt * 4); f.vy += (dy / dl * sp - f.vy) * Math.min(1, dt * 4);
  }
  // separation so fighters don't stack
  for (let i = 0; i < alive.length; i++) for (let j = i + 1; j < alive.length; j++) {
    const a = alive[i], b = alive[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, min = rad(a) + rad(b);
    if (d < min) { const push = (min - d) / 2, nx = dx / d, ny = dy / d; a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push; }
  }
  for (const f of alive) {
    f.x += f.vx * dt; f.y += f.vy * dt;
    const dx = f.x - AR.x, dy = f.y - AR.y, d = Math.hypot(dx, dy), lim = AR.r - rad(f) - 6;
    if (d > lim) { f.x = AR.x + dx / d * lim; f.y = AR.y + dy / d * lim; }
    if (S.phase === 'fight' && d > S.zone) damage(f, 14 * dt, null, true);   // outside the safe zone hurts
  }
  for (let i = parts.length - 1; i >= 0; i--) { const q = parts[i]; q.t -= dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= .9; q.vy *= .9; if (q.t <= 0) parts.splice(i, 1); }
  for (let i = floats.length - 1; i >= 0; i--) { floats[i].t -= dt; floats[i].y -= 50 * dt; if (floats[i].t <= 0) floats.splice(i, 1); }
  for (let i = banners.length - 1; i >= 0; i--) { banners[i].t -= dt; if (banners[i].t <= 0) banners.splice(i, 1); }
  for (let i = feed.length - 1; i >= 0; i--) { feed[i].t -= dt; if (feed[i].t <= 0) feed.splice(i, 1); }
}
const rad = f => (f.mega > 0 ? 30 : 22);
function attack(f, o) {
  const T = TIERS[f.tier]; f.cool = T.cd; f.swing = 1;
  const dmg = T.dmg * (f.mega > 0 ? 1.4 : 1) * rnd(.85, 1.15);
  damage(o, dmg, f);
  const a = Math.atan2(o.y - f.y, o.x - f.x); o.vx += Math.cos(a) * 160; o.vy += Math.sin(a) * 160;
  if (Math.random() < .25) beep(180 + f.tier * 60, .05, 'square', .02);
}
function damage(o, dmg, by, zone) {
  if (!o.alive || o.spawnT > 0) return;
  if (o.shield > 0 && !zone) { if (Math.random() < .5) float(o.x, o.y - 50, 'BLOCK', '#a78bfa'); return; }
  o.hp -= dmg; o.hit = 1;
  if (!zone && dmg >= 6) burst(o.x, o.y, '#fff', 3);
  if (o.hp <= 0) {
    o.alive = false; o.hp = 0; burst(o.x, o.y, o.p.col, 26);
    if (by) { by.kills++; by.p.kills++; addFeed(`${by.p.name} ⚔ ${o.p.name}`, by.p.col); if (by.kills === 3 || by.kills === 5 || by.kills === 10) banner(`${by.kills} KO STREAK`, by.p.name, '#f97316'); }
    else addFeed(`${o.p.name} fell to the zone`, '#ef4444');
    beep(90, .25, 'sawtooth', .05);
  }
}

// ---------------- drawing ----------------
const floor = document.createElement('canvas'); floor.width = W; floor.height = H;
(() => { // stone arena floor, drawn once
  const g = floor.getContext('2d');
  const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#0b1020'); bg.addColorStop(1, '#1a1030'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.save(); g.beginPath(); g.arc(AR.x, AR.y, AR.r, 0, TAU); g.clip();
  const fl = g.createRadialGradient(AR.x, AR.y, 40, AR.x, AR.y, AR.r); fl.addColorStop(0, '#6b5b4b'); fl.addColorStop(1, '#3b3029'); g.fillStyle = fl; g.fillRect(0, 0, W, H);
  for (let ring = 0; ring < 10; ring++) { // concentric paving stones
    const r0 = 30 + ring * 46, n = 8 + ring * 6;
    for (let k = 0; k < n; k++) {
      const a0 = k / n * TAU + ring * .3, a1 = (k + 1) / n * TAU + ring * .3;
      g.beginPath(); g.arc(AR.x, AR.y, r0 + 44, a0 + .01, a1 - .01); g.arc(AR.x, AR.y, r0 + 2, a1 - .01, a0 + .01, true); g.closePath();
      const l = 30 + Math.random() * 14; g.fillStyle = `hsl(28 ${12 + Math.random() * 8}% ${l}%)`; g.fill();
    }
  }
  g.globalAlpha = .5; g.strokeStyle = '#facc1544'; g.lineWidth = 6; g.beginPath(); g.arc(AR.x, AR.y, 120, 0, TAU); g.stroke();
  g.restore();
  // outer wall
  g.lineWidth = 34; g.strokeStyle = '#2a2233'; g.beginPath(); g.arc(AR.x, AR.y, AR.r + 17, 0, TAU); g.stroke();
  g.lineWidth = 6; g.strokeStyle = '#8b7355'; g.beginPath(); g.arc(AR.x, AR.y, AR.r + 2, 0, TAU); g.stroke();
  for (let k = 0; k < 8; k++) { // pillars
    const a = k / 8 * TAU + TAU / 16, x = AR.x + Math.cos(a) * (AR.r + 22), y = AR.y + Math.sin(a) * (AR.r + 22);
    g.fillStyle = '#000a'; g.beginPath(); g.ellipse(x + 6, y + 10, 30, 18, 0, 0, TAU); g.fill();
    const pg = g.createLinearGradient(x - 26, 0, x + 26, 0); pg.addColorStop(0, '#5b4a3a'); pg.addColorStop(.5, '#a08468'); pg.addColorStop(1, '#4a3b2e');
    g.fillStyle = pg; g.beginPath(); g.arc(x, y, 26, 0, TAU); g.fill(); g.strokeStyle = '#2a2017'; g.lineWidth = 3; g.stroke();
  }
})();

function rr(x, y, w, h, r) { cx.beginPath(); cx.roundRect(x, y, w, h, r); }
function text(t, x, y, size, col, align = 'center', weight = 900) { cx.font = `${weight} ${size}px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif`; cx.textAlign = align; cx.fillStyle = col; cx.fillText(t, x, y); }

function drawFighter(f, time) {
  const r = rad(f), T = TIERS[f.tier];
  cx.save(); cx.translate(f.x, f.y);
  if (f.spawnT > 0) cx.globalAlpha = 1 - f.spawnT;
  cx.fillStyle = '#0006'; cx.beginPath(); cx.ellipse(3, r * .8, r * 1.05, r * .45, 0, 0, TAU); cx.fill();
  if (f.mega > 0) { cx.fillStyle = '#22d3ee33'; cx.beginPath(); cx.arc(0, 0, r + 14 + Math.sin(time * 8) * 3, 0, TAU); cx.fill(); }
  // weapon: swings in an arc when attacking
  const sw = f.swing > 0 ? Math.sin((1 - f.swing) * Math.PI) * 1.6 - .8 : -.5;
  cx.save(); cx.rotate(f.face + sw);
  cx.strokeStyle = T.col; cx.lineCap = 'round'; cx.lineWidth = f.tier >= 4 ? 10 : 7;
  if (f.tier === MAXT) { cx.shadowColor = T.col; cx.shadowBlur = 16; }
  cx.beginPath(); cx.moveTo(r - 4, 0); cx.lineTo(r + T.len, 0); cx.stroke();
  if (f.tier === 3) { cx.fillStyle = T.col; cx.beginPath(); cx.moveTo(r + T.len - 14, -2); cx.quadraticCurveTo(r + T.len + 4, -18, r + T.len + 4, 0); cx.quadraticCurveTo(r + T.len + 4, 14, r + T.len - 14, 2); cx.fill(); }
  if (f.tier === 4) { cx.fillStyle = T.col; cx.fillRect(r + T.len - 8, -12, 16, 24); }
  cx.restore();
  // body
  const bg = cx.createRadialGradient(-r * .35, -r * .35, 2, 0, 0, r); bg.addColorStop(0, '#fff'); bg.addColorStop(.25, f.p.col); bg.addColorStop(1, shade(f.p.col));
  cx.fillStyle = f.hit > .7 ? '#fff' : bg; cx.beginPath(); cx.arc(0, 0, r, 0, TAU); cx.fill();
  cx.lineWidth = 3; cx.strokeStyle = '#0008'; cx.stroke();
  text(f.p.name[0].toUpperCase(), 0, r * .38, r * 1.05, '#fff');
  if (f.shield > 0) { cx.strokeStyle = `rgba(167,139,250,${.5 + .3 * Math.sin(time * 10)})`; cx.lineWidth = 5; cx.beginPath(); cx.arc(0, 0, r + 8, 0, TAU); cx.stroke(); }
  if (f.speed > 0) { cx.strokeStyle = '#38bdf8aa'; cx.lineWidth = 3; for (let k = 0; k < 3; k++) { cx.beginPath(); cx.moveTo(-r - 6 - k * 9, -8 + k * 8); cx.lineTo(-r - 20 - k * 9, -8 + k * 8); cx.stroke(); } }
  // name tag + health bar
  const tw = Math.max(70, Math.min(170, f.p.name.length * 13 + 26));
  cx.fillStyle = '#0b1020d9'; rr(-tw / 2, -r - 46, tw, 26, 7); cx.fill();
  cx.fillStyle = f.p.col; rr(-tw / 2, -r - 46, 6, 26, 3); cx.fill();
  text(f.p.name, 3, -r - 27, 17, '#fff', 'center', 800);
  cx.fillStyle = '#0009'; rr(-tw / 2, -r - 16, tw, 8, 4); cx.fill();
  const hpc = f.hp / f.max > .5 ? '#22c55e' : f.hp / f.max > .25 ? '#eab308' : '#ef4444';
  cx.fillStyle = hpc; rr(-tw / 2, -r - 16, tw * clamp(f.hp / f.max, 0, 1), 8, 4); cx.fill();
  if (f.tier > 0) { cx.fillStyle = T.col; cx.beginPath(); cx.arc(tw / 2 + 2, -r - 12, 9, 0, TAU); cx.fill(); text(String(f.tier), tw / 2 + 2, -r - 7, 13, '#111'); }
  cx.restore();
}
function shade(hex) { const n = parseInt(hex.slice(1), 16); const k = .45; return `rgb(${(n >> 16 & 255) * k | 0},${(n >> 8 & 255) * k | 0},${(n & 255) * k | 0})`; }

function drawHUD(time) {
  // header
  const hg = cx.createLinearGradient(0, 0, W, 0); hg.addColorStop(0, '#f43f5e'); hg.addColorStop(1, '#f97316');
  cx.save(); cx.shadowColor = '#f43f5e'; cx.shadowBlur = 30; text('LAST STAND', W / 2, 118, 104, '#fff'); cx.restore();
  cx.fillStyle = hg; rr(W / 2 - 170, 140, 340, 46, 23); cx.fill(); text('A R E N A', W / 2, 175, 30, '#fff');
  // phase bar
  const alive = fighters.filter(f => f.alive).length;
  let msg, sub, col;
  if (S.phase === 'join') { msg = `JOIN NOW · ${Math.ceil(S.t)}s`; sub = `💬 Comment anything to spawn in  ·  ${alive} ready`; col = '#38bdf8'; }
  else if (S.phase === 'fight') { msg = `⚔ ${alive} LEFT STANDING`; sub = S.zone < AR.r ? '⚠ The zone is closing!' : `Round ${S.round}  ·  ❤️ like to heal  ·  🎁 gift to upgrade`; col = '#f43f5e'; }
  else { msg = 'ROUND OVER'; sub = `Next round in ${Math.ceil(S.t)}s`; col = '#facc15'; }
  cx.fillStyle = '#0b1020cc'; rr(90, 214, 900, 112, 24); cx.fill(); cx.strokeStyle = col; cx.lineWidth = 4; cx.stroke();
  text(msg, W / 2, 268, 46, col); text(sub, W / 2, 308, 26, '#e2e8f0', 'center', 700);
  // status pill
  const dot = S.connected ? '#22c55e' : S.mode === 'sim' ? '#f59e0b' : '#64748b';
  const label = S.connected ? (S.username ? '@' + S.username : 'connected') : S.note || (S.mode === 'sim' ? 'simulator' : 'waiting for LIVE');
  cx.font = '700 22px system-ui,sans-serif'; const lw = cx.measureText(label).width + 52;
  cx.fillStyle = '#0b1020cc'; rr(24, 24, lw, 40, 20); cx.fill(); cx.fillStyle = dot; cx.beginPath(); cx.arc(46, 44, 8, 0, TAU); cx.fill(); text(label, 62, 52, 22, '#e2e8f0', 'left', 700);
  // safe zone ring
  if (S.phase === 'fight' && S.zone < AR.r) {
    cx.save(); cx.beginPath(); cx.arc(AR.x, AR.y, AR.r, 0, TAU); cx.arc(AR.x, AR.y, S.zone, 0, TAU, true); cx.fillStyle = 'rgba(239,68,68,.22)'; cx.fill('evenodd');
    cx.setLineDash([16, 12]); cx.lineDashOffset = -time * 40; cx.strokeStyle = '#fca5a5'; cx.lineWidth = 4; cx.beginPath(); cx.arc(AR.x, AR.y, S.zone, 0, TAU); cx.stroke(); cx.restore();
  }
  // kill feed
  let y = 1460;
  for (const it of feed) { cx.globalAlpha = Math.min(1, it.t); cx.font = '800 26px system-ui,sans-serif'; const w = cx.measureText(it.text).width + 36; cx.fillStyle = '#0b1020d9'; rr(W - 24 - w, y - 30, w, 42, 12); cx.fill(); cx.fillStyle = it.col; rr(W - 24 - w, y - 30, 6, 42, 3); cx.fill(); text(it.text, W - 24 - w + 20, y, 26, '#fff', 'left', 800); y -= 50; cx.globalAlpha = 1; }
  // how to play
  const hy = 1520;
  cx.fillStyle = '#0b1020e6'; rr(40, hy, 1000, 196, 28); cx.fill(); cx.strokeStyle = '#ffffff22'; cx.lineWidth = 2; cx.stroke();
  const tips = [['💬', 'Comment', 'spawn in'], ['❤️', 'Like', 'heal'], ['🎁', 'Gift', 'better weapon'], ['➕', 'Follow', 'shield'], ['↗️', 'Share', 'speed']];
  tips.forEach(([e, a, b], i) => { const x = 140 + i * 200; text(e, x, hy + 74, 56, '#fff'); text(a, x, hy + 126, 30, '#fff'); text(b, x, hy + 162, 24, '#94a3b8', 'center', 700); });
  // leaderboard
  const ly = 1740, top = [...players.values()].filter(p => p.wins > 0).sort((a, b) => b.wins - a.wins || b.kills - a.kills).slice(0, 3);
  cx.fillStyle = '#0b1020e6'; rr(40, ly, 1000, 150, 28); cx.fill();
  text('🏆 MOST WINS', 80, ly + 50, 28, '#facc15', 'left');
  if (S.lastWinner) text(`Last winner: ${S.lastWinner.name}`, 1000, ly + 50, 24, '#e2e8f0', 'right', 700);
  if (!top.length) text('Win a round to get on the board', W / 2, ly + 108, 28, '#94a3b8', 'center', 700);
  top.forEach((p, i) => { const x = 80 + i * 320; cx.fillStyle = p.col; cx.beginPath(); cx.arc(x + 22, ly + 100, 22, 0, TAU); cx.fill(); text(p.name[0].toUpperCase(), x + 22, ly + 110, 26, '#fff'); text(p.name, x + 56, ly + 98, 26, '#fff', 'left', 800); text(`${p.wins} win${p.wins > 1 ? 's' : ''} · ${p.kills} KOs`, x + 56, ly + 128, 20, '#94a3b8', 'left', 700); });
  // floating text
  for (const f of floats) { cx.globalAlpha = Math.min(1, f.t * 1.5); text(f.text, f.x, f.y, 26, f.col); cx.globalAlpha = 1; }
  // big banners
  const b = banners[0];
  if (b) {
    const k = b.t > 2.1 ? (2.4 - b.t) / .3 : b.t < .4 ? b.t / .4 : 1, sc = .6 + .4 * Math.min(1, k * 1.2);
    cx.save(); cx.globalAlpha = k; cx.translate(W / 2, 900); cx.scale(sc, sc);
    cx.fillStyle = '#000a'; rr(-470, -110, 940, 190, 30); cx.fill(); cx.strokeStyle = b.col; cx.lineWidth = 6; cx.stroke();
    cx.shadowColor = b.col; cx.shadowBlur = 30; text(b.text, 0, 10, b.text.length > 14 ? 62 : 84, '#fff'); cx.shadowBlur = 0; text(b.sub || '', 0, 58, 32, b.col, 'center', 800);
    cx.restore();
  }
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now; const time = now / 1000;
  step(dt);
  cx.drawImage(floor, 0, 0);
  for (const q of parts) { cx.globalAlpha = Math.min(1, q.t * 2); cx.fillStyle = q.col; cx.beginPath(); cx.arc(q.x, q.y, q.r, 0, TAU); cx.fill(); } cx.globalAlpha = 1;
  const alive = fighters.filter(f => f.alive).sort((a, b) => a.y - b.y);
  for (const f of alive) drawFighter(f, time);
  drawHUD(time);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------------- connection ----------------
let ws = null;
function connect() {
  if (!USE_BRIDGE) return;
  try { ws = new WebSocket(WS_URL); } catch { return; }
  ws.onmessage = e => { try { handle(JSON.parse(e.data)); } catch { } };
  ws.onclose = () => { ws = null; S.connected = false; setTimeout(connect, 3000); };
  ws.onerror = () => { };
}
if (CLOUD && window.TikTokCloud) TikTokCloud.start(CLOUD, handle); else connect();

// ---------------- simulator ----------------
const NAMES = ['Kai', 'Zara', 'Leo', 'Maya', 'Thabo', 'Lena', 'Omar', 'Sofia', 'Jay', 'Nia', 'Luca', 'Aiden', 'Priya', 'Mateo', 'Amara', 'Finn', 'Yuki', 'Sipho', 'Chloe', 'Ravi', 'Ivy', 'Ben', 'Noor', 'Tariq', 'Lerato', 'Bongani'];
const SURN = ['_x', '07', '_gg', '.live', '_pro', '99', '_za', 'xo', '_king', ''];
const pick = a => a[Math.floor(Math.random() * a.length)];
const simUsers = Array.from({ length: 70 }, (_, i) => ({ id: 'sim' + i, name: pick(NAMES) + pick(SURN), avatar: '' }));
function simSend(ev) { ev.sim = true; if (ws && ws.readyState === 1) ws.send(JSON.stringify(ev)); else handle(ev); }
const randUser = () => pick(simUsers);
const SIM = {
  join1: () => simSend({ type: 'comment', user: randUser(), text: 'hi' }),
  join5: () => { for (let i = 0; i < 5; i++) SIM.join1(); },
  join20: () => { for (let i = 0; i < 20; i++) SIM.join1(); },
  comment: () => SIM.join1(),
  likes: () => { const al = fighters.filter(f => f.alive); simSend({ type: 'like', user: al.length ? { id: al[0].p.id, name: al[0].p.name } : randUser(), count: 15 }); },
  follow: () => { const al = fighters.filter(f => f.alive); simSend({ type: 'follow', user: al.length ? { id: pick(al).p.id, name: '' } : randUser() }); },
  share: () => { const al = fighters.filter(f => f.alive); simSend({ type: 'share', user: al.length ? { id: pick(al).p.id, name: '' } : randUser() }); },
  rose: () => { const al = fighters.filter(f => f.alive); simSend({ type: 'gift', user: al.length ? { id: pick(al).p.id, name: '' } : randUser(), gift: 'Rose', count: 1, diamonds: 1 }); },
  mid: () => { const al = fighters.filter(f => f.alive); simSend({ type: 'gift', user: al.length ? { id: pick(al).p.id, name: '' } : randUser(), gift: 'Donut', count: 1, diamonds: 30 }); },
  big: () => { const al = fighters.filter(f => f.alive); simSend({ type: 'gift', user: al.length ? { id: pick(al).p.id, name: '' } : randUser(), gift: 'Lion', count: 1, diamonds: 299 }); },
};
let storm = null;
function toggleStorm() {
  const btn = document.getElementById('stormBtn');
  if (storm) { clearInterval(storm); storm = null; btn.textContent = '🤖 Start bot crowd'; return; }
  btn.textContent = '⏹ Stop bot crowd';
  storm = setInterval(() => {
    const r = Math.random();
    if (S.phase === 'join' && r < .35) SIM.join1();
    else if (r < .75) { const al = fighters.filter(f => f.alive); if (al.length) simSend({ type: 'like', user: { id: pick(al).p.id, name: '' }, count: 1 + Math.floor(Math.random() * 8) }); }
    else if (r < .8) SIM.share(); else if (r < .84) SIM.follow(); else if (r < .97) SIM.rose(); else if (r < .995) SIM.mid(); else SIM.big();
  }, 260);
}
if (CFG.sim) {
  S.mode = 'sim';
  document.getElementById('sim').style.display = 'block';
  document.querySelectorAll('#sim button').forEach(b => b.onclick = () => b.dataset.t === 'storm' ? toggleStorm() : SIM[b.dataset.t]());
  addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    if (k === 'j') SIM.join1(); else if (k === 'c') SIM.comment(); else if (k === 'l') SIM.likes(); else if (k === 'f') SIM.follow();
    else if (k === 's') SIM.share(); else if (k === 'g') SIM.rose(); else if (k === 'm') SIM.big(); else if (k === 'b') toggleStorm();
    else if (k === 'r') newRound();
  });
  { const box = document.getElementById('sim'), h = box.querySelector('h3'), t = h.textContent;
    const set = min => { box.classList.toggle('min', min); h.textContent = (min ? '▸ ' : '▾ ') + t; };
    h.onclick = () => set(!box.classList.contains('min')); set(!!window.TIKTOK_HOSTED); }
  if (Q.has('auto')) toggleStorm();
}
window.lastStand = { handle, state: S, sim: SIM, fighters: () => fighters };
})();
