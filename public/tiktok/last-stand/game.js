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
  teams: Q.get('mode') === 'teams',          // ?mode=teams: red vs blue
  bossCoins: Math.max(1, +Q.get('boss') || 300),   // a gift worth this many coins spawns the streamer boss
  bossSecs: 45,
};
const TEAM = [{ name: 'RED', col: '#ef4444', dark: '#7f1d1d' }, { name: 'BLUE', col: '#3b82f6', dark: '#1e3a8a' }];
const teamWins = [0, 0];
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
const S = { boss: null, bossQueued: null, shake: 0, phase: 'join', t: CFG.joinSecs, fightT: 0, zone: AR.r, round: 1, connected: false, mode: 'live', note: '', username: '', viewers: 0, lastWinner: null, totalLikes: 0 };
const players = new Map();     // every viewer we've seen: wins, kills, etc.
let fighters = [];             // fighters in this round
const feed = [], parts = [], floats = [], banners = [];
let loot = [], lootT = 8;   // health packs and weapon crates that drop into the arena
const COLORS = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#06b6d4', '#3b82f6', '#8b5cf6', '#d946ef', '#ec4899', '#84cc16', '#f43f5e'];

function player(u) {
  const id = String(u.id || u.uniqueId || u.name || '?');
  let p = players.get(id);
  if (!p) { p = { id, name: String(u.name || u.nickname || u.uniqueId || 'viewer').slice(0, 16), wins: 0, kills: 0, col: COLORS[players.size % COLORS.length], f: null, img: null }; players.set(id, p); }
  if (u.avatar && !p.img && /^https:/.test(u.avatar)) { const im = new Image(); im.crossOrigin = 'anonymous'; im.referrerPolicy = 'no-referrer'; im.onload = () => { p.img = im; }; im.src = u.avatar; p.img = false; }
  return p;
}
function spawn(p) {
  if (p.f && p.f.alive) return p.f;
  if (fighters.filter(f => f.alive).length >= CFG.maxFighters) return null;
  const a = rnd(0, TAU), d = Math.sqrt(Math.random()) * (AR.r - 60);
  const team = !CFG.teams ? -1 : p.team != null ? p.team : (fighters.filter(x => x.alive && x.team === 0).length <= fighters.filter(x => x.alive && x.team === 1).length ? 0 : 1);
  if (CFG.teams) p.team = team;
  const f = { team, p, x: AR.x + Math.cos(a) * d, y: AR.y + Math.sin(a) * d, vx: 0, vy: 0, hp: 100, max: 100, tier: 0, alive: true, cool: rnd(0, .5), swing: 0, face: rnd(0, TAU), shield: 0, speed: 0, mega: 0, hit: 0, wob: rnd(0, TAU), kills: 0, spawnT: 0.6 };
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
  if (fighters.filter(f => f.alive).length < 2 || (CFG.teams && new Set(fighters.filter(f => f.alive).map(f => f.team)).size < 2)) { S.t = 10; return; }   // wait for more fighters
  if (S.bossQueued) { const q = S.bossQueued; S.bossQueued = null; setTimeout(() => spawnBoss(q), 3000); }
  S.phase = 'fight'; S.fightT = 0; S.zone = AR.r;
  banner('FIGHT!', `${fighters.length} fighters`, '#f43f5e'); beep(220, .4, 'sawtooth', .06);
}
function endTeamRound(t) {
  S.phase = 'win'; S.t = CFG.winSecs; S.boss = null;
  if (t >= 0) { teamWins[t]++; fighters.filter(f => f.team === t).forEach(f => f.p.wins++); S.lastWinner = { name: TEAM[t].name + ' TEAM', kills: 0, col: TEAM[t].col }; banner(`${TEAM[t].name} TEAM WINS`, `round ${S.round} · ${TEAM[0].name} ${teamWins[0]} - ${teamWins[1]} ${TEAM[1].name}`, TEAM[t].col); window.HYPE && HYPE.celebrate(); }
  else banner('DRAW', 'nobody survived', '#94a3b8');
  [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => beep(f, .25, 'triangle', .05), i * 120));
}
function endRound(w) {
  S.phase = 'win'; S.t = CFG.winSecs; S.boss = null;
  if (w) { w.p.wins++; S.lastWinner = { name: w.p.name, kills: w.kills, col: w.p.col }; banner('🏆 ' + w.p.name, `wins round ${S.round} with ${w.kills} KOs`, '#facc15'); window.HYPE && HYPE.celebrate(); }
  else banner('DRAW', 'nobody survived', '#94a3b8');
  [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => beep(f, .25, 'triangle', .05), i * 120));
}
function newRound() {
  S.round++; S.phase = 'join'; S.t = CFG.joinSecs; S.zone = AR.r; loot = []; lootT = 8; S.boss = null;
  const back = fighters.map(f => f.p); fighters = [];
  back.forEach(p => { p.f = null; spawn(p); });     // last round's fighters are back in automatically
  banner('ROUND ' + S.round, CFG.teams ? 'comment 1 for RED or 2 for BLUE' : 'comment to join the arena', '#38bdf8');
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
      if (CFG.teams && ev.type === 'comment' && S.phase === 'join') {
        const t = String(ev.text || '').trim().toLowerCase(), pickT = /^(1|red|r)\b/.test(t) ? 0 : /^(2|blue|b)\b/.test(t) ? 1 : null;
        if (pickT != null && p.team !== pickT) { p.team = pickT; if (f) { f.team = pickT; addFeed(`${p.name} switched to ${TEAM[pickT].name}`, TEAM[pickT].col); } }
      }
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
      if (coins >= CFG.bossCoins && !S.boss && S.phase !== 'win') { if (S.phase === 'fight') spawnBoss(p); else { S.bossQueued = p; addFeed(`${p.name} called the BOSS for the fight!`, '#f43f5e'); } }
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

// ---------------- the streamer boss ----------------
function spawnBoss(by) {
  const n = fighters.filter(f => f.alive).length;
  const name = S.username ? '@' + S.username : 'THE STREAMER';
  S.boss = { name, x: AR.x, y: AR.y - AR.r - 80, tx: AR.x, ty: AR.y, hp: 300 + n * 30, max: 300 + n * 30, cool: 1.5, slam: 0, t: CFG.bossSecs, hit: 0, by: by.name, dmg: new Map(), drop: 1 };
  banner('⚠ BOSS: ' + name, `${by.name} unleashed the streamer! Everyone attack!`, '#f43f5e');
  addFeed(`${by.name} spawned the BOSS 👑`, '#f43f5e'); beep(70, 1, 'sawtooth', .08); S.shake = 14;
}
function bossStep(dt, alive) {
  const B = S.boss; if (!B) return;
  if (B.drop > 0) { B.drop = Math.max(0, B.drop - dt * 1.4); B.y = AR.y - (AR.r + 80) * B.drop; if (B.drop === 0) { S.shake = 16; burst(B.x, B.y, '#f43f5e', 40); alive.forEach(f => { const d = Math.hypot(f.x - B.x, f.y - B.y); if (d < 160) { f.vx += (f.x - B.x) / d * 500; f.vy += (f.y - B.y) / d * 500; } }); } return; }
  B.t -= dt; B.cool -= dt; B.slam = Math.max(0, B.slam - dt * 2.5); B.hit = Math.max(0, B.hit - dt * 5);
  if (B.t <= 0) { S.boss = null; banner('THE BOSS ESCAPED', 'gift again to bring them back', '#94a3b8'); addFeed('The boss got away…', '#94a3b8'); return; }
  if (alive.length) { let cx2 = 0, cy2 = 0; alive.forEach(f => { cx2 += f.x; cy2 += f.y; }); cx2 /= alive.length; cy2 /= alive.length; const dx = cx2 - B.x, dy = cy2 - B.y, d = Math.hypot(dx, dy) || 1; if (d > 40) { B.x += dx / d * 55 * dt; B.y += dy / d * 55 * dt; } }
  const dd = Math.hypot(B.x - AR.x, B.y - AR.y), lim = AR.r - 70; if (dd > lim) { B.x = AR.x + (B.x - AR.x) / dd * lim; B.y = AR.y + (B.y - AR.y) / dd * lim; }
  if (B.cool <= 0) { // ground slam: hits everyone close by
    B.cool = 1.6; B.slam = 1; S.shake = Math.max(S.shake, 8); beep(60, .35, 'sawtooth', .07);
    alive.forEach(f => { const d = Math.hypot(f.x - B.x, f.y - B.y); if (d < 150) { damage(f, 20, null, false, true); f.vx += (f.x - B.x) / (d || 1) * 420; f.vy += (f.y - B.y) / (d || 1) * 420; } });
  }
}
function hitBoss(f) {
  const B = S.boss, T = TIERS[f.tier]; f.cool = T.cd; f.swing = 1;
  const dmg = T.dmg * (f.mega > 0 ? 1.4 : 1) * rnd(.85, 1.15); B.hp -= dmg; B.hit = 1; B.dmg.set(f.p, (B.dmg.get(f.p) || 0) + dmg);
  if (Math.random() < .3) burst(B.x + rnd(-30, 30), B.y + rnd(-40, 10), '#fff', 3);
  if (B.hp <= 0) {
    const top = [...B.dmg.entries()].sort((a, b) => b[1] - a[1])[0];
    S.boss = null; S.shake = 18; burst(B.x, B.y, '#facc15', 60);
    f.tier = MAXT; f.hp = f.max; f.p.kills += 3; f.kills += 3;
    banner('👑 BOSS DEFEATED', `final hit: ${f.p.name}` + (top && top[0] !== f.p ? ` · most damage: ${top[0].name}` : ''), '#facc15');
    addFeed(`${f.p.name} took down the boss! Plasma Blade 💥`, '#facc15'); window.HYPE && HYPE.confetti && HYPE.confetti(B.x, B.y, 120);
    [392, 523, 659, 784].forEach((q, i) => setTimeout(() => beep(q, .3, 'triangle', .06), i * 110));
  }
}

// ---------------- simulation ----------------
function step(dt) {
  if (S.phase === 'join') { S.t -= dt; if (S.t <= 0) startFight(); }
  else if (S.phase === 'win') { S.t -= dt; if (S.t <= 0) newRound(); }
  else {
    S.fightT += dt;
    if (S.fightT > CFG.shrinkAfter) S.zone = Math.max(70, S.zone - dt * 9);
    lootT -= dt;
    if (lootT <= 0 && loot.length < 4) { lootT = rnd(6, 10); const a = rnd(0, TAU), d = Math.sqrt(Math.random()) * Math.min(S.zone - 40, AR.r - 70); loot.push({ x: AR.x + Math.cos(a) * d, y: AR.y + Math.sin(a) * d, kind: Math.random() < .55 ? 'hp' : 'crate', z: 420, t: 0 }); beep(500, .15, 'triangle', .03); }
    const alive = fighters.filter(f => f.alive);
    if (CFG.teams) { const ts = new Set(alive.map(f => f.team)); if (ts.size <= 1) endTeamRound(alive.length ? alive[0].team : -1); }
    else if (alive.length <= 1) endRound(alive[0]);
  }
  const alive = fighters.filter(f => f.alive);
  if (S.phase === 'fight') bossStep(dt, alive); else S.boss = null;
  for (const f of alive) {
    f.spawnT = Math.max(0, f.spawnT - dt); f.cool -= dt; f.swing = Math.max(0, f.swing - dt * 4); f.hit = Math.max(0, f.hit - dt * 5);
    f.shield = Math.max(0, f.shield - dt); f.speed = Math.max(0, f.speed - dt); f.mega = Math.max(0, f.mega - dt);
    if (f.mega <= 0 && f.max > 100) { f.max = 100; f.hp = Math.min(f.hp, 100); }
    const T = TIERS[f.tier], sp = (f.speed > 0 ? 190 : 120) * (f.mega > 0 ? 1.1 : 1);
    let tx = AR.x, ty = AR.y;
    if (S.phase === 'fight') {
      let best = null, bd = 1e9;
      for (const o of alive) if (o !== f && (!CFG.teams || o.team !== f.team)) { const d = (o.x - f.x) ** 2 + (o.y - f.y) ** 2; if (d < bd) { bd = d; best = o; } }
      const want = loot.filter(l => l.z <= 0 && (l.kind === 'crate' ? f.tier < MAXT : f.hp < f.max * .55));
      let lt = null, ld = 1e9; for (const l of want) { const d = (l.x - f.x) ** 2 + (l.y - f.y) ** 2; if (d < ld) { ld = d; lt = l; } }
      if (lt && (!best || ld < bd * .8)) { tx = lt.x; ty = lt.y; f.face = Math.atan2(ty - f.y, tx - f.x); best = null; }
      if (S.boss && S.boss.drop === 0 && !lt) { // everyone gangs up on the boss
        const B = S.boss, d = Math.hypot(B.x - f.x, B.y - f.y); best = null; tx = B.x; ty = B.y; f.face = Math.atan2(B.y - f.y, B.x - f.x);
        if (d < TIERS[f.tier].reach + 95) { tx = f.x; ty = f.y; if (f.cool <= 0) hitBoss(f); }
      }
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
  for (let i = loot.length - 1; i >= 0; i--) {
    const l = loot[i]; l.t += dt; if (l.z > 0) { l.z = Math.max(0, l.z - dt * 700); if (l.z === 0) burst(l.x, l.y, '#e5d3b3', 10); continue; }
    const g = alive.find(f => (f.x - l.x) ** 2 + (f.y - l.y) ** 2 < 36 * 36);
    if (g) { loot.splice(i, 1); burst(l.x, l.y, l.kind === 'hp' ? '#4ade80' : '#facc15', 16);
      if (l.kind === 'hp') { const h = Math.min(g.max - g.hp, 45); g.hp += h; float(g.x, g.y - 64, '+' + Math.round(h) + ' HP', '#4ade80'); beep(700, .12, 'sine', .05); }
      else { g.tier = Math.min(MAXT, g.tier + 1); float(g.x, g.y - 64, TIERS[g.tier].name.toUpperCase(), TIERS[g.tier].col); addFeed(`${g.p.name} found a ${TIERS[g.tier].name}`, TIERS[g.tier].col); beep(880, .12, 'triangle', .05); } }
    else if (S.phase === 'fight' && Math.hypot(l.x - AR.x, l.y - AR.y) > S.zone) loot.splice(i, 1);
  }
  S.shake = Math.max(0, S.shake - dt * 30);
  for (let i = parts.length - 1; i >= 0; i--) { const q = parts[i]; q.t -= dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= .9; q.vy *= .9; if (q.t <= 0) parts.splice(i, 1); }
  for (let i = floats.length - 1; i >= 0; i--) { floats[i].t -= dt; floats[i].y -= 50 * dt; if (floats[i].t <= 0) floats.splice(i, 1); }
  for (let i = banners.length - 1; i >= 0; i--) { banners[i].t -= dt; if (banners[i].t <= 0) banners.splice(i, 1); }
  for (let i = feed.length - 1; i >= 0; i--) { feed[i].t -= dt; if (feed[i].t <= 0) feed.splice(i, 1); }
}
const rad = f => (f.mega > 0 ? 42 : 31);
function attack(f, o) {
  const T = TIERS[f.tier]; f.cool = T.cd; f.swing = 1;
  const dmg = T.dmg * (f.mega > 0 ? 1.4 : 1) * rnd(.85, 1.15);
  damage(o, dmg, f);
  const a = Math.atan2(o.y - f.y, o.x - f.x); o.vx += Math.cos(a) * 160; o.vy += Math.sin(a) * 160;
  if (Math.random() < .25) beep(180 + f.tier * 60, .05, 'square', .02);
}
function damage(o, dmg, by, zone, boss) {
  if (!o.alive || o.spawnT > 0) return;
  if (o.shield > 0 && !zone) { if (Math.random() < .5) float(o.x, o.y - 50, 'BLOCK', '#a78bfa'); return; }
  o.hp -= dmg; o.hit = 1; if (dmg >= 14) S.shake = Math.max(S.shake, 6);
  if (!zone && dmg >= 6) burst(o.x, o.y, '#fff', 3);
  if (o.hp <= 0) {
    o.alive = false; o.hp = 0; burst(o.x, o.y, o.p.col, 26); S.shake = Math.max(S.shake, 9); floats.push({ x: o.x, y: o.y - 30, text: '💀', col: '#fff', t: 1.2 });
    if (by) { by.kills++; by.p.kills++; addFeed(`${by.p.name} ⚔ ${o.p.name}`, by.p.col); if (by.kills === 3 || by.kills === 5 || by.kills === 10) banner(`${by.kills} KO STREAK`, by.p.name, '#f97316'); }
    else addFeed(boss ? `${o.p.name} was crushed by the boss` : `${o.p.name} fell to the zone`, '#ef4444');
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
  const tc = f.team >= 0 ? TEAM[f.team].col : f.p.col;
  const r = rad(f), T = TIERS[f.tier], sc = r / 22;
  const moving = Math.hypot(f.vx, f.vy) > 25, step = moving ? Math.sin(time * 14 + f.wob) : 0;
  cx.save(); cx.translate(f.x, f.y);
  if (f.spawnT > 0) cx.globalAlpha = 1 - f.spawnT;
  cx.fillStyle = '#0007'; cx.beginPath(); cx.ellipse(0, 20 * sc, 22 * sc, 9 * sc, 0, 0, TAU); cx.fill();
  if (f.mega > 0) { cx.fillStyle = '#22d3ee2e'; cx.beginPath(); cx.arc(0, 0, r + 18 + Math.sin(time * 8) * 4, 0, TAU); cx.fill(); }
  const dir = Math.cos(f.face) >= 0 ? 1 : -1;   // which side the fighter faces
  cx.scale(sc, sc);
  // legs
  cx.strokeStyle = '#1e1b2e'; cx.lineWidth = 7; cx.lineCap = 'round';
  cx.beginPath(); cx.moveTo(-6, 8); cx.lineTo(-7 - step * 5, 19); cx.moveTo(6, 8); cx.lineTo(7 + step * 5, 19); cx.stroke();
  // body (tunic in the player's colour, a belt and a shoulder plate)
  const hitc = f.hit > .7;
  cx.fillStyle = hitc ? '#fff' : tc; cx.beginPath(); cx.roundRect(-12, -10, 24, 22, 8); cx.fill();
  cx.fillStyle = hitc ? '#fff' : shade(tc); cx.fillRect(-12, 3, 24, 4);
  cx.fillStyle = '#cbd5e1'; cx.beginPath(); cx.ellipse(-11 * dir, -7, 6, 4, 0, 0, TAU); cx.fill();
  // back arm
  cx.strokeStyle = shade(tc); cx.lineWidth = 6; cx.beginPath(); cx.moveTo(-9 * dir, -5); cx.lineTo(-14 * dir, 4 + step * 2); cx.stroke();
  // weapon arm: swings toward the target when attacking
  const sw = f.swing > 0 ? Math.sin((1 - f.swing) * Math.PI) * 1.9 - 1 : -.6;
  cx.save(); cx.translate(9 * dir, -4); cx.rotate(f.face + sw * dir);
  cx.strokeStyle = tc; cx.lineWidth = 6; cx.beginPath(); cx.moveTo(0, 0); cx.lineTo(10, 0); cx.stroke();
  cx.fillStyle = '#f1c27d'; cx.beginPath(); cx.arc(11, 0, 3.5, 0, TAU); cx.fill();
  cx.translate(11, 0);
  if (f.tier === 0) { cx.fillStyle = '#f1c27d'; cx.beginPath(); cx.arc(2, 0, 5, 0, TAU); cx.fill(); }
  else {
    if (f.tier === MAXT) { cx.shadowColor = T.col; cx.shadowBlur = 18; }
    cx.strokeStyle = '#4b3621'; cx.lineWidth = 4; cx.beginPath(); cx.moveTo(-3, 0); cx.lineTo(5, 0); cx.stroke();   // handle
    cx.fillStyle = T.col; cx.strokeStyle = T.col;
    if (f.tier === 1) { cx.beginPath(); cx.moveTo(5, -3); cx.lineTo(19, 0); cx.lineTo(5, 3); cx.fill(); }
    else if (f.tier === 2 || f.tier === MAXT) { cx.fillRect(4, -6, 3, 12); cx.beginPath(); cx.moveTo(7, -3); cx.lineTo(7 + T.len * .8, -2); cx.lineTo(10 + T.len * .8, 0); cx.lineTo(7 + T.len * .8, 2); cx.lineTo(7, 3); cx.fill(); }
    else if (f.tier === 3) { cx.lineWidth = 4; cx.strokeStyle = '#6b4f2e'; cx.beginPath(); cx.moveTo(5, 0); cx.lineTo(30, 0); cx.stroke(); cx.beginPath(); cx.moveTo(22, -2); cx.quadraticCurveTo(34, -16, 36, -2); cx.lineTo(36, 2); cx.quadraticCurveTo(34, 16, 22, 2); cx.fill(); }
    else if (f.tier === 4) { cx.lineWidth = 4; cx.strokeStyle = '#6b4f2e'; cx.beginPath(); cx.moveTo(5, 0); cx.lineTo(32, 0); cx.stroke(); cx.beginPath(); cx.roundRect(28, -11, 14, 22, 3); cx.fill(); }
    cx.shadowBlur = 0;
  }
  if (f.swing > .3 && f.tier > 0) { cx.strokeStyle = T.col + '88'; cx.lineWidth = 3; cx.beginPath(); cx.arc(0, 0, T.len * .9, -.9, .9); cx.stroke(); }   // swing trail
  cx.restore();
  // head: the viewer's TikTok photo when we have it, inside a helmet rim
  const hy = -20;
  if (f.p.img) { cx.save(); cx.beginPath(); cx.arc(0, hy, 11, 0, TAU); cx.clip(); cx.drawImage(f.p.img, -11, hy - 11, 22, 22); cx.restore(); }
  else { cx.fillStyle = '#f1c27d'; cx.beginPath(); cx.arc(0, hy, 11, 0, TAU); cx.fill(); cx.fillStyle = '#1e1b2e'; cx.beginPath(); cx.arc(4 * dir, hy - 1, 1.8, 0, TAU); cx.arc(-1 * dir, hy - 1, 1.8, 0, TAU); cx.fill(); }
  cx.strokeStyle = f.tier >= 3 ? T.col : '#94a3b8'; cx.lineWidth = 3.5; cx.beginPath(); cx.arc(0, hy, 12, Math.PI * 1.05, Math.PI * 1.95); cx.stroke();
  if (f.tier >= 4) { cx.fillStyle = T.col; cx.beginPath(); cx.moveTo(-3, hy - 13); cx.lineTo(0, hy - 22); cx.lineTo(3, hy - 13); cx.fill(); }   // crest
  cx.setTransform(1, 0, 0, 1, 0, 0); cx.translate(f.x + shakeX, f.y + shakeY); if (f.spawnT > 0) cx.globalAlpha = 1 - f.spawnT;
  if (f.shield > 0) { cx.strokeStyle = `rgba(167,139,250,${.5 + .3 * Math.sin(time * 10)})`; cx.lineWidth = 4; cx.beginPath(); cx.arc(0, -4 * sc, r + 12, 0, TAU); cx.stroke(); }
  if (f.speed > 0) { cx.strokeStyle = '#38bdf8aa'; cx.lineWidth = 3; for (let k = 0; k < 3; k++) { cx.beginPath(); cx.moveTo(-dir * (r + 6 + k * 9), -8 + k * 8); cx.lineTo(-dir * (r + 20 + k * 9), -8 + k * 8); cx.stroke(); } }
  // name tag + health bar (+ KO count)
  const top = -r * 1.95 - 30;
  const tw = Math.max(70, Math.min(180, f.p.name.length * 13 + 26 + (f.kills ? 36 : 0)));
  cx.fillStyle = '#0b1020d9'; rr(-tw / 2, top, tw, 26, 7); cx.fill();
  cx.fillStyle = tc; rr(-tw / 2, top, 6, 26, 3); cx.fill();
  text(f.p.name, (f.kills ? -14 : 3), top + 19, 17, '#fff', 'center', 800);
  if (f.kills) text('💀' + f.kills, tw / 2 - 20, top + 19, 15, '#fca5a5', 'center', 800);
  cx.fillStyle = '#0009'; rr(-tw / 2, top + 30, tw, 8, 4); cx.fill();
  const hpc = f.hp / f.max > .5 ? '#22c55e' : f.hp / f.max > .25 ? '#eab308' : '#ef4444';
  cx.fillStyle = hpc; rr(-tw / 2, top + 30, tw * clamp(f.hp / f.max, 0, 1), 8, 4); cx.fill();
  if (f.tier > 0) { cx.fillStyle = T.col; cx.beginPath(); cx.arc(tw / 2 + 4, top + 34, 9, 0, TAU); cx.fill(); text(String(f.tier), tw / 2 + 4, top + 39, 13, '#111'); }
  cx.restore(); cx.setTransform(1, 0, 0, 1, 0, 0); cx.translate(shakeX, shakeY);
}
function drawBoss(time) {
  const B = S.boss; if (!B) return;
  const y = B.y, R = 70;
  cx.save(); cx.translate(B.x, y);
  if (B.drop === 0) { cx.fillStyle = '#0008'; cx.beginPath(); cx.ellipse(0, 62, 80, 26, 0, 0, TAU); cx.fill(); }
  if (B.slam > 0) { cx.strokeStyle = `rgba(244,63,94,${B.slam})`; cx.lineWidth = 8; cx.beginPath(); cx.ellipse(0, 50, 150 * (1.2 - B.slam * .2), 60 * (1.2 - B.slam * .2), 0, 0, TAU); cx.stroke(); }
  const pulse = 1 + Math.sin(time * 4) * .03; cx.scale(pulse, pulse);
  cx.fillStyle = '#f43f5e33'; cx.beginPath(); cx.arc(0, 0, R + 26, 0, TAU); cx.fill();
  // armoured body
  cx.fillStyle = B.hit > .6 ? '#fff' : '#1f2937'; cx.beginPath(); cx.roundRect(-46, -20, 92, 74, 22); cx.fill();
  cx.fillStyle = '#f43f5e'; cx.fillRect(-46, 18, 92, 8);
  cx.fillStyle = '#9ca3af'; cx.beginPath(); cx.ellipse(-50, -10, 22, 16, 0, 0, TAU); cx.ellipse(50, -10, 22, 16, 0, 0, TAU); cx.fill();
  // fists
  cx.fillStyle = '#374151'; const sl = B.slam > 0 ? B.slam * 18 : Math.sin(time * 3) * 4; cx.beginPath(); cx.arc(-62, 30 + sl, 17, 0, TAU); cx.arc(62, 30 + sl, 17, 0, TAU); cx.fill();
  // head with a crown
  cx.fillStyle = '#f1c27d'; cx.beginPath(); cx.arc(0, -46, 30, 0, TAU); cx.fill();
  cx.fillStyle = '#111'; cx.beginPath(); cx.arc(-10, -48, 4, 0, TAU); cx.arc(10, -48, 4, 0, TAU); cx.fill();
  cx.strokeStyle = '#111'; cx.lineWidth = 4; cx.beginPath(); cx.moveTo(-17, -58); cx.lineTo(-4, -53); cx.moveTo(17, -58); cx.lineTo(4, -53); cx.stroke();
  cx.fillStyle = '#facc15'; cx.beginPath(); cx.moveTo(-26, -70); cx.lineTo(-26, -96); cx.lineTo(-13, -82); cx.lineTo(0, -102); cx.lineTo(13, -82); cx.lineTo(26, -96); cx.lineTo(26, -70); cx.closePath(); cx.fill();
  cx.restore();
  // name + big health bar
  const w = 300, ty = y - 150;
  cx.fillStyle = '#0b1020e6'; rr(B.x - w / 2, ty, w, 52, 12); cx.fill(); cx.strokeStyle = '#f43f5e'; cx.lineWidth = 3; cx.stroke();
  text('👑 ' + B.name, B.x, ty + 24, 22, '#fff', 'center', 900);
  cx.fillStyle = '#0009'; rr(B.x - w / 2 + 10, ty + 32, w - 20, 12, 6); cx.fill();
  cx.fillStyle = '#f43f5e'; rr(B.x - w / 2 + 10, ty + 32, (w - 20) * clamp(B.hp / B.max, 0, 1), 12, 6); cx.fill();
  if (B.drop === 0) text(`${Math.ceil(B.t)}s`, B.x + w / 2 - 6, ty - 8, 20, '#fca5a5', 'right', 800);
}
function drawLoot(l, time) {
  const y = l.y - l.z, bob = l.z > 0 ? 0 : Math.sin(time * 4 + l.x) * 3;
  cx.fillStyle = '#0006'; cx.beginPath(); cx.ellipse(l.x, l.y + 12, 16 * (1 - l.z / 600), 6, 0, 0, TAU); cx.fill();
  cx.save(); cx.translate(l.x, y - 6 + bob);
  if (l.kind === 'hp') { cx.fillStyle = '#f8fafc'; cx.beginPath(); cx.roundRect(-15, -12, 30, 24, 6); cx.fill(); cx.fillStyle = '#ef4444'; cx.fillRect(-3.5, -9, 7, 18); cx.fillRect(-9, -3.5, 18, 7); }
  else { cx.fillStyle = '#8b5a2b'; cx.beginPath(); cx.roundRect(-16, -13, 32, 26, 4); cx.fill(); cx.strokeStyle = '#facc15'; cx.lineWidth = 3; cx.strokeRect(-16, -13, 32, 26); cx.beginPath(); cx.moveTo(-16, -13); cx.lineTo(16, 13); cx.moveTo(16, -13); cx.lineTo(-16, 13); cx.stroke(); }
  if (l.z <= 0) { cx.strokeStyle = (l.kind === 'hp' ? '#4ade80' : '#facc15') + '99'; cx.lineWidth = 2; cx.beginPath(); cx.arc(0, 0, 24 + Math.sin(time * 5) * 3, 0, TAU); cx.stroke(); }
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
  const tn = t => fighters.filter(f => f.alive && f.team === t).length;
  if (S.phase === 'join') { msg = `JOIN NOW · ${Math.ceil(S.t)}s`; sub = CFG.teams ? `💬 Comment 1 for 🔴 RED (${tn(0)}) or 2 for 🔵 BLUE (${tn(1)})` : `💬 Comment anything to spawn in  ·  ${alive} ready`; col = '#38bdf8'; }
  else if (S.phase === 'fight' && CFG.teams) { msg = `🔴 ${tn(0)}  vs  ${tn(1)} 🔵`; sub = S.boss ? '👑 BOSS FIGHT: everyone attack!' : S.zone < AR.r ? '⚠ The zone is closing!' : `Round ${S.round}  ·  ${TEAM[0].name} ${teamWins[0]} - ${teamWins[1]} ${TEAM[1].name}`; col = '#f43f5e'; }
  else if (S.phase === 'fight') { msg = `⚔ ${alive} LEFT STANDING`; sub = S.boss ? '👑 BOSS FIGHT: everyone attack!' : S.zone < AR.r ? '⚠ The zone is closing!' : `Round ${S.round}  ·  ❤️ like to heal  ·  🎁 gift to upgrade`; col = '#f43f5e'; }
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
  const tips = [['💬', 'Comment', 'spawn in'], ['❤️', 'Like', 'heal'], ['🎁', 'Gift', CFG.bossCoins + '+ = BOSS'], ['➕', 'Follow', 'shield'], ['↗️', 'Share', 'speed']];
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

let last = performance.now(), shakeX = 0, shakeY = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now; const time = now / 1000;
  step(dt);
  shakeX = S.shake ? rnd(-S.shake, S.shake) : 0; shakeY = S.shake ? rnd(-S.shake, S.shake) : 0;
  cx.setTransform(1, 0, 0, 1, 0, 0); cx.drawImage(floor, 0, 0); cx.translate(shakeX, shakeY);
  for (const l of loot) drawLoot(l, time);
  for (const q of parts) { cx.globalAlpha = Math.min(1, q.t * 2); cx.fillStyle = q.col; cx.beginPath(); cx.arc(q.x, q.y, q.r, 0, TAU); cx.fill(); } cx.globalAlpha = 1;
  const alive = fighters.filter(f => f.alive).sort((a, b) => a.y - b.y);
  for (const f of alive) drawFighter(f, time);
  drawBoss(time);
  cx.setTransform(1, 0, 0, 1, 0, 0);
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
  boss: () => { const al = fighters.filter(f => f.alive); simSend({ type: 'gift', user: al.length ? { id: pick(al).p.id, name: '' } : randUser(), gift: 'Universe', count: 1, diamonds: CFG.bossCoins }); },
  red: () => simSend({ type: 'comment', user: randUser(), text: '1' }),
  blue: () => simSend({ type: 'comment', user: randUser(), text: '2' }),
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
