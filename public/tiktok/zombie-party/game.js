// Zombie Block Party LIVE: a TikTok LIVE game where the chat sends zombies down a night street at the creator's hero.
// Every like sends a level 1 zombie with the viewer's name on it. The hero holds the barricade and fires on their own;
// each kill gives XP, and the hero levels up from 1: more damage, faster fire, then extra barrels and piercing rounds.
// Gifts send bigger zombies (runners, brutes, tanks, bosses) or help the hero (medkits, grenades, shields, turrets,
// rapid fire, airstrikes). Survive the night to win it; if the zombies break the barricade, the hero loses a level.
// 3D models: Sculta (models/zombie-party/*.sculta); textures: hypbr. See THIRD_PARTY.md.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const CFG = window.ZOMBIE_CONFIG, FX = window.ZOMBIE_EFFECTS;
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
const $ = id => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------------- stage ----------------
const stage = $('stage');
const fit = () => { stage.style.transform = `translate(-50%,-50%) scale(${Math.min(innerWidth / 1080, innerHeight / 1920)})`; };
addEventListener('resize', fit); fit();

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(1); renderer.setSize(1080, 1920, false);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.outputColorSpace = THREE.SRGBColorSpace;
stage.prepend(renderer.domElement);
const labels = new CSS2DRenderer({ element: $('labels') }); labels.setSize(1080, 1920);

const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.25;
{ const c = document.createElement('canvas'); c.width = 4; c.height = 512; const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#05060f'); g.addColorStop(0.5, '#141a3a'); g.addColorStop(0.8, '#3b2a4f'); g.addColorStop(1, '#6b3a4a');
  x.fillStyle = g; x.fillRect(0, 0, 4, 512); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; scene.background = t; }
scene.fog = new THREE.Fog(0x1a1630, 34, 82);
const camera = new THREE.PerspectiveCamera(52, 1080 / 1920, 0.5, 300);
const hemi = new THREE.HemisphereLight(0x8fa6ff, 0x2a1f2e, 0.9); scene.add(hemi);
const moon = new THREE.DirectionalLight(0xc8d6ff, 1.6);
moon.position.set(-18, 30, 8); moon.castShadow = true; moon.shadow.mapSize.set(2048, 2048);
Object.assign(moon.shadow.camera, { left: -16, right: 16, top: 30, bottom: -30, near: 5, far: 90 });
moon.target.position.set(0, 0, -10); moon.shadow.bias = -0.0005;
scene.add(moon, moon.target);

// ---------------- assets ----------------
const loader = new GLTFLoader(), tl = new THREE.TextureLoader();
const NAMES = ['zombie_body', 'zombie_arm', 'zombie_leg', 'hero_body', 'hero_arm', 'hero_leg', 'blaster', 'barricade', 'car', 'lamp', 'house'];
const M = {};
// Each model is merged into one mesh per material, so a street full of zombies stays cheap to draw.
function bake(root) {
  root.updateMatrixWorld(true);
  const by = new Map();
  root.traverse(o => {
    if (!o.isMesh) return;
    let g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    if (g.index) g = g.toNonIndexed();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    const key = o.material.name || o.material.uuid;
    if (!by.has(key)) by.set(key, { m: o.material, gs: [] });
    by.get(key).gs.push(g);
  });
  const out = new THREE.Group();
  for (const { m, gs } of by.values()) { const mesh = new THREE.Mesh(mergeGeometries(gs), m); mesh.castShadow = mesh.receiveShadow = true; out.add(mesh); }
  return out;
}
await Promise.all(NAMES.map(n => loader.loadAsync(`models/${n}.glb`).then(g => { M[n] = bake(g.scene); })));
const clone = n => M[n].clone(true);
function swapMat(obj, name, mat) { obj.traverse(m => { if (m.isMesh && m.material.name === name) m.material = mat; }); }
function tex(name, map, rx, ry, srgb) {
  const t = tl.load(`textures/${name}/${map}.webp`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function pbr(name, rx, ry, extra = {}) {
  const orm = tex(name, 'orm', rx, ry);
  return new THREE.MeshStandardMaterial({ map: tex(name, 'albedo_delit', rx, ry, true), normalMap: tex(name, 'normal', rx, ry), roughnessMap: orm, aoMap: orm, ...extra });
}

// ---------------- the street ----------------
const ROAD = 12, BARRIER_Z = 13.2, HERO_Z = 15.6, SPAWN_Z = -36, X_MAX = 5.4;
{
  const road = new THREE.Mesh(new THREE.PlaneGeometry(ROAD, 110), pbr('fresh_black_asphalt', 3, 27, { color: 0x8a8a95 }));
  road.rotation.x = -Math.PI / 2; road.position.z = -20; road.receiveShadow = true; scene.add(road);
  // lane markings and a crosswalk in front of the barricade
  const c = document.createElement('canvas'); c.width = 256; c.height = 2048; const x = c.getContext('2d');
  x.fillStyle = 'rgba(250,204,21,.85)'; for (let y = 0; y < 2048; y += 64) x.fillRect(124, y, 8, 36);
  x.fillStyle = 'rgba(255,255,255,.7)'; x.fillRect(6, 0, 5, 2048); x.fillRect(245, 0, 5, 2048);
  x.fillStyle = 'rgba(255,255,255,.75)'; for (let i = 0; i < 9; i++) x.fillRect(14 + i * 26, 1720, 16, 70);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const lines = new THREE.Mesh(new THREE.PlaneGeometry(ROAD, 110), new THREE.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, roughness: 0.8 }));
  lines.rotation.x = -Math.PI / 2; lines.position.set(0, 0.01, -20); lines.receiveShadow = true; scene.add(lines);
  for (const s of [-1, 1]) {   // sidewalks and kerbs
    const walk = new THREE.Mesh(new THREE.BoxGeometry(4, 0.2, 110), pbr('concrete_square_paver', 2, 55, { color: 0x9a96a0 }));
    walk.position.set(s * (ROAD / 2 + 2), 0.1, -20); walk.receiveShadow = true; scene.add(walk);
  }
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), new THREE.MeshStandardMaterial({ color: 0x141821, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.02; scene.add(ground);
  // row houses on both sides with lit windows
  const WALLS = [0x7c3f32, 0x5b4a6b, 0x3f5b5a, 0x8a6a3f, 0x4a5568, 0x6b3a3a].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 }));
  const DOORS = [0x14532d, 0x7f1d1d, 0x1e3a8a, 0x3f3f46].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 }));
  for (const s of [-1, 1]) for (let z = -58, i = 0; z < 22; z += 6.6, i++) {
    const h = clone('house'); h.rotation.y = s * Math.PI / 2; h.position.set(s * (ROAD / 2 + 4.2), 0, z);
    h.scale.set(1, 1, 0.85 + ((i * 7 + (s > 0 ? 3 : 0)) % 5) * 0.12);
    swapMat(h, 'wall', WALLS[(i * 5 + (s > 0 ? 2 : 0)) % WALLS.length]); swapMat(h, 'door', DOORS[(i + (s > 0 ? 1 : 0)) % DOORS.length]);
    scene.add(h);
  }
  // street lamps with warm pools of light
  for (const [s, z] of [[-1, 8], [1, -2], [-1, -14], [1, -26], [-1, -38]]) {
    const l = clone('lamp'); l.position.set(s * (ROAD / 2 + 0.8), 0.2, z); l.rotation.y = s < 0 ? 0 : Math.PI; scene.add(l);
    const p = new THREE.PointLight(0xffc27a, 38, 16, 1.6); p.position.set(s * (ROAD / 2 - 0.6), 5.2, z); scene.add(p);
  }
  // wrecked cars
  const PAINT = [0x7f1d1d, 0x1e3a8a, 0x3f6212, 0x52525b].map(c => new THREE.MeshStandardMaterial({ color: c, metalness: 0.4, roughness: 0.6 }));
  for (const [x, z, r, i] of [[-4.6, -8, 0.25, 0], [4.7, -21, -0.35, 1], [-4.4, -33, 2.9, 2], [4.5, 4, 3.3, 3]]) {
    const c2 = clone('car'); c2.position.set(x, 0, z); c2.rotation.y = r; swapMat(c2, 'paint', PAINT[i]); scene.add(c2);
  }
  for (let i = 0; i < 3; i++) { const b = clone('barricade'); b.position.set(-4 + i * 4, 0, BARRIER_Z); scene.add(b); }
}

// ---------------- particles (goo, sparks, fire) ----------------
const dot = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d');
  const g = x.createRadialGradient(16, 16, 0, 16, 16, 16); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.5, 'rgba(255,255,255,.7)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c); })();
const PMAX = 4000;
const pPos = new Float32Array(PMAX * 3).fill(-999), pCol = new Float32Array(PMAX * 3).fill(1), pVel = new Float32Array(PMAX * 3), pLife = new Float32Array(PMAX), pGrav = new Float32Array(PMAX);
const pGeo = new THREE.BufferGeometry();
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3)); pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
const pts = new THREE.Points(pGeo, new THREE.PointsMaterial({ size: 0.3, map: dot, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
pts.frustumCulled = false; scene.add(pts);
let pNext = 0;
const tmpC = new THREE.Color();
function emit(x, y, z, vx, vy, vz, life, color = 0xffffff, grav = 9) {
  const i = pNext; pNext = (pNext + 1) % PMAX;
  pPos[i * 3] = x; pPos[i * 3 + 1] = y; pPos[i * 3 + 2] = z; pVel[i * 3] = vx; pVel[i * 3 + 1] = vy; pVel[i * 3 + 2] = vz;
  pLife[i] = life; pGrav[i] = grav; tmpC.set(color); pCol[i * 3] = tmpC.r; pCol[i * 3 + 1] = tmpC.g; pCol[i * 3 + 2] = tmpC.b;
}
function updateParticles(dt) {
  for (let i = 0; i < PMAX; i++) {
    if (pLife[i] <= 0) continue;
    pLife[i] -= dt; if (pLife[i] <= 0) { pPos[i * 3 + 1] = -999; continue; }
    pVel[i * 3 + 1] -= pGrav[i] * dt;
    pPos[i * 3] += pVel[i * 3] * dt; pPos[i * 3 + 1] = Math.max(0.05, pPos[i * 3 + 1] + pVel[i * 3 + 1] * dt); pPos[i * 3 + 2] += pVel[i * 3 + 2] * dt;
  }
  pGeo.attributes.position.needsUpdate = true; pGeo.attributes.color.needsUpdate = true;
}
function boom(x, z, r, color = 0xff8a1f) {
  for (let i = 0; i < 90; i++) { const a = rand(0, 6.283), s = rand(2, 9) * r / 4; emit(x, rand(0.2, 1.2), z, Math.cos(a) * s, rand(2, 9), Math.sin(a) * s, rand(0.5, 1.1), pick([color, 0xffd166, 0xff4d00, 0xffffff]), 7); }
  for (let i = 0; i < 25; i++) emit(x + rand(-r, r) * 0.5, rand(0.5, 2), z + rand(-r, r) * 0.5, rand(-1, 1), rand(1, 3), rand(-1, 1), rand(1.2, 2), 0x4b5563, -0.5);
  const fl = new THREE.PointLight(0xff8a3d, 160, r * 5, 2); fl.position.set(x, 2, z); scene.add(fl); flashes.push({ l: fl, t: 0.35 });
}
const flashes = [];

// ---------------- people ----------------
function rigOf(kind) {
  const g = new THREE.Group(), body = clone(kind + '_body'); g.add(body);
  const limb = (n, x, y) => { const p = new THREE.Group(); p.position.set(x, y, 0); p.add(clone(n)); g.add(p); return p; };
  return { g, body, legL: limb(kind + '_leg', -0.12, 0.88), legR: limb(kind + '_leg', 0.12, 0.88), armL: limb(kind + '_arm', -0.32, 1.45), armR: limb(kind + '_arm', 0.32, 1.45), phase: Math.random() * 6 };
}
function tag(obj, html, cls, y = 2.4) {
  const el = document.createElement('div'); el.className = 'tag ' + (cls || ''); el.innerHTML = html;
  const o = new CSS2DObject(el); o.position.set(0, y, 0); obj.add(o); return o;
}
const headingTo = (dx, dz) => Math.atan2(-dx, -dz);
function turn(obj, target, dt, k = 10) { let d = target - obj.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); obj.rotation.y += d * Math.min(1, dt * k); }
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------------- game state ----------------
const G = {
  level: 1, xp: 0, hp: CFG.heroHp, wins: 0, night: 1, nightT: 0, kills: 0, state: 'play', stateT: 0,
  zombies: [], queue: [], bullets: [], fx: [], senders: new Map(), defenders: new Map(),
  shieldT: 0, rapidT: 0, jamT: 0, turretT: 0, fireCd: 0, turretCd: 0,
  connected: false, username: null, mode: 'offline', note: '',
};
const xpNeed = l => Math.round(6 * Math.pow(l, 1.7));
const maxHp = () => CFG.heroHp + 15 * (G.level - 1);
const HM = () => (window.HYPE ? HYPE.mult() : 1);   // HYPE MODE: the hero fires twice as fast
function stats() {
  const L = G.level;
  return {
    dmg: 1.6 + 0.7 * (L - 1),
    rate: Math.min(16, (4 + 0.5 * (L - 1)) * (G.rapidT > 0 ? 3 : 1) * HM()),   // shots a second
    barrels: L >= 12 ? 4 : L >= 8 ? 3 : L >= 4 ? 2 : 1,
    pierce: L >= 6 ? (L >= 16 ? 3 : 1) : 0,
    regen: 0.5 + 0.15 * L,
  };
}
function credit(map, u, pts) { if (!u || pts <= 0) return; const e = map.get(u.id) || { name: u.name, avatar: u.avatar, pts: 0 }; e.pts += pts; e.name = u.name || e.name; e.avatar = u.avatar || e.avatar; map.set(u.id, e); }

// ---------------- hero ----------------
const hero = (() => {
  const r = rigOf('hero'); r.g.position.set(0, 0, HERO_Z); r.g.scale.setScalar(1.35); scene.add(r.g);
  r.armL.rotation.x = r.armR.rotation.x = 1.45; r.armL.rotation.z = -0.35; r.armR.rotation.z = 0.15;
  const gun = clone('blaster'); gun.position.set(0.12, 1.36, -0.62); gun.scale.setScalar(1.3); r.g.add(gun);
  const glow = new THREE.MeshStandardMaterial({ color: 0x33e6ff, emissive: 0x33e6ff, emissiveIntensity: 3 });
  swapMat(gun, 'glow', glow);
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.03, -1.05); gun.add(muzzle);
  const flash = new THREE.PointLight(0x8beeff, 0, 6, 2); flash.position.set(0.12, 1.5, -1.6); r.g.add(flash);
  const t = tag(r.g, '⭐ Lv 1 HERO', 'hero', 2.5);
  const shield = new THREE.Mesh(new THREE.BoxGeometry(12.4, 3.2, 0.25), new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x38bdf8, emissiveIntensity: 1.2, transparent: true, opacity: 0.35, depthWrite: false }));
  shield.position.set(0, 1.6, BARRIER_Z - 0.9); shield.visible = false; scene.add(shield);
  const turret = new THREE.Group(); const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 1.4, 10), new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.6, roughness: 0.4 }));
  post.position.y = 0.7; turret.add(post); const tg = clone('blaster'); tg.scale.setScalar(2); tg.position.y = 1.55; turret.add(tg); swapMat(tg, 'glow', new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xfacc15, emissiveIntensity: 3 }));
  turret.position.set(4.2, 0.3, BARRIER_Z + 0.4); turret.visible = false; scene.add(turret);
  return { r, gun, glow, muzzle, flash, t, shield, turret, tgun: tg, aim: 0, recoil: 0 };
})();
const GLOW = [0x33e6ff, 0x4ade80, 0xfacc15, 0xf97316, 0xec4899, 0xa855f7, 0xffffff];
function heroLook() {
  hero.glow.color.setHex(GLOW[Math.min(GLOW.length - 1, Math.floor((G.level - 1) / 3))]); hero.glow.emissive.copy(hero.glow.color);
  hero.t.element.innerHTML = `⭐ Lv ${G.level} ${esc(G.username ? '@' + G.username : 'HERO')}`;
}

// ---------------- zombies ----------------
const SHIRTS = [0x3b82f6, 0x0d9488, 0xa16207, 0x65a30d, 0x6b7280, 0xbe185d, 0x7c2d12].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 }));
const TIER_SHIRT = {}; for (const [k, z] of Object.entries(CFG.zombies)) if (z.shirt) TIER_SHIRT[k] = new THREE.MeshStandardMaterial({ color: z.shirt, roughness: 0.9 });
const BOSS_SKIN = new THREE.MeshStandardMaterial({ color: 0x9f1239, roughness: 0.7 });
function sendZombie(kind, u, n = 1) {
  for (let i = 0; i < n; i++) G.queue.push({ kind, u });
  credit(G.senders, u, CFG.zombies[kind].level * n);
  if (G.queue.length > 400) G.queue.splice(0, G.queue.length - 400);
}
function spawnZombie({ kind, u }) {
  const T = CFG.zombies[kind], r = rigOf('zombie'), s = T.size * 1.25;
  swapMat(r.g, 'shirt', TIER_SHIRT[kind] || pick(SHIRTS));
  if (kind === 'boss') swapMat(r.g, 'skin', BOSS_SKIN);
  r.g.scale.setScalar(s); r.g.rotation.y = Math.PI;
  const x = rand(-X_MAX + s * 0.3, X_MAX - s * 0.3);
  r.g.position.set(x, 0, SPAWN_Z - rand(0, 5)); scene.add(r.g);
  const hp = T.hp * (1 + CFG.nightGrowth * (G.night - 1));
  const big = T.level >= 3;
  const t = tag(r.g, `Lv${T.level} ${esc(u.name)}${big ? '<div class="hp"><i style="width:100%"></i></div>' : ''}`, 'z' + T.level, 2.25);
  const z = { kind, T, u, r, t, s, hp, max: hp, x, state: 'walk', hitT: 0, dieT: 0, sway: rand(0, 6), speed: T.speed * rand(0.85, 1.15) };
  G.zombies.push(z);
  if (kind === 'boss') { banner('👹 BOSS INCOMING!', `${u.name} sent a Lv 5 boss`, '#f43f5e', 2.6); sfx.boss(); }
  return z;
}
function hurt(z, dmg) {
  if (z.state === 'dying') return;
  z.hp -= dmg; z.hitT = 0.12;
  if (z.T.level >= 3) z.t.element.querySelector('.hp i').style.width = Math.max(0, z.hp / z.max * 100) + '%';
  if (z.hp <= 0) kill(z);
}
function kill(z) {
  z.state = 'dying'; z.dieT = 0; G.kills++;
  z.t.element.classList.add('dead');
  const p = z.r.g.position;
  for (let i = 0; i < 18 * z.s; i++) emit(p.x, rand(0.5, 1.6) * z.s, p.z, rand(-3, 3), rand(1, 5), rand(-3, 3), rand(0.4, 0.9), pick([0x84cc16, 0x65a30d, 0xbef264]), 12);
  gainXp(z.T.xp);
  sfx.splat(z.T.level);
}
function gainXp(n) {
  if (G.state !== 'play') return;
  G.xp += n;
  while (G.xp >= xpNeed(G.level)) { G.xp -= xpNeed(G.level); levelUp(); }
}
function levelUp(byGift) {
  G.level++; G.hp = Math.min(maxHp(), G.hp + maxHp() * 0.3); heroLook();
  const st = stats(), perk = G.level === 4 || G.level === 8 || G.level === 12 ? ` · ${st.barrels} BARRELS!` : G.level === 6 ? ' · PIERCING ROUNDS!' : G.level === 16 ? ' · MEGA PIERCE!' : '';
  banner(`⭐ LEVEL ${G.level}!`, `Hero is stronger: ${st.dmg.toFixed(1)} dmg · ${st.rate.toFixed(1)} shots/s${perk}`, '#facc15', 2.2);
  const p = hero.r.g.position; for (let i = 0; i < 70; i++) { const a = i / 70 * 6.283; emit(p.x + Math.cos(a), 0.3, p.z + Math.sin(a), Math.cos(a) * 5, rand(3, 7), Math.sin(a) * 5, 0.9, pick([0xfacc15, 0xffffff, 0x38bdf8]), 6); }
  sfx.level(); window.HYPE && HYPE.confetti && HYPE.confetti();
}
function updateZombie(z, dt) {
  const g = z.r.g, s = z.s;
  if (z.state === 'dying') {
    z.dieT += dt; g.rotation.x = -Math.min(1, z.dieT / 0.35) * Math.PI / 2; g.position.y = -Math.max(0, z.dieT - 0.7) * 0.8 * s;
    return z.dieT < 1.6;
  }
  z.hitT = Math.max(0, z.hitT - dt);
  const front = BARRIER_Z - 0.7 - 0.35 * s;
  let moved = 0;
  if (z.state === 'walk') {
    // don't walk through zombies already at the barricade: queue up behind them
    let stop = front;
    for (const o of G.zombies) if (o !== z && o.state === 'attack' && Math.abs(o.r.g.position.x - g.position.x) < 0.45 * (s + o.s)) stop = Math.min(stop, o.r.g.position.z - 0.55 * (s + o.s));
    const st = Math.max(0, Math.min(z.speed * dt, stop - g.position.z));
    g.position.z += st; moved = st;
    z.sway += dt * 2; g.position.x = clamp(z.x + Math.sin(z.sway) * 0.25, -X_MAX, X_MAX);
    if (g.position.z >= front - 0.02 || (st < 0.0005 && stop < front)) { z.state = 'attack'; z.atk = 0.5; }
  } else {   // attack the barricade (or push at the zombies in front)
    z.atk -= dt;
    if (z.atk <= 0) {
      z.atk = 1;
      if (g.position.z >= front - 0.6) damageHero(z.T.dmg, z);
    }
    // keep shuffling forward if the zombie in front died
    let stop = front;
    for (const o of G.zombies) if (o !== z && o.state === 'attack' && o.r.g.position.z > g.position.z && Math.abs(o.r.g.position.x - g.position.x) < 0.45 * (s + o.s)) stop = Math.min(stop, o.r.g.position.z - 0.55 * (s + o.s));
    if (stop > g.position.z + 0.05) { const st = Math.min(z.speed * dt, stop - g.position.z); g.position.z += st; moved = st; }
  }
  // shamble: stiff legs, arms reaching out, swinging when attacking
  z.r.phase += moved / s * 3.4;
  const w = Math.sin(z.r.phase) * 0.55;
  z.r.legL.rotation.x = w; z.r.legR.rotation.x = -w;
  const reach = 1.35 + (z.state === 'attack' ? Math.sin(performance.now() / 120 + z.sway) * 0.4 : Math.sin(z.r.phase * 0.5) * 0.1);
  z.r.armL.rotation.x = reach; z.r.armR.rotation.x = z.state === 'attack' ? 2.7 - reach : reach + 0.12;
  z.r.body.rotation.z = Math.sin(z.r.phase * 0.5) * 0.08;
  g.position.y = z.hitT > 0 ? 0.05 : 0;
  return true;
}
let hurtCd = 0;
function damageHero(d, z) {
  if (G.state !== 'play') return;
  if (G.shieldT > 0) { emit(z.r.g.position.x, 1.5, BARRIER_Z - 0.9, rand(-2, 2), rand(1, 3), -2, 0.4, 0x7dd3fc, 4); return; }
  G.hp -= d;
  if (hurtCd <= 0) { $('flash').style.background = '#ef4444'; $('flash').style.opacity = 0.18; setTimeout(() => ($('flash').style.opacity = 0), 90); hurtCd = 0.6; sfx.hit(); }
  for (let i = 0; i < 4; i++) emit(z.r.g.position.x, 1.2, BARRIER_Z - 0.3, rand(-1, 1), rand(1, 3), rand(0, 2), 0.5, 0xa16207, 9);
  if (G.hp <= 0) overrun();
}
function overrun() {
  G.hp = 0; G.state = 'overrun'; G.stateT = 0;
  const lost = G.level > 1;
  banner('💀 OVERRUN!', `The zombies broke through${lost ? ' · hero drops to Lv ' + (G.level - 1) : ''}${G.wins > 0 ? ' · -1 win' : ''}`, '#ef4444', 3.5);
  if (lost) G.level--; G.xp = 0; G.wins = Math.max(0, G.wins - 1); heroLook();
  for (const z of G.zombies) if (z.state !== 'dying') { z.state = 'dying'; z.dieT = 0; z.t.element.classList.add('dead'); }
  for (let i = 0; i < 5; i++) boom(rand(-5, 5), BARRIER_Z - rand(1, 8), 4);
  G.queue.length = 0; sfx.boom(); sfx.lose();
}

// ---------------- shooting ----------------
const BULLET_GEO = new THREE.CapsuleGeometry(0.06, 0.7, 2, 6); BULLET_GEO.rotateX(Math.PI / 2);
const BULLET_MAT = new THREE.MeshBasicMaterial({ color: 0xbff8ff }), TURRET_MAT = new THREE.MeshBasicMaterial({ color: 0xffe066 });
const bulletPool = [];
function fire(from, target, dmg, pierce, mat) {
  const b = bulletPool.pop() || new THREE.Mesh(BULLET_GEO, mat);
  b.material = mat; b.position.copy(from); b.visible = true; scene.add(b);
  const aim = target.r.g.position.clone(); aim.y = 1.1 * target.s;
  const v = aim.sub(from); v.x += rand(-0.15, 0.15); v.normalize().multiplyScalar(48);
  b.lookAt(b.position.clone().add(v));
  G.bullets.push({ m: b, v, dmg, pierce, life: 1.4, hit: new Set() });
}
function targets(n, from) {
  // nearest zombies to the barricade that are on screen (out of the fog)
  return G.zombies.filter(z => z.state !== 'dying' && z.r.g.position.z > SPAWN_Z + 5).sort((a, b) => b.r.g.position.z - a.r.g.position.z).slice(0, n);
}
const mp = new THREE.Vector3();
function updateShooting(dt) {
  const st = stats();
  hero.recoil = Math.max(0, hero.recoil - dt * 8);
  G.fireCd -= dt; G.turretCd -= dt;
  const tg = targets(st.barrels);
  if (tg.length) {
    const p = tg[0].r.g.position, hp = hero.r.g.position;
    turn(hero.r.g, headingTo(p.x - hp.x, p.z - hp.z), dt, 12);
    if (G.jamT <= 0 && G.state === 'play' && G.fireCd <= 0) {
      G.fireCd = 1 / st.rate;
      hero.muzzle.getWorldPosition(mp);
      for (let i = 0; i < st.barrels; i++) fire(mp, tg[i % tg.length], st.dmg, st.pierce, BULLET_MAT);
      hero.recoil = 1; hero.flash.intensity = 30; sfx.shot();
    }
  } else turn(hero.r.g, 0, dt, 4);
  hero.gun.position.z = -0.62 + hero.recoil * 0.08;
  hero.flash.intensity *= Math.exp(-dt * 30);
  if (G.turretT > 0) {
    G.turretT -= dt; hero.turret.visible = true;
    const t2 = targets(1)[0];
    if (t2) {
      const p = t2.r.g.position, q = hero.turret.position; hero.tgun.rotation.y = headingTo(p.x - q.x, p.z - q.z);
      if (G.turretCd <= 0 && G.state === 'play') { G.turretCd = 1 / 6; mp.set(q.x, 1.9, q.z); fire(mp, t2, 1.2 + 0.5 * G.level, 0, TURRET_MAT); sfx.shot(true); }
    }
  } else hero.turret.visible = false;
  for (let i = G.bullets.length - 1; i >= 0; i--) {
    const b = G.bullets[i]; b.life -= dt; b.m.position.addScaledVector(b.v, dt);
    let done = b.life <= 0 || b.m.position.z < SPAWN_Z - 6;
    if (!done) for (const z of G.zombies) {
      if (z.state === 'dying' || b.hit.has(z)) continue;
      const p = z.r.g.position, r = 0.45 * z.s;
      if (Math.abs(p.z - b.m.position.z) < r + 0.4 && Math.abs(p.x - b.m.position.x) < r && b.m.position.y < 2.1 * z.s) {
        b.hit.add(z); hurt(z, b.dmg);
        for (let k = 0; k < 3; k++) emit(b.m.position.x, b.m.position.y, b.m.position.z, rand(-2, 2), rand(0, 3), rand(-3, 0), 0.3, 0x9ae66e, 6);
        if (b.pierce-- <= 0) { done = true; break; }
      }
    }
    if (done) { scene.remove(b.m); bulletPool.push(b.m); G.bullets.splice(i, 1); }
  }
}

// ---------------- gift effects ----------------
function dmgArea(x, z, r, dmg) {
  for (const zz of G.zombies) { const p = zz.r.g.position; if (Math.hypot(p.x - x, p.z - z) < r + 0.4 * zz.s) hurt(zz, dmg); }
}
function densest() {
  let best = null, bs = -1;
  for (const z of G.zombies) { if (z.state === 'dying' || z.r.g.position.z < SPAWN_Z + 5) continue; let s = 0; for (const o of G.zombies) if (o.state !== 'dying' && o.r.g.position.distanceTo(z.r.g.position) < 4) s += o.T.level; if (s > bs) { bs = s; best = z; } }
  return best ? best.r.g.position.clone() : new THREE.Vector3(rand(-3, 3), 0, BARRIER_Z - 8);
}
function apply(effect, u, quiet) {
  const fx = FX[effect]; if (!fx) return;
  if (!quiet) { fx.good ? sfx.good() : sfx.bad(); card(fx.icon, `${u.name}`, `sent ${fx.label.toUpperCase()}`, fx.good); }
  if (fx.good) credit(G.defenders, u, { medkit: 3, grenade: 5, shield: 10, turret: 30, rapid: 30, airstrike: 100, levelup: 200 }[effect] || 1);
  switch (effect) {
    case 'walker': case 'runner': case 'brute': case 'tank': case 'boss': sendZombie(effect, u); break;
    case 'horde': sendZombie('walker', u, 20); banner('🧟 HORDE!', `${u.name} sent 20 zombies`, '#a3e635', 2); break;
    case 'jam': G.jamT = 6; banner('🔧 GUN JAMMED!', `${u.name} jammed the hero's blaster`, '#f87171', 2); break;
    case 'medkit': G.hp = Math.min(maxHp(), G.hp + 30); break;
    case 'grenade': {
      const to = densest(), from = hero.r.g.position.clone().add(new THREE.Vector3(0, 2, 0));
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), new THREE.MeshStandardMaterial({ color: 0x3f6212, roughness: 0.5 }));
      m.castShadow = true; scene.add(m); G.fx.push({ kind: 'grenade', m, from, to, t: 0, u });
      break;
    }
    case 'shield': G.shieldT = 15; break;
    case 'turret': G.turretT = 30; break;
    case 'rapid': G.rapidT = 15; break;
    case 'airstrike':
      banner('✈️ AIRSTRIKE!', `${u.name} called in the jets`, '#38bdf8', 2.4);
      for (let i = 0; i < 7; i++) G.fx.push({ kind: 'strike', x: rand(-4, 4), z: BARRIER_Z - 4 - i * 5.5, t: -0.35 - i * 0.22 });
      sfx.jet(); break;
    case 'levelup': levelUp(true); break;
  }
}
function updateFx(dt) {
  G.shieldT = Math.max(0, G.shieldT - dt); G.rapidT = Math.max(0, G.rapidT - dt); G.jamT = Math.max(0, G.jamT - dt);
  hero.shield.visible = G.shieldT > 0; hero.shield.material.opacity = 0.25 + Math.sin(performance.now() / 150) * 0.08;
  for (let i = flashes.length - 1; i >= 0; i--) { const f = flashes[i]; f.t -= dt; f.l.intensity *= Math.exp(-dt * 10); if (f.t <= 0) { scene.remove(f.l); flashes.splice(i, 1); } }
  for (let i = G.fx.length - 1; i >= 0; i--) {
    const f = G.fx[i]; f.t += dt;
    if (f.kind === 'grenade') {
      const k = Math.min(1, f.t / 0.9); f.m.position.lerpVectors(f.from, f.to, k); f.m.position.y += Math.sin(k * Math.PI) * 6; f.m.rotation.x += dt * 10;
      if (k >= 1) { scene.remove(f.m); boom(f.to.x, f.to.z, 4); dmgArea(f.to.x, f.to.z, 4, 25 + 6 * G.level); sfx.boom(); G.fx.splice(i, 1); }
    } else if (f.kind === 'strike') {
      if (f.t >= 0 && !f.done) { f.done = true; boom(f.x, f.z, 5.5, 0xff5a1f); dmgArea(f.x, f.z, 7, 9999); sfx.boom(); }
      if (f.t > 0.5) G.fx.splice(i, 1);
    }
  }
}

// ---------------- events from TikTok (or the simulator) ----------------
const lastComment = new Map();
function giftEffect(name, coins) {
  const key = String(name || '').toLowerCase().trim(); if (CFG.gifts[key]) return CFG.gifts[key];
  let fx = CFG.coinTiers[0][1]; for (const [c, e] of CFG.coinTiers) if (coins >= c) fx = e; return fx;
}
function handle(ev) {
  if (!ev || !ev.type) return;
  if (ev.type === 'status') { if ('connected' in ev) G.connected = ev.connected; if ('note' in ev) G.note = ev.note; if (ev.username) { G.username = ev.username; heroLook(); } return; }
  if (ev.type === 'viewers') { G.viewers = ev.count; return; }
  if (window.HYPE) HYPE.feed(ev);
  const u = ev.user; if (!u) return;
  switch (ev.type) {
    case 'like': sendZombie(CFG.like, u, Math.min(ev.count || 1, 30)); break;   // one zombie per like
    case 'comment': {
      const now = performance.now(); if (now - (lastComment.get(u.id) || 0) < 3000) return; lastComment.set(u.id, now);
      gainXp(CFG.commentXp); credit(G.defenders, u, 1);
      break;
    }
    case 'follow': apply(CFG.follow, u); break;
    case 'share': apply(CFG.share, u); break;
    case 'gift': {
      const per = Math.max(1, Math.round((ev.diamonds || 1) / (ev.count || 1)));
      const eff = giftEffect(ev.gift, per);
      const once = ['airstrike', 'shield', 'turret', 'rapid', 'jam', 'horde', 'boss'].includes(eff);
      const times = once ? 1 : Math.min(ev.count || 1, 10);
      for (let i = 0; i < times; i++) apply(eff, u, i > 0);
      break;
    }
  }
}

// ---------------- HUD ----------------
const av = u => `<span class="av"${u.avatar ? ` style="background-image:url('${esc(u.avatar)}')"` : ''}>${u.avatar ? '' : esc((u.name || '?').charAt(0).toUpperCase())}</span>`;
function card(icon, title, sub, good) {
  const c = document.createElement('div'); c.className = 'card' + (good ? '' : ' bad');
  c.innerHTML = `<span class="ic">${icon}</span><div><div class="t">${esc(title)}</div><div class="s">${esc(sub)}</div></div>`;
  const box = $('cards'); box.appendChild(c);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => { c.classList.add('out'); setTimeout(() => c.remove(), 400); }, 4200);
}
let bannerT = 0;
function banner(t, s, color, dur) {
  const b = document.querySelector('#banner .b'); b.querySelector('.t').textContent = t; b.querySelector('.s').textContent = s;
  b.style.borderColor = color; b.querySelector('.t').style.color = color; b.classList.add('on'); bannerT = dur;
}
{
  $('giftlist').innerHTML = Object.entries(CFG.gifts).map(([n, e]) => {
    const fx = FX[e]; return `<div class="g"><span>🎁</span><span class="n">${esc(n.replace(/\b\w/g, c => c.toUpperCase()))}</span><span class="c">${CFG.giftCoins[n] ?? ''}🪙</span><span class="e ${fx.good ? 'good' : 'bad'}">${fx.icon} ${esc(fx.label)}</span></div>`;
  }).join('');
  $('followfx').textContent = `${FX[CFG.follow].icon} ${FX[CFG.follow].label}`;
  $('sharefx').textContent = `${FX[CFG.share].icon} ${FX[CFG.share].label}`;
}
function board(map, n, cls, unit) {
  const top = [...map.values()].sort((a, b) => b.pts - a.pts).slice(0, n);
  if (!top.length) return '<div class="empty">Nobody yet…</div>';
  return top.map((e, i) => `<div class="row"><span style="color:#94a3b8">${i + 1}</span>${av(e)}<span class="nm">${esc(e.name)}</span><span class="pt ${cls}">${Math.round(e.pts).toLocaleString('en-US')} ${unit}</span></div>`).join('');
}
let hudTick = 0;
const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function updateHud(dt) {
  $('lvln').textContent = G.level;
  const need = xpNeed(G.level);
  $('xptxt').textContent = `${Math.floor(G.xp)} / ${need}`; $('xpfill').style.width = clamp(G.xp / need * 100, 0, 100) + '%';
  $('hptxt').textContent = G.shieldT > 0 ? `🛡️ SHIELD ${Math.ceil(G.shieldT)} s` : `${Math.ceil(G.hp)} / ${maxHp()}`;
  $('hpfill').style.width = clamp(G.hp / maxHp() * 100, 0, 100) + '%'; $('hpfill').classList.toggle('shield', G.shieldT > 0);
  const alive = G.zombies.filter(z => z.state !== 'dying').length;
  const st = stats(), buffs = [G.rapidT > 0 && `⚡ ${Math.ceil(G.rapidT)}s`, G.turretT > 0 && `🔫 ${Math.ceil(G.turretT)}s`, G.jamT > 0 && `🔧 JAMMED ${Math.ceil(G.jamT)}s`].filter(Boolean);
  $('sub').innerHTML = [`🌙 Night ${G.night} · ${mmss(Math.max(0, CFG.nightSeconds - G.nightT))} left`, `🏆 Wins ${G.wins}`, `🧟 ${alive + G.queue.length} coming`, `💀 ${G.kills.toLocaleString('en-US')} kills`, `🔫 ${st.barrels}× ${st.dmg.toFixed(1)} dmg`, ...buffs]
    .map(c => `<span class="chip">${c}</span>`).join('');
  $('conn').textContent = G.connected ? (G.username ? '@' + G.username : 'connected') : G.note || (G.mode === 'sim' ? 'simulator' : 'waiting for LIVE');
  if (bannerT > 0 && (bannerT -= dt) <= 0) document.querySelector('#banner .b').classList.remove('on');
  if ((hudTick += dt) > 0.5) { hudTick = 0; $('senders').innerHTML = board(G.senders, 4, 'bad', 'pts'); $('defenders').innerHTML = board(G.defenders, 3, 'good', 'pts'); }
}

// ---------------- sound (quiet and varied: shots are short clicks, never a drone) ----------------
let actx = null, master = null;
const ac = () => { if (!actx) { actx = new (window.AudioContext || window.webkitAudioContext)(); master = actx.createGain(); master.gain.value = 0.8; master.connect(actx.destination); } return actx; };
function tone(f, d, type = 'triangle', v = 0.06, w = 0, slide = 0) { try { const a = ac(), t = a.currentTime + w, o = a.createOscillator(), g = a.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + d); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(g).connect(master); o.start(t); o.stop(t + d); } catch {} }
function noiseBurst(d, f, v, type = 'lowpass') { try { const a = ac(), n = Math.floor(a.sampleRate * d), b = a.createBuffer(1, n, a.sampleRate), x = b.getChannelData(0); for (let i = 0; i < n; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2); const s = a.createBufferSource(), fl = a.createBiquadFilter(), g = a.createGain(); s.buffer = b; fl.type = type; fl.frequency.value = f; g.gain.value = v; s.connect(fl).connect(g).connect(master); s.start(); } catch {} }
let lastShot = 0, lastSplat = 0, groans = 0;
const sfx = {
  shot(turret) { const n = performance.now(); if (n - lastShot < 70) return; lastShot = n; noiseBurst(0.05, turret ? 2400 : 3200 + Math.random() * 800, 0.07, 'bandpass'); tone(turret ? 700 : 900 + Math.random() * 200, 0.05, 'square', 0.01, 0, 300); },
  splat(l) { const n = performance.now(); if (n - lastSplat < 90) return; lastSplat = n; noiseBurst(0.12, 600 + Math.random() * 400, 0.12); if (l >= 2 || Math.random() < 0.25) tone(160 - l * 15 + Math.random() * 30, 0.3, 'sawtooth', 0.025, 0, 70); },
  hit() { noiseBurst(0.2, 300, 0.25); },
  good() { tone(660, 0.12); tone(990, 0.18, 'triangle', 0.06, 0.08); },
  bad() { tone(220, 0.35, 'sawtooth', 0.04, 0, 90); },
  boom() { noiseBurst(0.9, 220, 0.5); tone(70, 0.6, 'sine', 0.12, 0, 35); },
  jet() { noiseBurst(2.2, 1200, 0.25, 'bandpass'); },
  boss() { tone(90, 1.2, 'sawtooth', 0.06, 0, 45); tone(95, 1.2, 'sawtooth', 0.05, 0.05, 48); },
  level() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, 'square', 0.04, i * 0.08)); },
  lose() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.35, 'sawtooth', 0.04, i * 0.18)); },
  win() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 0.3, 'square', 0.05, i * 0.13)); noiseBurst(2.5, 2500, 0.12); },
  groan() { tone(110 + Math.random() * 60, 0.9, 'sawtooth', 0.018, 0, 80 + Math.random() * 30); },
};
addEventListener('pointerdown', () => { try { ac().resume(); } catch {} });

// ---------------- main loop ----------------
const camPos = new THREE.Vector3(0, 20, 40), camLook = new THREE.Vector3(0, 0, 2);
let spawnAcc = 0, last = performance.now();
function step(dt) {
  G.stateT += dt; hurtCd -= dt;
  if (G.state === 'play') {
    G.nightT += dt;
    G.hp = Math.min(maxHp(), G.hp + stats().regen * dt);
    // release queued zombies a few at a time so a tap storm becomes a stream down the street
    spawnAcc += dt * (8 + G.queue.length * 0.2);
    while (spawnAcc >= 1 && G.queue.length && G.zombies.filter(z => z.state !== 'dying').length < CFG.maxZombies) { spawnAcc -= 1; spawnZombie(G.queue.shift()); }
    spawnAcc = Math.min(spawnAcc, 3);
    if (G.nightT >= CFG.nightSeconds) {
      G.state = 'dawn'; G.stateT = 0; G.wins++;
      banner('🌅 NIGHT SURVIVED!', `+1 win · ${G.wins} total · night ${G.night + 1} will be tougher`, '#4ade80', 4);
      sfx.win(); window.HYPE && HYPE.celebrate();
      for (const z of G.zombies) if (z.state !== 'dying') { z.state = 'dying'; z.dieT = 0; z.t.element.classList.add('dead'); }
    }
    if (Math.random() < dt * Math.min(1.5, G.zombies.length * 0.03) && groans < 3) { groans++; sfx.groan(); setTimeout(() => groans--, 900); }
  } else if (G.state === 'overrun' && G.stateT > 4) {
    G.state = 'play'; G.hp = maxHp(); G.nightT = 0;
    banner(`🌙 NIGHT ${G.night}`, 'Try again: hold the barricade!', '#a78bfa', 2.5);
  } else if (G.state === 'dawn' && G.stateT > 5) {
    G.state = 'play'; G.night++; G.nightT = 0; G.hp = maxHp();
    banner(`🌙 NIGHT ${G.night}`, `Zombies are ${Math.round(CFG.nightGrowth * (G.night - 1) * 100)}% tougher`, '#a78bfa', 2.5);
  }
  G.zombies = G.zombies.filter(z => {
    const keep = updateZombie(z, dt);
    if (!keep) { z.t.element.remove(); z.r.g.remove(z.t); scene.remove(z.r.g); }
    return keep;
  });
  updateShooting(dt);
  updateFx(dt);
  // hero idle sway, aiming crouch
  const h = hero.r; h.body.position.y = Math.sin(performance.now() / 400) * 0.02; h.legL.rotation.x = 0.15; h.legR.rotation.x = -0.25;
}
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  step(dt);
  updateParticles(dt);
  // dawn lights the street up; HYPE MODE turns it into a party
  const HL = window.HYPE ? HYPE.level() : 0, t = now / 1000;
  if (G.state === 'dawn') { hemi.color.setHex(0xffd1a1); hemi.intensity = 0.9 + Math.min(1, G.stateT / 2) * 0.8; }
  else if (HL === 3) { hemi.color.setHSL((t * 0.15) % 1, 0.7, 0.7); hemi.intensity = 1.1; }
  else { hemi.color.setHex(0x8fa6ff); hemi.intensity = 0.9; }
  camera.position.copy(camPos); camera.lookAt(camLook);
  updateHud(dt);
  renderer.render(scene, camera); labels.render(scene, camera);
  requestAnimationFrame(frame);
}
heroLook();
requestAnimationFrame(frame);
banner('🧟 ZOMBIE BLOCK PARTY', 'Every like sends a zombie · hold the barricade till dawn', '#a3e635', 3.5);

// ---------------- bridge server ----------------
let ws = null;
function connect() {
  try { ws = new WebSocket(WS_URL); } catch { return; }
  ws.onmessage = e => { try { handle(JSON.parse(e.data)); } catch {} };
  ws.onclose = () => { ws = null; G.connected = false; setTimeout(connect, 3000); };
}
if (CLOUD && window.TikTokCloud) TikTokCloud.start(CLOUD, handle); else if (USE_BRIDGE) connect();

// ---------------- simulator ----------------
const FIRST = ['Kai', 'Zara', 'Leo', 'Maya', 'Thabo', 'Lena', 'Omar', 'Sofia', 'Jay', 'Nia', 'Luca', 'Aiden', 'Priya', 'Mateo', 'Amara', 'Finn', 'Yuki', 'Sipho', 'Chloe', 'Ravi', 'Emma', 'Noah'];
const simUsers = Array.from({ length: 40 }, (_, i) => ({ id: 'sim' + i, name: pick(FIRST) + pick(['', '_fc', '99', '.zz', '_7', 'xo']), avatar: '' }));
const simSend = ev => { ev.sim = true; ev.user = ev.user || pick(simUsers); if (ws && ws.readyState === 1) ws.send(JSON.stringify(ev)); else handle(ev); };
const giftNames = Object.keys(CFG.gifts), title = s => s.replace(/\b\w/g, c => c.toUpperCase());
const SIM = {
  likes: () => simSend({ type: 'like', count: 10 }),
  comment: () => simSend({ type: 'comment', text: 'get them!' }),
  follow: () => simSend({ type: 'follow' }),
  share: () => simSend({ type: 'share' }),
  levelup: () => apply('levelup', pick(simUsers)),
  gift: n => simSend({ type: 'gift', gift: title(n), count: 1, diamonds: CFG.giftCoins[n] || 1 }),
};
let storm = null, tapStorm = 0;
function toggleStorm() {
  const b = $('stormBtn');
  if (storm) { clearInterval(storm); storm = null; b.textContent = '🤖 Start bot crowd'; return; }
  b.textContent = '⏹ Stop bot crowd';
  storm = setInterval(() => {
    if (Math.random() < 0.004) tapStorm = 20;   // now and then the bot crowd goes wild for a few seconds, as a real LIVE does
    if (tapStorm > 0) { tapStorm--; simSend({ type: 'like', count: 3 + Math.floor(Math.random() * 5) }); }
    const r = Math.random();
    if (r < 0.45) simSend({ type: 'like', count: 1 + Math.floor(Math.random() * 3) });
    else if (r < 0.75) SIM.comment();
    else if (r < 0.78) SIM.share();
    else if (r < 0.8) SIM.follow();
    else if (r < 0.95) SIM.gift(pick(giftNames.slice(0, 6)));
    else if (r < 0.985) SIM.gift(pick(giftNames.slice(0, 9)));
    else SIM.gift(pick(giftNames));
  }, 400);
}
if (Q.has('sim')) {
  G.mode = 'sim'; $('sim').style.display = 'block';
  $('simgifts').innerHTML = giftNames.map((n, i) => { const fx = FX[CFG.gifts[n]]; return `<button class="${fx.good ? 'good' : 'bad'}" data-g="${esc(n)}">${'1234567890-'[i] || ''} · ${esc(title(n))} → ${fx.icon} ${esc(fx.label)}</button>`; }).join('');
  document.querySelectorAll('#sim button').forEach(b => b.onclick = () => b.dataset.g ? SIM.gift(b.dataset.g) : b.dataset.a === 'storm' ? toggleStorm() : SIM[b.dataset.a]());
  addEventListener('keydown', e => {
    const k = e.key.toLowerCase(), gi2 = '1234567890-'.indexOf(k);
    if (gi2 >= 0 && giftNames[gi2]) SIM.gift(giftNames[gi2]);
    else if (k === 'l') SIM.likes(); else if (k === 'c') SIM.comment(); else if (k === 'f') SIM.follow(); else if (k === 's') SIM.share(); else if (k === 'u') SIM.levelup(); else if (k === 'b') toggleStorm();
  });
  { // the panel folds away: tap its title (a hosted copy starts folded so the game shows in full)
    const box = document.getElementById('sim'), h = box.querySelector('h3'), t = h.textContent;
    const set = min => { box.classList.toggle('min', min); h.textContent = (min ? '▸ ' : '▾ ') + t; };
    h.onclick = () => set(!box.classList.contains('min')); set(!!window.TIKTOK_HOSTED);
  }
  if (Q.has('auto')) toggleStorm();
}
// test hook: advance the game without waiting for frames (used by automated checks)
const advance = secs => { for (let t = 0; t < secs; t += 0.05) { step(0.05); updateParticles(0.05); } };
window.zombieParty = { handle, state: G, sim: SIM, apply, advance, stats, xpNeed, camera, camPos, camLook };
