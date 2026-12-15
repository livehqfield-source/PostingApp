// Bomb Run LIVE: a 3D obstacle course for TikTok LIVE.
// A runner carries a lit bomb through 10 levels in the sky. Each level has a fuse: reach the checkpoint
// before it burns down or the bomb explodes and the runner is sent back a level. Likes make the runner
// faster; gifts help (boost, extra time, shield, skips) or sabotage (drop the bomb, freeze, back a level, detonate).
// All 3D models are built with Sculta from ../../models/*.sculta (see build-models.sh).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const CFG = window.BOMB_RUN_CONFIG;
const FX = window.BOMB_RUN_EFFECTS;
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
const LEN = CFG.levelLength, COURSE = CFG.levels * LEN;
const $ = id => document.getElementById(id);

// ---------------- stage scaling (always 1080x1920, scaled to the window) ----------------
const stage = $('stage');
function fitStage() {
  const s = Math.min(innerWidth / 1080, innerHeight / 1920);
  stage.style.transform = `translate(-50%,-50%) scale(${s})`;
  stage.style.transformOrigin = '50% 50%';
}
addEventListener('resize', fitStage); fitStage();

// ---------------- renderer / scene ----------------
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: Q.has('shot') });
renderer.setPixelRatio(1);
renderer.setSize(1080, 1920, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
stage.prepend(renderer.domElement);

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
{ // sky gradient
  const c = document.createElement('canvas'); c.width = 4; c.height = 512;
  const x = c.getContext('2d'), gr = x.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, '#2b5fd9'); gr.addColorStop(0.55, '#7fb6ff'); gr.addColorStop(0.8, '#ffd6a8'); gr.addColorStop(1, '#ffb489');
  x.fillStyle = gr; x.fillRect(0, 0, 4, 512);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  scene.background = tex;
}
scene.fog = new THREE.Fog(0xbcd6ff, 40, 150);

const camera = new THREE.PerspectiveCamera(58, 1080 / 1920, 0.1, 400);
scene.add(new THREE.HemisphereLight(0xdfefff, 0x8a6f5a, 1.2));
const sun = new THREE.DirectionalLight(0xfff2dd, 2.4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 80 });
scene.add(sun, sun.target);

// ---------------- models ----------------
const loader = new GLTFLoader();
const MODELS = ['bomb', 'runner_body', 'runner_leg', 'runner_arm', 'track', 'hurdle', 'crate', 'cone', 'spinner', 'spinner_arm', 'gate', 'tower', 'island'];
const M = {};
await Promise.all(MODELS.map(n => loader.loadAsync(`models/${n}.glb`).then(g => {
  g.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  M[n] = g.scene;
})));
const clone = n => M[n].clone(true);

// ---------------- course ----------------
const world = new THREE.Group(); scene.add(world);
const spinners = [];
const obstacles = [];      // {z (distance), type}
const zOf = d => -d;        // course distance -> world z (the course runs toward -z)

for (let d = -10; d < COURSE + 30; d += 10) {           // track tiles, 10 m each
  const t = clone('track'); t.position.z = zOf(d + 5); world.add(t);
}
const OB_TYPES = ['hurdle', 'crate', 'spinner', 'hurdle', 'cones'];
for (let L = 0; L < CFG.levels; L++) {
  for (let k = 1; k <= 4; k++) {
    const d = L * LEN + k * (LEN / 5) + 2;
    const type = OB_TYPES[(L * 2 + k) % OB_TYPES.length];
    if (type === 'cones') {                         // a slalom of cones: decoration, no jump
      for (let j = 0; j < 4; j++) { const c = clone('cone'); c.position.set(j % 2 ? 1.2 : -1.2, 0, zOf(d + j * 1.6)); world.add(c); }
      continue;
    }
    const o = clone(type); o.position.z = zOf(d); world.add(o);
    if (type === 'crate') o.rotation.y = (L + k) * 0.4;
    if (type === 'spinner') {
      o.position.x = 0;
      const arm = clone('spinner_arm'); arm.position.set(0, 0.62, zOf(d)); world.add(arm);
      spinners.push({ arm, speed: 1.6 + (L % 3) * 0.5 });
    }
    obstacles.push(d);
  }
  const gate = clone('gate'); gate.position.z = zOf((L + 1) * LEN); world.add(gate);
}
const tower = clone('tower'); tower.position.set(0, -0.2, zOf(COURSE + 22)); world.add(tower);
// floating islands and clouds for depth
const rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
for (let i = 0; i < 46; i++) {
  const isl = clone('island'), side = i % 2 ? 1 : -1;
  isl.position.set(side * (9 + rnd() * 26), -4 - rnd() * 10, zOf(-20 + i * 14 + rnd() * 8));
  isl.scale.setScalar(1 + rnd() * 2.2); isl.rotation.y = rnd() * 6;
  world.add(isl);
}
const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, transparent: true, opacity: 0.9 });
for (let i = 0; i < 40; i++) {
  const g = new THREE.Group(), side = i % 2 ? 1 : -1;
  for (let j = 0; j < 4; j++) {
    const s = new THREE.Mesh(new THREE.SphereGeometry(1.2 + rnd() * 1.2, 14, 10), cloudMat);
    s.position.set(j * 1.5 - 2, rnd() * 0.6, rnd());
    g.add(s);
  }
  g.position.set(side * (14 + rnd() * 30), -12 + rnd() * 22, zOf(i * 17));
  g.scale.setScalar(1 + rnd() * 1.5);
  world.add(g);
}

// ---------------- runner ----------------
const runner = new THREE.Group(); scene.add(runner);
const body = clone('runner_body'); runner.add(body);
const limb = (n, x, y) => { const p = new THREE.Group(); p.position.set(x, y, 0); p.add(clone(n)); runner.add(p); return p; };
const legL = limb('runner_leg', -0.12, 0.88), legR = limb('runner_leg', 0.12, 0.88);
const armL = limb('runner_arm', -0.3, 1.45), armR = limb('runner_arm', 0.3, 1.45);
const bomb = clone('bomb'); scene.add(bomb);
const spark = new THREE.PointLight(0xffa040, 6, 5);
const sparkMesh = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffe080 }));
spark.add(sparkMesh); bomb.add(spark); spark.position.set(0.1, 0.52, -0.1);   // fuse tip (Sculta z-up -> y-up)
const shieldMesh = new THREE.Mesh(new THREE.SphereGeometry(1.25, 32, 20),
  new THREE.MeshStandardMaterial({ color: 0x60c8ff, transparent: true, opacity: 0.22, emissive: 0x2080ff, emissiveIntensity: 0.6, depthWrite: false }));
shieldMesh.position.y = 1.0; runner.add(shieldMesh);
const iceMesh = new THREE.Mesh(new THREE.BoxGeometry(1.3, 2.3, 1.1),
  new THREE.MeshPhysicalMaterial({ color: 0xbfefff, transparent: true, opacity: 0.55, roughness: 0.05, metalness: 0, transmission: 0.3, depthWrite: false }));
iceMesh.position.y = 1.1; runner.add(iceMesh);

// ---------------- effects: particles, explosions ----------------
const parts = [];
const partGeo = new THREE.BoxGeometry(0.16, 0.16, 0.16);
function particles(pos, colors, n, speed, life, gravity = 9) {
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(partGeo, new THREE.MeshBasicMaterial({ color: colors[i % colors.length], transparent: true }));
    m.position.copy(pos);
    const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9 + 0.2, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.4 + Math.random()));
    scene.add(m); parts.push({ m, v, life, max: life, gravity, spin: Math.random() * 10 });
  }
}
const booms = [];
function explosion(pos, big = 1) {
  const fire = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), new THREE.MeshBasicMaterial({ color: 0xffa020, transparent: true }));
  const smoke = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshStandardMaterial({ color: 0x333333, transparent: true, roughness: 1 }));
  const light = new THREE.PointLight(0xff8a30, 60 * big, 30 * big);
  fire.position.copy(pos); smoke.position.copy(pos); light.position.copy(pos);
  scene.add(fire, smoke, light);
  booms.push({ fire, smoke, light, t: 0, big });
  particles(pos, [0xff5a1f, 0xffc53d, 0x222222, 0xffffff], 70 * big, 11 * big, 1.6);
  shake = 0.9 * big; flash(0.85);
  sfx.boom(big);
}
let fireT = 0;
function updateFx(dt) {
  // HYPE MODE: the runner leaves a fire trail
  if (window.HYPE && HYPE.level() === 3 && (fireT -= dt) <= 0) {
    fireT = 0.05; particles(runner.position.clone().add(new THREE.Vector3(0, 0.5, 0.5)), [0xff3d1f, 0xffa31a, 0xffe14d], 2, 1.6, 0.5, -1.5);
  }
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]; p.life -= dt;
    if (p.life <= 0) { scene.remove(p.m); p.m.material.dispose(); parts.splice(i, 1); continue; }
    p.v.y -= p.gravity * dt; p.m.position.addScaledVector(p.v, dt);
    p.m.rotation.x += p.spin * dt; p.m.rotation.y += p.spin * dt;
    p.m.material.opacity = Math.min(1, p.life / (p.max * 0.5));
  }
  for (let i = booms.length - 1; i >= 0; i--) {
    const b = booms[i]; b.t += dt;
    const k = b.t / 1.4;
    b.fire.scale.setScalar((0.5 + k * 5) * b.big); b.fire.material.opacity = Math.max(0, 1 - k * 1.4);
    b.smoke.scale.setScalar((0.4 + k * 4.2) * b.big); b.smoke.material.opacity = Math.max(0, 0.8 - k * 0.7);
    b.smoke.position.y += dt * 1.2;
    b.light.intensity = Math.max(0, 60 * b.big * (1 - k * 2));
    if (k >= 1.2) { scene.remove(b.fire, b.smoke, b.light); booms.splice(i, 1); }
  }
}
let shake = 0;
function flash(a) { const f = $('flash'); f.style.transition = 'none'; f.style.opacity = a; requestAnimationFrame(() => { f.style.transition = 'opacity .6s'; f.style.opacity = 0; }); }

// ---------------- sound (synth, no files) ----------------
let actx = null;
const ac = () => (actx = actx || new (window.AudioContext || window.webkitAudioContext)());
function tone(f, dur, type = 'square', vol = 0.06, when = 0, slide = 0) {
  try {
    const a = ac(), t = a.currentTime + when, o = a.createOscillator(), v = a.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(v).connect(a.destination); o.start(t); o.stop(t + dur);
  } catch {}
}
const sfx = {
  boom(big) {
    try {
      const a = ac(), n = a.sampleRate * 1.2, buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2.5);
      const s = a.createBufferSource(), f = a.createBiquadFilter(), v = a.createGain();
      s.buffer = buf; f.type = 'lowpass'; f.frequency.value = 700; v.gain.value = 0.5 * big;
      s.connect(f).connect(v).connect(a.destination); s.start();
    } catch {}
    tone(90, 0.8, 'sine', 0.25, 0, 30);
  },
  good() { tone(660, 0.12, 'triangle', 0.07); tone(990, 0.16, 'triangle', 0.07, 0.08); },
  bad() { tone(300, 0.25, 'sawtooth', 0.06, 0, 120); },
  level() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.2, 'square', 0.05, i * 0.08)); },
  tick() { tone(1200, 0.05, 'square', 0.03); },
  win() { [392, 523, 659, 784, 659, 1047].forEach((f, i) => tone(f, 0.3, 'triangle', 0.08, i * 0.14)); },
};
addEventListener('pointerdown', () => { try { ac().resume(); } catch {} });

// ---------------- game state ----------------
const fuseFor = L => Math.max(CFG.minFuse, CFG.fuseSeconds - L * CFG.fuseDropPerLevel);
const G = {
  d: 0, level: 0, fuse: fuseFor(0), crowd: 0, boostT: 0, shields: 0, frozenT: 0,
  state: 'run',          // run | fetch | boom | warp | finale | won
  stateT: 0, bombD: 0, bombVel: 0, holding: true, after: null,
  run: 1, runStart: performance.now(), best: 0, phase: 0, facing: 0,
  helpers: new Map(), saboteurs: new Map(), feed: [],
  connected: false, username: null, mode: 'offline', lastTick: 0,
};
const levelStart = L => L * LEN;

function setLevelFromD() {
  const L = Math.min(CFG.levels - 1, Math.floor(G.d / LEN));
  if (L > G.level) {            // passed a checkpoint (or skipped)
    G.level = L; G.fuse = fuseFor(L); G.best = Math.max(G.best, L);
    sfx.level(); window.HYPE && HYPE.confetti(540, 900, 90); banner(`LEVEL ${L + 1}!`, `Checkpoint reached · new fuse ${fuseFor(L)} s`, '#4ade80', 1.8);
    particles(new THREE.Vector3(0, 3, zOf(L * LEN)), [0x22c55e, 0xffffff, 0xfde047], 50, 9, 1.8);
  }
}
function sendBack(levels, why) {
  G.after = Math.max(0, G.level - levels);
  G.state = 'boom'; G.stateT = 0; G.why = why;
  explosion(bomb.getWorldPosition(new THREE.Vector3()), 1.2);
  runner.visible = false; bomb.visible = false;
}
function warpTo(L, title, sub, color) {
  G.state = 'warp'; G.stateT = 0; G.after = L;
  particles(runner.position.clone().add(new THREE.Vector3(0, 1, 0)), [0xa78bfa, 0x60a5fa, 0xffffff], 40, 6, 1.0, 0);
  banner(title, sub, color, 2);
}
function placeAtLevel(L) {
  G.level = L; G.d = levelStart(L) + 0.5; G.fuse = fuseFor(L);
  G.holding = true; G.frozenT = 0; G.state = 'run'; runner.visible = true; bomb.visible = true;
}

// effects (from gifts, follows, shares). Returns the text shown in the feed.
function apply(effect, user) {
  const fx = FX[effect]; if (!fx) return;
  if (G.state === 'boom' || G.state === 'warp' || G.state === 'finale' || G.state === 'won') return;
  if (!fx.good && G.shields > 0) {                 // shield soaks up one sabotage
    G.shields--; sfx.good();
    particles(runner.position.clone().add(new THREE.Vector3(0, 1, 0)), [0x60c8ff, 0xffffff], 30, 6, 0.8);
    banner('🛡️ BLOCKED!', `${user.name}'s ${fx.label.toLowerCase()} hit the shield`, '#60c8ff', 1.6, true);
    return;
  }
  fx.good ? sfx.good() : sfx.bad();
  switch (effect) {
    case 'boost': G.boostT = Math.min(20, G.boostT + 3); break;
    case 'time': G.fuse = Math.min(fuseFor(G.level) + 30, G.fuse + 5); break;
    case 'shield': G.shields = Math.min(5, G.shields + 1); break;
    case 'skip_half': G.d = Math.min(COURSE - 1, G.d + LEN / 2); setLevelFromD(); break;
    case 'skip': warpTo(Math.min(CFG.levels - 1, G.level + 1), '⏭️ SKIP!', `${user.name} skips a level`, '#4ade80'); break;
    case 'skip2': warpTo(Math.min(CFG.levels - 1, G.level + 2), '🚁 AIRLIFT!', `${user.name} skips 2 levels`, '#4ade80'); break;
    case 'freeze': G.frozenT = Math.min(12, G.frozenT + 4); banner('🧊 FROZEN!', `${user.name} froze the runner`, '#7dd3fc', 1.6, true); break;
    case 'drop':
      if (!G.holding) return;
      G.holding = false; G.state = 'fetch'; G.bombD = G.d; G.bombVel = -7;     // bomb bounces backwards
      banner('💣 BOMB DROPPED!', `${user.name} knocked it out of their hands`, '#f87171', 1.8, true);
      break;
    case 'back': warpTo(Math.max(0, G.level - 1), '⏪ BACK A LEVEL', `${user.name} sends the runner back`, '#f87171'); break;
    case 'detonate': banner('💥 DETONATED!', `${user.name} blew it up · back a level`, '#f87171', 2.2); sendBack(1, 'detonate'); break;
  }
}

// ---------------- events from TikTok (or the simulator) ----------------
const lastComment = new Map();
function score(map, u, pts) {
  const e = map.get(u.id) || { name: u.name, avatar: u.avatar, pts: 0 };
  e.pts += pts; e.name = u.name || e.name; e.avatar = u.avatar || e.avatar; map.set(u.id, e);
}
function giftEffect(name, coins) {
  const key = String(name || '').toLowerCase().trim();
  if (CFG.gifts[key]) return CFG.gifts[key];
  let fx = CFG.coinTiers[0][1];
  for (const [c, e] of CFG.coinTiers) if (coins >= c) fx = e;
  return fx;
}
const HM = () => (window.HYPE ? HYPE.mult() : 1);   // HYPE MODE doubles likes (shared/hype.js)
function handle(ev) {
  if (!ev || !ev.type) return;
  if (ev.type === 'status') { if ('connected' in ev) G.connected = ev.connected; if ('note' in ev) G.note = ev.note; if (ev.username) G.username = ev.username; return; }
  if (ev.type === 'viewers') { G.viewers = ev.count; return; }
  if (window.HYPE) HYPE.feed(ev);
  const u = ev.user; if (!u) return;
  switch (ev.type) {
    case 'like': {
      const n = Math.min(ev.count || 1, 50) * HM();
      G.crowd = Math.min(CFG.maxCrowdSpeed * HM(), G.crowd + n * CFG.likeSpeed);
      score(G.helpers, u, n);
      if (n >= 15) feed(u, `tapped ${n} ❤️`, 'good');
      break;
    }
    case 'comment': {
      const now = performance.now();
      if (now - (lastComment.get(u.id) || 0) < 2000) return;
      lastComment.set(u.id, now);
      G.crowd = Math.min(CFG.maxCrowdSpeed, G.crowd + CFG.commentSpeed);
      score(G.helpers, u, 2);
      break;
    }
    case 'follow': score(G.helpers, u, 20); feed(u, `followed ➕ ${FX[CFG.follow].icon}`, 'good'); apply(CFG.follow, u); break;
    case 'share': score(G.helpers, u, 20); feed(u, `shared ↗️ ${FX[CFG.share].icon}`, 'good'); apply(CFG.share, u); break;
    case 'gift': {
      const per = Math.max(1, Math.round((ev.diamonds || 1) / (ev.count || 1)));
      const effect = giftEffect(ev.gift, per), fx = FX[effect];
      score(fx.good ? G.helpers : G.saboteurs, u, (ev.diamonds || 1) * 10);
      feed(u, `${ev.count > 1 ? ev.count + '× ' : ''}${ev.gift} → ${fx.icon} ${fx.label}`, fx.good ? 'good' : 'bad');
      const times = ['drop', 'detonate', 'skip', 'skip2', 'back'].includes(effect) ? 1 : Math.min(ev.count || 1, 5);
      for (let i = 0; i < times; i++) apply(effect, u);
      break;
    }
  }
}

// ---------------- HUD ----------------
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function av(u) {
  const st = u.avatar ? ` style="background-image:url('${esc(u.avatar)}')"` : '';
  return `<span class="av"${st}>${u.avatar ? '' : esc((u.name || '?').charAt(0).toUpperCase())}</span>`;
}
function feed(u, text, cls) { G.feed.unshift({ u: { ...u }, text, cls }); G.feed.length = Math.min(G.feed.length, 7); hudDirty = true; }
let hudDirty = true;
let bannerTimer = 0, bannerSmall = false;
function banner(title, sub, color, dur, small) {
  if (small && bannerTimer > 0 && !bannerSmall) return;   // don't cover a big banner with a small one
  const b = document.querySelector('#banner .b');
  b.querySelector('.t').textContent = title; b.querySelector('.s').textContent = sub;
  b.style.borderColor = color; b.querySelector('.t').style.color = color;
  b.querySelector('.t').style.fontSize = small ? '64px' : '84px';
  b.classList.add('on'); bannerTimer = dur; bannerSmall = !!small;
}
{ // gift legend + course checkpoints (static)
  const rows = Object.entries(CFG.gifts).map(([name, e]) => {
    const fx = FX[e], cls = fx.good ? 'good' : 'bad';
    return `<div class="g"><span>🎁</span><span class="n">${esc(name.replace(/\b\w/g, c => c.toUpperCase()))}</span><span class="c">${CFG.giftCoins[name] ?? ''}🪙</span><span class="e ${cls}">${fx.icon} ${esc(fx.label)}</span></div>`;
  });
  $('giftlist').innerHTML = rows.join('');
  $('followfx').textContent = `${FX[CFG.follow].icon} ${FX[CFG.follow].label}`;
  $('sharefx').textContent = `${FX[CFG.share].icon} ${FX[CFG.share].label}`;
  const course = $('course');
  for (let L = 1; L <= CFG.levels; L++) { const c = document.createElement('span'); c.className = 'cp'; c.style.left = (L / CFG.levels * 100) + '%'; course.appendChild(c); }
}
function board(map) {
  const top = [...map.values()].sort((a, b) => b.pts - a.pts).slice(0, 6);
  if (!top.length) return '<div class="empty">Nobody yet…</div>';
  return top.map((e, i) => `<div class="row"><span style="color:#94a3b8">${i + 1}</span>${av(e)}<span class="nm">${esc(e.name)}</span><span class="pt">${Math.round(e.pts)}</span></div>`).join('');
}
function updateHud(dt) {
  const fuseMax = fuseFor(G.level);
  $('level').textContent = G.state === 'won' ? 'COURSE COMPLETE!' : `LEVEL ${G.level + 1} / ${CFG.levels}`;
  const secs = Math.floor((performance.now() - G.runStart) / 1000);
  $('runinfo').textContent = `Run #${G.run} · ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  $('fusefill').style.width = Math.max(0, Math.min(100, G.fuse / fuseMax * 100)) + '%';
  $('fusetext').textContent = G.state === 'won' || G.state === 'finale' ? '💥 TARGET HIT!' : `${Math.max(0, G.fuse).toFixed(1)} s`;
  $('fusewrap').classList.toggle('danger', G.fuse < 8 && G.state !== 'won');
  $('coursefill').style.width = Math.min(100, G.d / COURSE * 100) + '%';
  $('me').style.left = Math.min(100, G.d / COURSE * 100) + '%';
  document.querySelectorAll('#course .cp').forEach((c, i) => c.classList.toggle('done', G.d >= (i + 1) * LEN));
  const chips = [];
  if (G.shields) chips.push(`🛡️×${G.shields}`);
  if (G.boostT > 0) chips.push(`🚀 ${G.boostT.toFixed(0)}s`);
  if (G.frozenT > 0) chips.push(`🧊 ${G.frozenT.toFixed(0)}s`);
  chips.push(`⚡ ${speed().toFixed(1)} m/s`);
  $('chips').innerHTML = chips.map(c => `<span class="chip">${c}</span>`).join('');
  stage.classList.toggle('cine', G.state === 'finale' || G.state === 'won');
  $('conn').textContent = G.connected ? (G.username ? '@' + G.username : 'connected') : G.note || (G.mode === 'sim' ? 'simulator' : 'waiting for LIVE');
  if (bannerTimer > 0 && (bannerTimer -= dt) <= 0) document.querySelector('#banner .b').classList.remove('on');
  if (hudDirty || Math.random() < 0.1) {
    hudDirty = false;
    $('helpers').innerHTML = board(G.helpers);
    $('saboteurs').innerHTML = board(G.saboteurs);
    $('feed').innerHTML = G.feed.length ? G.feed.map(f => `<div class="feed">${av(f.u)}<b class="${f.cls}">${esc(f.u.name)}</b><span>${esc(f.text)}</span></div>`).join('') : '<div class="empty">Waiting for the first fan…</div>';
  }
}

// ---------------- main loop ----------------
const speed = () => (G.frozenT > 0 ? 0 : CFG.baseSpeed + G.crowd + (G.boostT > 0 ? 4 : 0));
const camPos = new THREE.Vector3(0, 5, 8), camLook = new THREE.Vector3();
let last = performance.now();
function step(dt) {
  G.crowd *= Math.exp(-dt * 0.55);
  G.boostT = Math.max(0, G.boostT - dt);
  G.frozenT = Math.max(0, G.frozenT - dt);
  G.stateT += dt;
  let moved = 0;
  if (G.state === 'run' || G.state === 'fetch') {
    G.fuse -= dt;
    if (G.fuse < 8 && Math.floor(G.fuse) !== G.lastTick) { G.lastTick = Math.floor(G.fuse); sfx.tick(); }
    if (G.fuse <= 0) { banner('💥 BOOM!', 'The fuse ran out · back a level', '#f97316', 2.2); sendBack(1, 'fuse'); }
  }
  if (G.state === 'run') {
    moved = speed() * dt; G.d += moved; G.facing = 0;
    setLevelFromD();
    if (G.d >= COURSE) { G.d = COURSE; G.thrown = false; G.state = 'finale'; G.stateT = 0; banner('FINAL THROW!', 'Hit the tower!', '#fde047', 1.6); }
  } else if (G.state === 'fetch') {
    // the bomb bounces back along the track, the runner turns round to fetch it
    G.bombVel *= Math.exp(-dt * 2.2); G.bombD = Math.max(levelStart(G.level), G.bombD + G.bombVel * dt);
    if (G.frozenT <= 0 && G.stateT > 0.5) {
      const dir = Math.sign(G.bombD - G.d), s = Math.min(speed(), 5) * dt;
      G.facing = dir < 0 ? Math.PI : 0;
      if (Math.abs(G.bombD - G.d) <= s + 0.3 && Math.abs(G.bombVel) < 1) { G.d = G.bombD; G.holding = true; G.state = 'run'; }
      else { G.d += dir * s; moved = s; }
    }
  } else if (G.state === 'boom' && G.stateT > 2.2) {
    placeAtLevel(G.after);
    banner(`LEVEL ${G.after + 1}`, 'New bomb, new fuse. Tap tap tap!', '#fde047', 1.8);
  } else if (G.state === 'warp' && G.stateT > 0.6) {
    const up = G.after > G.level;
    placeAtLevel(G.after);
    if (up) G.best = Math.max(G.best, G.after);
    particles(new THREE.Vector3(0, 1, zOf(G.d)), [0xa78bfa, 0x60a5fa, 0xffffff], 40, 6, 1.0, 0);
  } else if (G.state === 'finale') {
    // run through the last gate, then throw
    if (G.stateT < 0.6) { moved = 8 * dt; G.d = Math.min(COURSE + 5, G.d + moved); }
    G.holding = G.stateT < 0.6;
    if (G.stateT > 1.4 && !G.thrown) {
      G.thrown = true;
      explosion(new THREE.Vector3(0, 4, zOf(COURSE + 22) + 1.8), 2.6);
      sfx.win(); window.HYPE && HYPE.celebrate();
      const secs = Math.floor((performance.now() - G.runStart) / 1000);
      setTimeout(() => banner('🏆 COURSE COMPLETE!', `Run #${G.run} in ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')} · thanks, helpers!`, '#fde047', 6), 600);
      G.state = 'won'; G.stateT = 0;
    }
  } else if (G.state === 'won' && G.stateT > 9) {
    G.run++; G.runStart = performance.now(); G.thrown = false;
    G.helpers.clear(); G.saboteurs.clear(); hudDirty = true;
    placeAtLevel(0); G.d = 0.5;
    banner(`RUN #${G.run}`, 'Carry the bomb to the tower!', '#fde047', 2.2);
  }
  G.phase += moved * 2.6;
}

function pose(time, dt) {
  const z = zOf(G.d);
  // jump over hurdles / crates / spinners when close
  let jump = 0;
  for (const od of obstacles) { const k = Math.abs(od - G.d); if (k < 1.4) jump = Math.max(jump, 1.15 * Math.cos(k / 1.4 * Math.PI / 2)); }
  runner.position.set(0, jump, z);
  runner.rotation.y += (G.facing - runner.rotation.y) * Math.min(1, dt * 10);
  const moving = (G.state === 'run' || G.state === 'fetch') && G.frozenT <= 0;
  const sw = moving ? Math.sin(G.phase) * 0.9 : 0;
  legL.rotation.x = sw; legR.rotation.x = -sw;
  if (G.holding) { armL.rotation.x = armR.rotation.x = 1.25; armL.rotation.z = 0.25; armR.rotation.z = -0.25; }
  else { armL.rotation.x = -sw; armR.rotation.x = sw; armL.rotation.z = armR.rotation.z = 0; }
  if (G.state === 'finale') { armL.rotation.x = armR.rotation.x = 2.6 - Math.min(1, G.stateT / 0.8) * 2.4 + (G.stateT > 0.8 ? 2.5 : 0); }
  body.position.y = moving ? Math.abs(Math.sin(G.phase)) * 0.06 : 0;
  // bomb
  if (G.holding) {
    const fwd = new THREE.Vector3(0, 0, -0.5).applyAxisAngle(new THREE.Vector3(0, 1, 0), runner.rotation.y);
    bomb.position.set(fwd.x, runner.position.y + 1.25 + body.position.y, z + fwd.z);
    bomb.rotation.set(0, runner.rotation.y, 0);
  } else if (G.state === 'fetch') {
    const bounce = Math.abs(Math.sin(G.stateT * 7)) * Math.max(0, 1.2 - G.stateT * 0.6);
    bomb.position.set(0, 0.3 + bounce, zOf(G.bombD)); bomb.rotation.x -= G.bombVel * dt / 0.3;
  } else if (G.state === 'finale' || G.state === 'won') {
    const t = Math.min(1, Math.max(0, (G.stateT - 0.6) / 0.8));
    const from = new THREE.Vector3(0, 2.2, zOf(COURSE + 5)), to = new THREE.Vector3(0, 4, zOf(COURSE + 22) + 1.8);
    bomb.position.lerpVectors(from, to, t); bomb.position.y += Math.sin(t * Math.PI) * 6;
    bomb.visible = G.state !== 'won';
  }
  // fuse spark flicker; faster and redder when time is short
  const danger = G.fuse < 8;
  spark.intensity = 4 + Math.random() * 5;
  sparkMesh.scale.setScalar(0.8 + Math.random() * 0.8);
  bomb.scale.setScalar(danger ? 1 + Math.max(0, Math.sin(time * 18)) * 0.12 : 1);
  if (Math.random() < 0.5 && bomb.visible) {
    particles(spark.getWorldPosition(new THREE.Vector3()), [0xffd060, 0xff8030], 1, 1.5, 0.35, -1);
  }
  if (G.boostT > 0 && moving && Math.random() < 0.7) particles(runner.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.8, 0.4 + Math.random(), 0.5)), [0x60a5fa, 0xffffff], 1, 2, 0.4, 0);
  shieldMesh.visible = G.shields > 0; shieldMesh.material.opacity = 0.16 + 0.06 * Math.sin(time * 4);
  iceMesh.visible = G.frozenT > 0;
  for (const s of spinners) s.arm.rotation.y = time * s.speed;
}

function cameraFollow(dt) {
  let target, look;
  if (G.state === 'finale' || G.state === 'won') {
    target = new THREE.Vector3(3, 9, zOf(COURSE) + 8); look = new THREE.Vector3(0, 0.5, zOf(COURSE + 15));
  } else {
    target = new THREE.Vector3(0, 6.2, runner.position.z + 6.4); look = new THREE.Vector3(0, -1.2, runner.position.z - 3.2);
  }
  const k = Math.min(1, dt * (G.state === 'warp' ? 12 : 4));
  camPos.lerp(target, k); camLook.lerp(look, k);
  camera.position.copy(camPos);
  if (shake > 0) { camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake; shake = Math.max(0, shake - dt * 1.5); }
  camera.lookAt(camLook);
  const HL = window.HYPE ? HYPE.level() : 0;
  camera.fov += ((G.boostT > 0 || HL === 3 ? 66 : 58) - camera.fov) * Math.min(1, dt * 3); camera.updateProjectionMatrix();
  sun.position.set(runner.position.x + 8, 18, runner.position.z + 6); sun.target.position.set(0, 0, runner.position.z - 4);
}

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  step(dt); pose(now / 1000, dt); updateFx(dt); cameraFollow(dt); updateHud(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
camPos.set(0, 6.2, 6.4); camLook.set(0, -1.2, -3.2);
requestAnimationFrame(frame);
banner('💣 BOMB RUN', 'Tap likes to run · gifts help or sabotage!', '#fde047', 3);

// ---------------- connection to the bridge server ----------------
let ws = null;
function connect() {
  try { ws = new WebSocket(WS_URL); } catch { return; }
  ws.onmessage = e => { try { handle(JSON.parse(e.data)); } catch {} };
  ws.onclose = () => { ws = null; G.connected = false; setTimeout(connect, 3000); };
}
if (CLOUD && window.TikTokCloud) TikTokCloud.start(CLOUD, handle); else if (USE_BRIDGE) connect();

// ---------------- simulator ----------------
const NAMES = ['Kai', 'Zara', 'Leo', 'Maya', 'Thabo', 'Lena', 'Omar', 'Sofia', 'Jay', 'Nia', 'Luca', 'Aiden', 'Priya', 'Mateo', 'Amara', 'Finn', 'Yuki', 'Sipho', 'Chloe', 'Ravi'];
const SUF = ['_fc', '10', '.run', '_boom', '99', '_7', 'xo', ''];
const pick = a => a[Math.floor(Math.random() * a.length)];
const simUsers = Array.from({ length: 30 }, (_, i) => ({ id: 'sim' + i, name: pick(NAMES) + pick(SUF), avatar: '' }));
const simSend = ev => { ev.sim = true; ev.user = ev.user || pick(simUsers); if (ws && ws.readyState === 1) ws.send(JSON.stringify(ev)); else handle(ev); };
const giftNames = Object.keys(CFG.gifts);
const title = s => s.replace(/\b\w/g, c => c.toUpperCase());
const SIM = {
  likes: () => simSend({ type: 'like', count: 20 }),
  comment: () => simSend({ type: 'comment', text: 'go go go' }),
  follow: () => simSend({ type: 'follow' }),
  share: () => simSend({ type: 'share' }),
  gift: name => simSend({ type: 'gift', gift: title(name), count: 1, diamonds: CFG.giftCoins[name] || 1 }),
};
let storm = null;
let tapStorm = 0;
function toggleStorm() {
  const b = $('stormBtn');
  if (storm) { clearInterval(storm); storm = null; b.textContent = '🤖 Start bot crowd'; return; }
  b.textContent = '⏹ Stop bot crowd';
  storm = setInterval(() => {
    // now and then the bot crowd goes wild for a few seconds (a tap storm), as a real LIVE does
    if (Math.random() < 0.004) tapStorm = 30;
    if (tapStorm > 0) { tapStorm--; for (let k = 0; k < 3; k++) simSend({ type: 'like', count: 15 + Math.floor(Math.random() * 20) }); }
    const r = Math.random();
    if (r < 0.62) simSend({ type: 'like', count: 1 + Math.floor(Math.random() * 12) });
    else if (r < 0.85) SIM.comment();
    else if (r < 0.88) SIM.share();
    else if (r < 0.9) SIM.follow();
    else if (r < 0.975) SIM.gift(pick(giftNames.slice(0, 5)));
    else SIM.gift(pick(giftNames));
  }, 250);
}
if (Q.has('sim')) {
  G.mode = 'sim';
  $('sim').style.display = 'block';
  $('simgifts').innerHTML = giftNames.map((n, i) => {
    const fx = FX[CFG.gifts[n]];
    return `<button class="${fx.good ? 'good' : 'bad'}" data-g="${esc(n)}">${(i + 1) % 10} · ${esc(title(n))} → ${fx.icon} ${esc(fx.label)}</button>`;
  }).join('');
  document.querySelectorAll('#sim button').forEach(b => b.onclick = () => {
    if (b.dataset.g) return SIM.gift(b.dataset.g);
    if (b.dataset.a === 'storm') return toggleStorm();
    SIM[b.dataset.a]();
  });
  addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    if (/^[0-9]$/.test(k)) { const i = (+k + 9) % 10; if (giftNames[i]) SIM.gift(giftNames[i]); }
    else if (k === 'l') SIM.likes(); else if (k === 'c') SIM.comment(); else if (k === 'f') SIM.follow();
    else if (k === 's') SIM.share(); else if (k === 'b') toggleStorm();
  });
  { // the panel folds away: tap its title (a hosted copy starts folded so the game shows in full)
    const box = document.getElementById('sim'), h = box.querySelector('h3'), t = h.textContent;
    const set = min => { box.classList.toggle('min', min); h.textContent = (min ? '▸ ' : '▾ ') + t; };
    h.onclick = () => set(!box.classList.contains('min')); set(!!window.TIKTOK_HOSTED);
  }
  if (Q.has('auto')) toggleStorm();
}
if (window.HYPE) HYPE.layout({ speedLines: true });
window.bombRun = { handle, state: G, sim: SIM, apply };
