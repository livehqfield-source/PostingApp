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
// ?lite=1 is smooth mode: lower resolution, no shadows or lamp lights, fewer effects (for a slow PC in LIVE Studio).
// Without it the game switches to smooth mode by itself if the frame rate drops for a while (?smooth=0 turns that off).
const LITE = Q.has('lite') && Q.get('lite') !== '0';
const $ = id => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------------- stage ----------------
const stage = $('stage');
const fit = () => { stage.style.transform = `translate(-50%,-50%) scale(${Math.min(innerWidth / 1080, innerHeight / 1920)})`; };
addEventListener('resize', fit); fit();

const renderer = new THREE.WebGLRenderer({ antialias: !LITE });
renderer.setPixelRatio(LITE ? 0.6 : 1); renderer.setSize(1080, 1920, false);
renderer.shadowMap.enabled = !LITE; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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
const NAMES = ['zombie_body', 'zombie_arm', 'zombie_leg', 'hero_body', 'hero_arm', 'hero_leg', 'blaster', 'shotgun', 'minigun', 'minigun_barrels', 'laser', 'barricade', 'car', 'lamp', 'house'];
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
const lampLights = [];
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
    const p = new THREE.PointLight(0xffc27a, 38, 16, 1.6); p.position.set(s * (ROAD / 2 - 0.6), 5.2, z); p.visible = !LITE; scene.add(p); lampLights.push(p);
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
const PMAX = LITE ? 1500 : 4000;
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
  if (!LITE && !smooth.on) { const fl = new THREE.PointLight(0xff8a3d, 160, r * 5, 2); fl.position.set(x, 2, z); scene.add(fl); flashes.push({ l: fl, t: 0.35 }); }
}
const flashes = [];
const smooth = { on: LITE, slow: 0, ema: 1 / 60, t: 0 };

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
const SIM_MODE = Q.has('sim');
const G = {
  level: 1, xp: 0, hp: CFG.heroHp, wins: 0, night: 1, nightT: 0, kills: 0, state: 'play', stateT: 0,
  zombies: [], queue: [], bullets: [], fx: [], nums: [], senders: new Map(), defenders: new Map(),
  shieldT: 0, rapidT: 0, jamT: 0, turretT: 0, fireCd: 0, turretCd: 0, tempGun: null, tempGunT: 0,
  streak: 0, streakT: 9, bestStreak: 0, slowT: 0, slowFocus: new THREE.Vector3(),
  connected: false, username: null, mode: 'offline', note: '',
};
const xpNeed = l => Math.round(6 * Math.pow(l, 1.7));
const maxHp = () => CFG.heroHp + 15 * (G.level - 1);
const HM = () => (window.HYPE ? HYPE.mult() : 1);   // HYPE MODE: the hero fires twice as fast
function credit(map, u, pts) { if (!u || pts <= 0) return; const e = map.get(u.id) || { name: u.name, avatar: u.avatar, pts: 0 }; e.pts += pts; e.name = u.name || e.name; e.avatar = u.avatar || e.avatar; map.set(u.id, e); }
// profile photos come from TikTok's image servers: only https addresses, with anything that could break out of url('') encoded
const safeUrl = u => (typeof u === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(u) ? u : typeof u === 'string' && /^https:\/\//.test(u) ? u.replace(/[^A-Za-z0-9\-._~:/?#[\]@!$&*+,;=%]/g, c => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')) : '');
const pfp = (u, cls = 'pf') => { const url = safeUrl(u && u.avatar); return `<span class="${cls}"${url ? ` style="background-image:url('${url}')"` : ''}>${url ? '' : esc(((u && u.name) || '?').charAt(0).toUpperCase())}</span>`; };
const handleOf = u => (u.handle || u.name || 'viewer').replace(/^@/, '');

// ---------------- weapons: the hero's gun changes as they level up ----------------
const WEAPONS = {
  pistol:  { name: 'PISTOL',  icon: '🔫', model: 'blaster', scale: 1.3, tip: 0.8,  color: 0x33e6ff },
  shotgun: { name: 'SHOTGUN', icon: '💥', model: 'shotgun', scale: 1.3, tip: 1.02, color: 0xff7a3d },
  minigun: { name: 'MINIGUN', icon: '🌀', model: 'minigun', scale: 1.15, tip: 1.2, color: 0xffc23d },
  laser:   { name: 'LASER',   icon: '⚡', model: 'laser',   scale: 1.3, tip: 0.86, color: 0xff2d95 },
};
const GUN_ORDER = ['pistol', 'shotgun', 'minigun', 'laser'];
const weaponFor = L => (L >= CFG.weaponLevels.laser ? 'laser' : L >= CFG.weaponLevels.minigun ? 'minigun' : L >= CFG.weaponLevels.shotgun ? 'shotgun' : 'pistol');
const curGun = () => (G.tempGunT > 0 ? G.tempGun : weaponFor(G.level));
function stats() {
  const L = G.level, D = 1.6 + 0.7 * (L - 1), w = curGun(), boost = (G.rapidT > 0 ? 2.5 : 1) * HM();
  const over = lv => Math.max(0, L - lv);
  let s;
  if (w === 'pistol') s = { dmg: D, rate: Math.min(12, 4 + 0.5 * (L - 1)), pellets: 1, spread: 0.02, pierce: L >= 6 ? 1 : 0, speed: 48, life: 1.4 };
  else if (w === 'shotgun') s = { dmg: D * 0.6, rate: 1.7 + 0.12 * over(4), pellets: 6 + Math.floor(L / 6), spread: 0.15, pierce: L >= 6 ? 1 : 0, speed: 46, life: 1.15 };
  else if (w === 'minigun') s = { dmg: D * 0.42, rate: 13 + 0.6 * over(8), pellets: 1, spread: 0.07, pierce: 1, speed: 55, life: 1.2 };
  else s = { dmg: D * 0.55, rate: 10, beam: true, pierce: 2 + Math.floor(over(12) / 4), pellets: 1 };
  s.rate = Math.min(s.beam ? 12 : 30, s.rate * (s.beam ? Math.min(1.2, boost) : boost));
  s.regen = 0.5 + 0.15 * L; s.gun = w;
  return s;
}

// ---------------- hero ----------------
const hero = (() => {
  const r = rigOf('hero'); r.g.position.set(0, 0, HERO_Z); r.g.scale.setScalar(1.35); scene.add(r.g);
  r.armL.rotation.x = r.armR.rotation.x = 1.45; r.armL.rotation.z = -0.35; r.armR.rotation.z = 0.15;
  const holder = new THREE.Group(); holder.position.set(0.12, 1.36, -0.62); r.g.add(holder);
  const glow = new THREE.MeshStandardMaterial({ color: 0x33e6ff, emissive: 0x33e6ff, emissiveIntensity: 3 });
  const laserGlow = new THREE.MeshStandardMaterial({ color: 0xff2d95, emissive: 0xff2d95, emissiveIntensity: 4 });
  const guns = {};
  for (const [id, W] of Object.entries(WEAPONS)) {
    const m = clone(W.model); m.scale.setScalar(W.scale); m.visible = false; holder.add(m);
    if (id === 'pistol') swapMat(m, 'glow', glow);
    if (id === 'laser') swapMat(m, 'glow', laserGlow);
    let spin = null;
    if (id === 'minigun') { spin = clone('minigun_barrels'); spin.position.set(0, 0, -0.34); m.add(spin); }
    const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.03, -W.tip); m.add(muzzle);
    guns[id] = { m, muzzle, spin };
  }
  const flash = new THREE.PointLight(0x8beeff, 0, 6, 2); flash.position.set(0.12, 1.5, -1.6); r.g.add(flash);
  const t = tag(r.g, '⭐ Lv 1 HERO', 'hero', 2.5);
  const shield = new THREE.Mesh(new THREE.BoxGeometry(12.4, 3.2, 0.25), new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x38bdf8, emissiveIntensity: 1.2, transparent: true, opacity: 0.35, depthWrite: false }));
  shield.position.set(0, 1.6, BARRIER_Z - 0.9); shield.visible = false; scene.add(shield);
  const turret = new THREE.Group(); const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 1.4, 10), new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.6, roughness: 0.4 }));
  post.position.y = 0.7; turret.add(post); const tg = clone('blaster'); tg.scale.setScalar(2); tg.position.y = 1.55; turret.add(tg); swapMat(tg, 'glow', new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xfacc15, emissiveIntensity: 3 }));
  turret.position.set(4.2, 0.3, BARRIER_Z + 0.4); turret.visible = false; scene.add(turret);
  // the laser beam: a glowing cylinder from the muzzle to whatever it burns through
  const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true); beamGeo.rotateX(Math.PI / 2); beamGeo.translate(0, 0, 0.5);
  const beam = new THREE.Group();
  beam.add(new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: 0xff2d95, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false })));
  beam.add(new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: 0xffe4f1, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false })));
  beam.children[0].scale.set(0.16, 0.16, 1); beam.children[1].scale.set(0.05, 0.05, 1); beam.visible = false; scene.add(beam);
  return { r, holder, guns, glow, laserGlow, flash, t, shield, turret, tgun: tg, beam, beamT: 0, recoil: 0, gun: null, swapT: 0, spinV: 0 };
})();
const GLOW = [0x33e6ff, 0x4ade80, 0xfacc15, 0xf97316, 0xec4899, 0xa855f7, 0xffffff];
function heroLook() {
  hero.glow.color.setHex(GLOW[Math.min(GLOW.length - 1, Math.floor((G.level - 1) / 3))]); hero.glow.emissive.copy(hero.glow.color);
  const W = WEAPONS[curGun()];
  hero.t.element.innerHTML = `⭐ Lv ${G.level} ${esc(G.username ? '@' + G.username : 'HERO')} · ${W.icon}`;
}
function showGun(id) {
  if (hero.gun === id) return;
  for (const [k, g] of Object.entries(hero.guns)) g.m.visible = k === id;
  hero.gun = id; hero.swapT = 0.5; heroLook();
}
function announceGun(id, why) {
  const W = WEAPONS[id];
  banner(`${W.icon} NEW WEAPON: ${W.name}!`, why, '#' + W.color.toString(16).padStart(6, '0'), 2.6);
  sfx.newgun();
}

// ---------------- zombies ----------------
const SHIRTS = [0x3b82f6, 0x0d9488, 0xa16207, 0x65a30d, 0x6b7280, 0xbe185d, 0x7c2d12].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 }));
const TIER_SHIRT = {}; for (const [k, z] of Object.entries(CFG.zombies)) if (z.shirt) TIER_SHIRT[k] = new THREE.MeshStandardMaterial({ color: z.shirt, roughness: 0.9 });
const BOSS_SKIN = new THREE.MeshStandardMaterial({ color: 0x9f1239, roughness: 0.7 });
const LAVA = new THREE.MeshStandardMaterial({ color: 0xff7a00, emissive: 0xff5a00, emissiveIntensity: 2 });   // exploders' glowing belly (pulses)
const PLATE = new THREE.MeshStandardMaterial({ color: 0x9ca3af, metalness: 0.85, roughness: 0.3 });
const HELMET_GEO = new THREE.SphereGeometry(0.27, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), PLATE_GEO = new THREE.BoxGeometry(0.58, 0.42, 0.12), BELLY_GEO = new THREE.SphereGeometry(0.27, 14, 10);
const ICON = { walker: '', runner: '🏃', crawler: '🕷️', exploder: '💥', brute: '💪', armored: '🛡️', tank: '🦍', boss: '👹' };
function sendZombie(kind, u, n = 1) {
  for (let i = 0; i < n; i++) G.queue.push({ kind, u });
  credit(G.senders, u, CFG.zombies[kind].level * n);
  if (G.queue.length > 400) G.queue.splice(0, G.queue.length - 400);
}
function spawnZombie({ kind, u }) {
  const T = CFG.zombies[kind], r = rigOf('zombie'), s = T.size * 1.25;
  swapMat(r.g, 'shirt', TIER_SHIRT[kind] || pick(SHIRTS));
  if (kind === 'boss') swapMat(r.g, 'skin', BOSS_SKIN);
  if (T.explode) { const b = new THREE.Mesh(BELLY_GEO, LAVA); b.position.set(0, 1.12, -0.12); r.body.add(b); }
  if (T.armor) {
    const h = new THREE.Mesh(HELMET_GEO, PLATE); h.position.set(0.03, 1.8, -0.04); h.castShadow = true; r.body.add(h);
    const pl = new THREE.Mesh(PLATE_GEO, PLATE); pl.position.set(0, 1.15, -0.17); pl.castShadow = true; r.body.add(pl);
  }
  r.g.scale.setScalar(s); r.g.rotation.y = Math.PI;
  if (T.crawl) r.g.rotation.x = 1.25;   // on all fours, head first
  const x = rand(-X_MAX + s * 0.3, X_MAX - s * 0.3);
  r.g.position.set(x, 0, SPAWN_Z - rand(0, 5)); scene.add(r.g);
  const hp = T.hp * (1 + CFG.nightGrowth * (G.night - 1));
  const big = T.level >= 3 && kind !== 'boss';
  const t = tag(r.g, `<div class="tr">${pfp(u)}<span>Lv${T.level} ${ICON[kind]}${esc(u.name)}</span></div>${big ? '<div class="hp"><i style="width:100%"></i></div>' : ''}`, 'z' + T.level + (kind === 'walker' ? ' small' : ''), T.crawl ? 1.4 : 2.25);
  const z = { kind, T, u, r, t, s, hp, max: hp, x, state: 'walk', hitT: 0, dieT: 0, sway: rand(0, 6), speed: T.speed * rand(0.85, 1.15) };
  G.zombies.push(z);
  if (kind === 'boss') { banner('👹 BOSS INCOMING!', `@${handleOf(u)} sent a Lv 5 boss`, '#f43f5e', 2.6); sfx.boss(); }
  return z;
}
// src: { bullet, pierce, boom, beam } — armour only stops plain bullets; crawlers dodge some bullets
function hurt(z, dmg, src = {}) {
  if (z.state === 'dying') return;
  const p = z.r.g.position;
  if (z.T.dodge && src.bullet && Math.random() < z.T.dodge) { dmgNum(p, z, 'MISS', 'miss'); return; }
  let cls = '';
  if (z.T.armor && !src.pierce && !src.boom && !src.beam) { dmg *= z.T.armor; cls = 'blocked'; }
  z.hp -= dmg; z.hitT = 0.12;
  dmgNum(p, z, (cls ? '🛡️' : '') + (dmg >= 10 ? Math.round(dmg) : dmg.toFixed(1)), cls || (dmg >= 25 ? 'big' : ''));
  if (z.T.level >= 3 && z.kind !== 'boss') { const i = z.t.element.querySelector('.hp i'); if (i) i.style.width = Math.max(0, z.hp / z.max * 100) + '%'; }
  if (z.hp <= 0) kill(z, src);
}
function kill(z, src) {
  z.state = 'dying'; z.dieT = 0; G.kills++;
  z.t.element.classList.add('dead');
  const p = z.r.g.position;
  for (let i = 0; i < 18 * z.s; i++) emit(p.x, rand(0.5, 1.6) * z.s, p.z, rand(-3, 3), rand(1, 5), rand(-3, 3), rand(0.4, 0.9), pick([0x84cc16, 0x65a30d, 0xbef264]), 12);
  splat(p.x, p.z, z.s * rand(0.9, 1.4), z.kind === 'boss' ? 0x7f1d1d : pick([0x3f6212, 0x4d7c0f, 0x365314]));
  gainXp(z.T.xp);
  sfx.splat(z.T.level);
  // kill streaks
  G.streak = G.streakT < CFG.streakWindow ? G.streak + 1 : 1; G.streakT = 0;
  G.bestStreak = Math.max(G.bestStreak, G.streak);
  const name = CFG.streaks[G.streak]; if (name) streakPop(name, G.streak);
  if (z.T.explode) G.fx.push({ kind: 'zboom', x: p.x, z: p.z, t: -0.1, hero: false, u: z.u });
  if (z.kind === 'boss') bossDown(z);
}
function gainXp(n) {
  if (G.state !== 'play') return;
  G.xp += n;
  while (G.xp >= xpNeed(G.level)) { G.xp -= xpNeed(G.level); levelUp(); }
}
function levelUp(byGift) {
  const before = weaponFor(G.level);
  G.level++; G.hp = Math.min(maxHp(), G.hp + maxHp() * 0.3); heroLook();
  const p = hero.r.g.position; for (let i = 0; i < 70; i++) { const a = i / 70 * 6.283; emit(p.x + Math.cos(a), 0.3, p.z + Math.sin(a), Math.cos(a) * 5, rand(3, 7), Math.sin(a) * 5, 0.9, pick([0xfacc15, 0xffffff, 0x38bdf8]), 6); }
  window.HYPE && HYPE.confetti && HYPE.confetti();
  const now = weaponFor(G.level);
  if (now !== before && G.tempGunT <= 0) { announceGun(now, `Hero reached Lv ${G.level}`); return; }
  const st = stats(), perk = G.level === 6 ? ' · PIERCING ROUNDS!' : '';
  banner(`⭐ LEVEL ${G.level}!`, `Hero is stronger: ${st.dmg.toFixed(1)} dmg · ${st.rate.toFixed(1)} shots/s${perk}`, '#facc15', 2.2);
  sfx.level();
}
function updateZombie(z, dt) {
  const g = z.r.g, s = z.s;
  if (z.state === 'dying') {
    z.dieT += dt;
    if (z.T.crawl) g.position.y = -Math.max(0, z.dieT - 0.4) * 0.6 * s;
    else { g.rotation.x = -Math.min(1, z.dieT / 0.35) * Math.PI / 2; g.position.y = -Math.max(0, z.dieT - 0.7) * 0.8 * s; }
    return z.dieT < 1.6;
  }
  z.hitT = Math.max(0, z.hitT - dt);
  const front = BARRIER_Z - 0.7 - 0.35 * s - (z.T.crawl ? 0.8 * s : 0);
  let moved = 0;
  if (z.state === 'walk') {
    // don't walk through zombies already at the barricade: queue up behind them
    let stop = front;
    for (const o of G.zombies) if (o !== z && o.state === 'attack' && Math.abs(o.r.g.position.x - g.position.x) < 0.45 * (s + o.s)) stop = Math.min(stop, o.r.g.position.z - 0.55 * (s + o.s));
    const st = Math.max(0, Math.min(z.speed * dt, stop - g.position.z));
    g.position.z += st; moved = st;
    z.sway += dt * (z.T.crawl ? 4 : 2); g.position.x = clamp(z.x + Math.sin(z.sway) * (z.T.crawl ? 0.6 : 0.25), -X_MAX, X_MAX);
    if (g.position.z >= front - 0.02 || (st < 0.0005 && stop < front)) {
      z.state = 'attack'; z.atk = 0.5;
      // exploders blow up on the barricade (and on the zombies around them)
      if (z.T.explode) { z.state = 'dying'; z.dieT = 0; z.t.element.classList.add('dead'); G.fx.push({ kind: 'zboom', x: g.position.x, z: g.position.z, t: -0.05, hero: true, dmg: z.T.dmg, u: z.u }); g.visible = false; return false; }
    }
  } else {   // attack the barricade (or push at the zombies in front)
    z.atk -= dt;
    if (z.atk <= 0) { z.atk = 1; if (g.position.z >= front - 0.6) damageHero(z.T.dmg, z); }
    let stop = front;
    for (const o of G.zombies) if (o !== z && o.state === 'attack' && o.r.g.position.z > g.position.z && Math.abs(o.r.g.position.x - g.position.x) < 0.45 * (s + o.s)) stop = Math.min(stop, o.r.g.position.z - 0.55 * (s + o.s));
    if (stop > g.position.z + 0.05) { const st = Math.min(z.speed * dt, stop - g.position.z); g.position.z += st; moved = st; }
  }
  z.r.phase += moved / s * (z.T.crawl ? 6 : 3.4);
  const w = Math.sin(z.r.phase) * 0.55;
  z.r.legL.rotation.x = w; z.r.legR.rotation.x = -w;
  if (z.T.crawl) { z.r.armL.rotation.x = 0.9 + Math.sin(z.r.phase) * 0.6; z.r.armR.rotation.x = 0.9 - Math.sin(z.r.phase) * 0.6; }
  else {
    const reach = 1.35 + (z.state === 'attack' ? Math.sin(performance.now() / 120 + z.sway) * 0.4 : Math.sin(z.r.phase * 0.5) * 0.1);
    z.r.armL.rotation.x = reach; z.r.armR.rotation.x = z.state === 'attack' ? 2.7 - reach : reach + 0.12;
    z.r.body.rotation.z = Math.sin(z.r.phase * 0.5) * 0.08;
  }
  g.position.y = (z.T.crawl ? 0.12 : 0) + (z.hitT > 0 ? 0.05 : 0);
  return true;
}
let hurtCd = 0;
function damageHero(d, z) {
  if (G.state !== 'play') return;
  const x = z ? z.r.g.position.x : 0;
  if (G.shieldT > 0) { emit(x, 1.5, BARRIER_Z - 0.9, rand(-2, 2), rand(1, 3), -2, 0.4, 0x7dd3fc, 4); return; }
  G.hp -= d;
  if (hurtCd <= 0) { $('flash').style.background = '#ef4444'; $('flash').style.opacity = 0.18; setTimeout(() => ($('flash').style.opacity = 0), 90); hurtCd = 0.6; sfx.hit(); }
  for (let i = 0; i < 4; i++) emit(x, 1.2, BARRIER_Z - 0.3, rand(-1, 1), rand(1, 3), rand(0, 2), 0.5, 0xa16207, 9);
  if (G.hp <= 0) overrun();
}
function overrun() {
  G.hp = 0; G.state = 'overrun'; G.stateT = 0;
  const lost = G.level > 1;
  banner('💀 OVERRUN!', `The zombies broke through${lost ? ' · hero drops to Lv ' + (G.level - 1) : ''}${G.wins > 0 ? ' · -1 win' : ''}`, '#ef4444', 3.5);
  if (lost) G.level--; G.xp = 0; G.wins = Math.max(0, G.wins - 1); heroLook();
  for (const z of G.zombies) if (z.state !== 'dying') { z.state = 'dying'; z.dieT = 0; z.t.element.classList.add('dead'); }
  for (let i = 0; i < 5; i++) boom(rand(-5, 5), BARRIER_Z - rand(1, 8), 4);
  G.queue.length = 0; G.streak = 0; sfx.boom(); sfx.lose();
}

// ---------------- boss: health bar across the top with the sender's photo, slow motion when it falls ----------------
function bossDown(z) {
  const p = z.r.g.position;
  G.slowT = 1.8; G.slowFocus.copy(p);
  boom(p.x, p.z, 5, 0xff3355); splat(p.x, p.z, 4, 0x7f1d1d);
  banner(`👹 @${handleOf(z.u)}'s BOSS IS DOWN!`, `+${z.T.xp} XP for the hero`, '#f43f5e', 3);
  sfx.bossdown(); window.HYPE && HYPE.celebrate && HYPE.celebrate();
}
let bossShown = null;
function updateBossBar() {
  const bosses = G.zombies.filter(z => z.kind === 'boss' && z.state !== 'dying').sort((a, b) => b.r.g.position.z - a.r.g.position.z);
  const b = bosses[0], el = $('boss');
  stage.classList.toggle('hasboss', !!b);
  if (!b) { el.style.display = 'none'; bossShown = null; return; }
  el.style.display = 'flex';
  if (bossShown !== b) {
    bossShown = b;
    el.querySelector('.bpf').outerHTML = pfp(b.u, 'bpf');
    el.querySelector('.bt').textContent = `@${handleOf(b.u)}'s BOSS`;
  }
  $('bossfill').style.width = clamp(b.hp / b.max * 100, 0, 100) + '%';
  el.querySelector('.bhp').textContent = `${Math.max(0, Math.ceil(b.hp)).toLocaleString('en-US')} HP${bosses.length > 1 ? ` · +${bosses.length - 1} more` : ''}`;
}

// ---------------- juice: damage numbers, goo splats, kill streaks ----------------
function dmgNum(p, z, text, cls) {
  const cap = smooth.on ? 8 : 30;
  if (G.nums.length >= cap) { const o = G.nums.shift(); o.o.element.remove(); o.o.removeFromParent(); }
  const el = document.createElement('div'); el.className = 'dmg ' + (cls || ''); el.textContent = text;
  const o = new CSS2DObject(el); o.position.set(p.x + rand(-0.4, 0.4), (z && z.T.crawl ? 1 : 1.9 * (z ? z.s : 1)) + rand(0, 0.3), p.z); scene.add(o);
  G.nums.push({ o, t: 0 });
}
function updateNums(dt) {
  for (let i = G.nums.length - 1; i >= 0; i--) {
    const n = G.nums[i]; n.t += dt; n.o.position.y += dt * 1.6; n.o.element.style.opacity = String(clamp(1.6 - n.t * 2.2, 0, 1));
    if (n.t > 0.75) { n.o.element.remove(); n.o.removeFromParent(); G.nums.splice(i, 1); }
  }
}
const SPLATS = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  x.fillStyle = '#fff';
  const blob = (cx, cy, r) => { x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill(); };
  blob(64, 64, 30); for (let i = 0; i < 14; i++) { const a = Math.random() * 6.283, d = 20 + Math.random() * 34; blob(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 4 + Math.random() * 9); }
  const t = new THREE.CanvasTexture(c);
  const n = smooth.on ? 40 : 160;
  const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, roughness: 0.25, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -2 }), n);
  m.count = 0; m.receiveShadow = true; m.frustumCulled = false; scene.add(m);
  return { m, n, next: 0 };
})();
const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpS = new THREE.Vector3(), tmpP = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
function splat(x, z, size, color) {
  const S = SPLATS, i = S.next; S.next = (S.next + 1) % S.n; S.m.count = Math.max(S.m.count, i + 1);
  tmpQ.setFromAxisAngle(UP, rand(0, 6.283)); tmpS.set(size * 1.6, 1, size * 1.6); tmpP.set(x, 0.02 + (i % 50) * 0.0004, z);
  S.m.setMatrixAt(i, tmpM.compose(tmpP, tmpQ, tmpS)); S.m.setColorAt(i, tmpC.set(color));
  S.m.instanceMatrix.needsUpdate = true; S.m.instanceColor.needsUpdate = true;
}
let streakT = 0;
function streakPop(name, n) {
  const el = $('streak'); el.querySelector('.t').textContent = name; el.querySelector('.n').textContent = `${n} KILLS`;
  el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); streakT = 1.4;
  sfx.streak(Object.keys(CFG.streaks).indexOf(String(n)));
}

// ---------------- shooting ----------------
const BULLET_GEO = new THREE.CapsuleGeometry(0.06, 0.7, 2, 6); BULLET_GEO.rotateX(Math.PI / 2);
const MAT = {
  pistol: new THREE.MeshBasicMaterial({ color: 0xbff8ff }), shotgun: new THREE.MeshBasicMaterial({ color: 0xffa35c }),
  minigun: new THREE.MeshBasicMaterial({ color: 0xffe066 }), turret: new THREE.MeshBasicMaterial({ color: 0xffe066 }),
};
const bulletPool = [];
function fire(from, target, s, mat, off = 0, scale = 1) {
  const b = bulletPool.pop() || new THREE.Mesh(BULLET_GEO, mat);
  b.material = mat; b.scale.setScalar(scale); b.position.copy(from); b.visible = true; scene.add(b);
  const aim = target.r.g.position.clone(); aim.y = target.T.crawl ? 0.35 * target.s : 1.1 * target.s;
  const v = aim.sub(from); v.applyAxisAngle(UP, off + rand(-s.spread, s.spread) * (s.pellets > 1 ? 0.3 : 1)); v.normalize().multiplyScalar(s.speed || 48);
  b.lookAt(b.position.clone().add(v));
  G.bullets.push({ m: b, v, dmg: s.dmg, pierce: s.pierce, src: { bullet: true, pierce: s.pierce > 0 }, life: s.life || 1.4, hit: new Set() });
}
function targets(n) {
  // nearest zombies to the barricade that are on screen (out of the fog)
  return G.zombies.filter(z => z.state !== 'dying' && z.r.g.position.z > SPAWN_Z + 5).sort((a, b) => b.r.g.position.z - a.r.g.position.z).slice(0, n);
}
const mp = new THREE.Vector3(), bEnd = new THREE.Vector3();
let lastFired = 0;
function fireLaser(from, target, s) {
  const dx = target.r.g.position.x - from.x, dz = target.r.g.position.z - from.z, len = Math.hypot(dx, dz) || 1, ux = dx / len, uz = dz / len;
  const hits = [];
  for (const z of G.zombies) {
    if (z.state === 'dying' || z.r.g.position.z < SPAWN_Z + 5) continue;
    const px = z.r.g.position.x - from.x, pz = z.r.g.position.z - from.z, t = px * ux + pz * uz;
    if (t < 0) continue;
    if (Math.abs(px * uz - pz * ux) < 0.5 * z.s + 0.15) hits.push([t, z]);
  }
  hits.sort((a, b) => a[0] - b[0]);
  const burn = hits.slice(0, s.pierce + 1);
  for (const [, z] of burn) { hurt(z, s.dmg, { beam: true, pierce: true }); const p = z.r.g.position; for (let k = 0; k < 3; k++) emit(p.x, 1.2 * z.s, p.z, rand(-2, 2), rand(1, 3), rand(-2, 2), 0.3, 0xff7ac0, 4); }
  const reach = burn.length > s.pierce ? burn[burn.length - 1][0] : 60;
  bEnd.set(from.x + ux * reach, target.T.crawl ? 0.4 : 1.2 * target.s, from.z + uz * reach);
  hero.beam.position.copy(from); hero.beam.lookAt(bEnd); hero.beam.scale.set(1, 1, from.distanceTo(bEnd)); hero.beam.visible = true; hero.beamT = 0.09;
}
function updateShooting(dt) {
  const s = stats();
  showGun(s.gun);
  const gun = hero.guns[s.gun];
  hero.recoil = Math.max(0, hero.recoil - dt * 8);
  G.fireCd -= dt; G.turretCd -= dt;
  const tg = targets(s.gun === 'minigun' ? 3 : 1);
  let firing = false;
  if (tg.length) {
    const p = tg[0].r.g.position, hp = hero.r.g.position;
    turn(hero.r.g, headingTo(p.x - hp.x, p.z - hp.z), dt, 12);
    if (G.jamT <= 0 && G.state === 'play' && G.fireCd <= 0) {
      G.fireCd = 1 / s.rate; firing = true;
      gun.muzzle.getWorldPosition(mp);
      if (s.beam) fireLaser(mp, tg[0], s);
      else if (s.pellets > 1) { for (let i = 0; i < s.pellets; i++) fire(mp, tg[0], s, MAT.shotgun, (i / (s.pellets - 1) - 0.5) * 2 * s.spread, 0.7); }
      else fire(mp, tg[Math.floor(Math.random() * tg.length)], s, MAT[s.gun], 0, s.gun === 'minigun' ? 0.75 : 1);
      hero.recoil = s.gun === 'shotgun' ? 2.5 : 1; hero.flash.color.setHex(WEAPONS[s.gun].color); hero.flash.intensity = smooth.on ? 0 : 30;
      const spinUp = performance.now() - lastFired > 600; lastFired = performance.now();
      sfx.shot(s.gun, spinUp);
    }
  } else turn(hero.r.g, 0, dt, 4);
  // minigun barrels spin while it fires; the laser core pulses; a new gun spins in
  hero.spinV += ((performance.now() - lastFired < 250 ? 40 : 0) - hero.spinV) * Math.min(1, dt * 4);
  if (gun.spin) gun.spin.rotation.z += hero.spinV * dt;
  hero.laserGlow.emissiveIntensity = 3 + Math.sin(performance.now() / 60) * 1.5;
  hero.holder.position.z = -0.62 + hero.recoil * 0.06;
  if (hero.swapT > 0) { hero.swapT -= dt; const k = 1 - hero.swapT / 0.5; hero.holder.rotation.z = (1 - k) * Math.PI * 2; hero.holder.scale.setScalar(0.4 + 0.6 * k + Math.sin(k * Math.PI) * 0.3); }
  else { hero.holder.rotation.z = 0; hero.holder.scale.setScalar(1); }
  hero.flash.intensity *= Math.exp(-dt * 30);
  if (hero.beamT > 0 && (hero.beamT -= dt) <= 0) hero.beam.visible = false;
  if (G.turretT > 0) {
    G.turretT -= dt; hero.turret.visible = true;
    const t2 = targets(1)[0];
    if (t2) {
      const p = t2.r.g.position, q = hero.turret.position; hero.tgun.rotation.y = headingTo(p.x - q.x, p.z - q.z);
      if (G.turretCd <= 0 && G.state === 'play') { G.turretCd = 1 / 6; mp.set(q.x, 1.9, q.z); fire(mp, t2, { dmg: 1.2 + 0.5 * G.level, pierce: 0, spread: 0.02, pellets: 1, speed: 48 }, MAT.turret); sfx.shot('turret'); }
    }
  } else hero.turret.visible = false;
  for (let i = G.bullets.length - 1; i >= 0; i--) {
    const b = G.bullets[i]; b.life -= dt; b.m.position.addScaledVector(b.v, dt);
    let done = b.life <= 0 || b.m.position.z < SPAWN_Z - 6;
    if (!done) for (const z of G.zombies) {
      if (z.state === 'dying' || b.hit.has(z)) continue;
      const p = z.r.g.position, r = 0.45 * z.s;
      if (Math.abs(p.z - b.m.position.z) < r + 0.4 && Math.abs(p.x - b.m.position.x) < r && b.m.position.y < (z.T.crawl ? 0.9 : 2.1) * z.s) {
        b.hit.add(z); hurt(z, b.dmg, b.src);
        for (let k = 0; k < 3; k++) emit(b.m.position.x, b.m.position.y, b.m.position.z, rand(-2, 2), rand(0, 3), rand(-3, 0), 0.3, 0x9ae66e, 6);
        if (b.pierce-- <= 0) { done = true; break; }
      }
    }
    if (done) { scene.remove(b.m); bulletPool.push(b.m); G.bullets.splice(i, 1); }
  }
}

// ---------------- gift effects ----------------
function dmgArea(x, z, r, dmg, src = { boom: true }) {
  for (const zz of G.zombies) { const p = zz.r.g.position; if (Math.hypot(p.x - x, p.z - z) < r + 0.4 * zz.s) hurt(zz, dmg, src); }
}
function densest() {
  let best = null, bs = -1;
  for (const z of G.zombies) { if (z.state === 'dying' || z.r.g.position.z < SPAWN_Z + 5) continue; let s = 0; for (const o of G.zombies) if (o.state !== 'dying' && o.r.g.position.distanceTo(z.r.g.position) < 4) s += o.T.level; if (s > bs) { bs = s; best = z; } }
  return best ? best.r.g.position.clone() : new THREE.Vector3(rand(-3, 3), 0, BARRIER_Z - 8);
}
function apply(effect, u, quiet) {
  const fx = FX[effect]; if (!fx) return;
  if (!quiet) { fx.good ? sfx.good() : sfx.bad(); card(fx.icon, `${u.name}`, `sent ${fx.label.toUpperCase()}`, fx.good, u); }
  if (fx.good) credit(G.defenders, u, { medkit: 3, grenade: 5, randomgun: 5, shield: 10, turret: 30, rapid: 30, airstrike: 100, levelup: 200 }[effect] || 1);
  switch (effect) {
    case 'walker': case 'runner': case 'brute': case 'tank': case 'boss': case 'armored': sendZombie(effect, u); break;
    case 'crawlers': sendZombie('crawler', u, 5); break;
    case 'exploders': sendZombie('exploder', u, 3); break;
    case 'horde': sendZombie('walker', u, 20); banner('🧟 HORDE!', `${u.name} sent 20 zombies`, '#a3e635', 2); break;
    case 'jam': G.jamT = 6; banner('🔧 GUN JAMMED!', `${u.name} jammed the hero's gun`, '#f87171', 2); break;
    case 'medkit': G.hp = Math.min(maxHp(), G.hp + 30); break;
    case 'randomgun': {
      const id = pick(GUN_ORDER.filter(g => g !== curGun()));
      G.tempGun = id; G.tempGunT = CFG.randomGunSecs; announceGun(id, `${u.name} rolled the dice · ${CFG.randomGunSecs} s`);
      break;
    }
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
  if (G.tempGunT > 0 && (G.tempGunT -= dt) <= 0) { G.tempGun = null; card('🎲', 'Random weapon over', `back to the ${WEAPONS[weaponFor(G.level)].name.toLowerCase()}`, true); }
  hero.shield.visible = G.shieldT > 0; hero.shield.material.opacity = 0.25 + Math.sin(performance.now() / 150) * 0.08;
  LAVA.emissiveIntensity = 1.5 + Math.sin(performance.now() / 90) * 1.2;
  for (let i = flashes.length - 1; i >= 0; i--) { const f = flashes[i]; f.t -= dt; f.l.intensity *= Math.exp(-dt * 10); if (f.t <= 0) { scene.remove(f.l); flashes.splice(i, 1); } }
  for (let i = G.fx.length - 1; i >= 0; i--) {
    const f = G.fx[i]; f.t += dt;
    if (f.kind === 'grenade') {
      const k = Math.min(1, f.t / 0.9); f.m.position.lerpVectors(f.from, f.to, k); f.m.position.y += Math.sin(k * Math.PI) * 6; f.m.rotation.x += dt * 10;
      if (k >= 1) { scene.remove(f.m); boom(f.to.x, f.to.z, 4); splat(f.to.x, f.to.z, 2.6, 0x1c1917); dmgArea(f.to.x, f.to.z, 4, 25 + 6 * G.level); sfx.boom(); G.fx.splice(i, 1); }
    } else if (f.kind === 'strike') {
      if (f.t >= 0 && !f.done) { f.done = true; boom(f.x, f.z, 5.5, 0xff5a1f); splat(f.x, f.z, 3.5, 0x1c1917); dmgArea(f.x, f.z, 7, 9999); sfx.boom(); }
      if (f.t > 0.5) G.fx.splice(i, 1);
    } else if (f.kind === 'zboom') {   // an exploder goes off: hurts the zombies around it, and the barricade if it got there
      if (f.t >= 0) {
        G.fx.splice(i, 1);
        boom(f.x, f.z, 3.5, 0xff7a00); splat(f.x, f.z, 2.4, 0x1c1917); sfx.boom();
        dmgArea(f.x, f.z, 3.5, 20 + 3 * G.level);
        if (f.hero) damageHero(f.dmg, null); else if (f.z > BARRIER_Z - 3) damageHero(8, null);
      }
    }
  }
}

// ---------------- records that last between streams, and the current run survives a page reload ----------------
const PERSIST = !SIM_MODE || Q.has('persist');
const KEY = 'zombie-party:' + (CLOUD ? String(CLOUD).toLowerCase().replace(/^@/, '') : BRIDGE ? 'bridge' : 'local');
const today = () => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const REC_LABEL = { night: 'Best night', level: 'Top level', kills: 'Most kills', streak: 'Best streak' };
const REC_MIN = { night: 2, level: 3, kills: 50, streak: 5 };   // a first record below these is set quietly
let REC = { night: { v: 1, d: '' }, level: { v: 1, d: '' }, kills: { v: 0, d: '' }, streak: { v: 0, d: '' } };
const announced = {};
function load(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } }
function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
if (PERSIST) {
  if (Q.has('reset')) { try { localStorage.removeItem(KEY + ':run'); if (Q.get('reset') === 'all') localStorage.removeItem(KEY + ':records'); } catch {} }
  const r = load(KEY + ':records'); if (r) for (const k of Object.keys(REC)) if (r[k] && typeof r[k].v === 'number') REC[k] = r[k];
  const run = load(KEY + ':run');
  if (run && Date.now() - run.t < CFG.resumeHours * 3600e3) {
    Object.assign(G, { level: run.level | 0 || 1, xp: +run.xp || 0, wins: run.wins | 0, night: run.night | 0 || 1, nightT: +run.nightT || 0, kills: run.kills | 0, bestStreak: run.bestStreak | 0 });
    for (const [m, list] of [[G.senders, run.senders], [G.defenders, run.defenders]]) for (const e of list || []) if (e && e.id) m.set(e.id, { name: String(e.name || ''), avatar: e.avatar || '', pts: +e.pts || 0 });
    G.hp = maxHp(); G.resumed = true;
  }
}
function saveRun() {
  if (!PERSIST) return;
  const top = m => [...m.entries()].sort((a, b) => b[1].pts - a[1].pts).slice(0, 10).map(([id, e]) => ({ id, name: e.name, avatar: e.avatar, pts: e.pts }));
  save(KEY + ':run', { t: Date.now(), level: G.level, xp: G.xp, wins: G.wins, night: G.night, nightT: G.nightT, kills: G.kills, bestStreak: G.bestStreak, senders: top(G.senders), defenders: top(G.defenders) });
}
function checkRecords() {
  if (!PERSIST) return;
  const now = { night: G.night, level: G.level, kills: G.kills, streak: G.bestStreak };
  let changed = false;
  for (const k of Object.keys(REC)) {
    if (now[k] <= REC[k].v) continue;
    const old = REC[k];
    if (old.v >= REC_MIN[k] && !announced[k]) {
      announced[k] = true;
      banner(`🏆 NEW RECORD!`, `${REC_LABEL[k]}: ${fmtRec(k, now[k])} · beat ${fmtRec(k, old.v)}${old.d ? ' from ' + old.d : ''}`, '#fde047', 3.5);
      sfx.record(); window.HYPE && HYPE.confetti && HYPE.confetti();
    }
    REC[k] = { v: now[k], d: today() }; changed = true;
  }
  if (changed) save(KEY + ':records', REC);
}
const fmtRec = (k, v) => (k === 'night' ? 'night ' + v : k === 'level' ? 'Lv ' + v : k === 'kills' ? v.toLocaleString('en-US') + ' kills' : '×' + v + ' streak');
addEventListener('pagehide', saveRun);

// ---------------- smooth mode: switch on by itself if the frame rate stays low ----------------
function goSmooth(why) {
  if (smooth.on) return;
  smooth.on = true;
  renderer.shadowMap.enabled = false; renderer.setPixelRatio(0.75); renderer.setSize(1080, 1920, false);
  scene.traverse(o => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => (m.needsUpdate = true)); });
  for (const l of lampLights) l.visible = false;
  console.info('Zombie Block Party: smooth mode on (' + why + ')');
}
function watchFps(rdt) {
  if (smooth.on || Q.get('smooth') === '0' || document.hidden) return;
  smooth.t += rdt; smooth.ema += (rdt - smooth.ema) * 0.05;
  if (smooth.t < 6) return;
  smooth.slow = smooth.ema > 1 / 34 ? smooth.slow + rdt : 0;
  if (smooth.slow > 4) goSmooth(`about ${Math.round(1 / smooth.ema)} fps`);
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
      const once = ['airstrike', 'shield', 'turret', 'rapid', 'jam', 'horde', 'boss', 'crawlers', 'exploders', 'randomgun'].includes(eff);
      const times = once ? 1 : Math.min(ev.count || 1, 10);
      for (let i = 0; i < times; i++) apply(eff, u, i > 0);
      break;
    }
  }
}

// ---------------- HUD ----------------
function card(icon, title, sub, good, u) {
  const c = document.createElement('div'); c.className = 'card' + (good ? '' : ' bad');
  c.innerHTML = `${u && u.avatar ? pfp(u, 'cpf') : `<span class="ic">${icon}</span>`}<div><div class="t">${u && u.avatar ? icon + ' ' : ''}${esc(title)}</div><div class="s">${esc(sub)}</div></div>`;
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
  return top.map((e, i) => `<div class="row"><span style="color:#94a3b8">${i + 1}</span>${pfp(e, 'av')}<span class="nm">${esc(e.name)}</span><span class="pt ${cls}">${Math.round(e.pts).toLocaleString('en-US')} ${unit}</span></div>`).join('');
}
let hudTick = 0, saveTick = 0;
const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function updateHud(dt) {
  $('lvln').textContent = G.level;
  const need = xpNeed(G.level);
  $('xptxt').textContent = `${Math.floor(G.xp)} / ${need}`; $('xpfill').style.width = clamp(G.xp / need * 100, 0, 100) + '%';
  $('hptxt').textContent = G.shieldT > 0 ? `🛡️ SHIELD ${Math.ceil(G.shieldT)} s` : `${Math.ceil(G.hp)} / ${maxHp()}`;
  $('hpfill').style.width = clamp(G.hp / maxHp() * 100, 0, 100) + '%'; $('hpfill').classList.toggle('shield', G.shieldT > 0);
  const alive = G.zombies.filter(z => z.state !== 'dying').length;
  const st = stats(), W = WEAPONS[st.gun];
  const buffs = [G.tempGunT > 0 && `🎲 ${Math.ceil(G.tempGunT)}s`, G.rapidT > 0 && `⚡ ${Math.ceil(G.rapidT)}s`, G.turretT > 0 && `🔫 ${Math.ceil(G.turretT)}s`, G.jamT > 0 && `🔧 JAMMED ${Math.ceil(G.jamT)}s`].filter(Boolean);
  $('sub').innerHTML = [`🌙 Night ${G.night} · ${mmss(Math.max(0, CFG.nightSeconds - G.nightT))}`, `🏆 ${G.wins} wins`, `🧟 ${alive + G.queue.length}`, `💀 ${G.kills.toLocaleString('en-US')}`, `${W.icon} ${W.name}`, ...buffs]
    .map(c => `<span class="chip">${c}</span>`).join('');
  $('conn').textContent = G.connected ? (G.username ? '@' + G.username : 'connected') : G.note || (G.mode === 'sim' ? 'simulator' : 'waiting for LIVE');
  if (bannerT > 0 && (bannerT -= dt) <= 0) document.querySelector('#banner .b').classList.remove('on');
  if (streakT > 0 && (streakT -= dt) <= 0) $('streak').classList.remove('on');
  updateBossBar();
  { const top = $('top'), below = top.offsetTop + top.offsetHeight + 12; if (below !== G.below) { G.below = below; stage.style.setProperty('--below', below + 'px'); } }
  if ((hudTick += dt) > 0.5) {
    hudTick = 0; $('senders').innerHTML = board(G.senders, 4, 'bad', 'pts'); $('defenders').innerHTML = board(G.defenders, 3, 'good', 'pts');
    checkRecords();
    $('rec').innerHTML = PERSIST ? `🏆 RECORDS · ${Object.keys(REC).map(k => `<b>${fmtRec(k, REC[k].v)}</b>`).join(' · ')}` : '🏆 Records are kept on a LIVE (not in this demo)';
  }
  if ((saveTick += dt) > 5) { saveTick = 0; saveRun(); }
}

// ---------------- sound (quiet and varied: shots are short clicks, never a drone) ----------------
let actx = null, master = null;
const ac = () => { if (!actx) { actx = new (window.AudioContext || window.webkitAudioContext)(); master = actx.createGain(); master.gain.value = 0.8; master.connect(actx.destination); } return actx; };
function tone(f, d, type = 'triangle', v = 0.06, w = 0, slide = 0) { try { const a = ac(), t = a.currentTime + w, o = a.createOscillator(), g = a.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + d); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(g).connect(master); o.start(t); o.stop(t + d); } catch {} }
function noiseBurst(d, f, v, type = 'lowpass', w = 0) { try { const a = ac(), n = Math.floor(a.sampleRate * d), b = a.createBuffer(1, n, a.sampleRate), x = b.getChannelData(0); for (let i = 0; i < n; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2); const s = a.createBufferSource(), fl = a.createBiquadFilter(), g = a.createGain(); s.buffer = b; fl.type = type; fl.frequency.value = f; g.gain.value = v; s.connect(fl).connect(g).connect(master); s.start(a.currentTime + w); } catch {} }
let lastShot = 0, lastSplat = 0, groans = 0;
const sfx = {
  shot(gun, spinUp) {
    const n = performance.now(), gap = { pistol: 70, shotgun: 0, minigun: 55, laser: 110, turret: 90 }[gun] ?? 70;
    if (n - lastShot < gap) return; lastShot = n;
    if (gun === 'shotgun') { noiseBurst(0.22, 1100, 0.22); tone(110, 0.14, 'square', 0.03, 0, 55); noiseBurst(0.03, 4200, 0.06, 'highpass', 0.28); noiseBurst(0.03, 3600, 0.06, 'highpass', 0.36); }
    else if (gun === 'minigun') { if (spinUp) tone(200, 0.3, 'sawtooth', 0.02, 0, 700); noiseBurst(0.035, 2200 + Math.random() * 900, 0.06, 'bandpass'); }
    else if (gun === 'laser') tone(1700 + Math.random() * 400, 0.07, 'sawtooth', 0.009, 0, 700);
    else if (gun === 'turret') { noiseBurst(0.05, 2400, 0.06, 'bandpass'); tone(700, 0.05, 'square', 0.008, 0, 300); }
    else { noiseBurst(0.05, 3200 + Math.random() * 800, 0.07, 'bandpass'); tone(900 + Math.random() * 200, 0.05, 'square', 0.01, 0, 300); }
  },
  splat(l) { const n = performance.now(); if (n - lastSplat < 90) return; lastSplat = n; noiseBurst(0.12, 600 + Math.random() * 400, 0.12); if (l >= 2 || Math.random() < 0.25) tone(160 - l * 15 + Math.random() * 30, 0.3, 'sawtooth', 0.025, 0, 70); },
  hit() { noiseBurst(0.2, 300, 0.25); },
  good() { tone(660, 0.12); tone(990, 0.18, 'triangle', 0.06, 0.08); },
  bad() { tone(220, 0.35, 'sawtooth', 0.04, 0, 90); },
  boom() { noiseBurst(0.9, 220, 0.5); tone(70, 0.6, 'sine', 0.12, 0, 35); },
  jet() { noiseBurst(2.2, 1200, 0.25, 'bandpass'); },
  boss() { tone(90, 1.2, 'sawtooth', 0.06, 0, 45); tone(95, 1.2, 'sawtooth', 0.05, 0.05, 48); },
  bossdown() { tone(60, 1.8, 'sine', 0.2, 0, 30); noiseBurst(1.6, 180, 0.6); [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, 0.4, 'square', 0.04, 0.5 + i * 0.12)); },
  level() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, 'square', 0.04, i * 0.08)); },
  newgun() { noiseBurst(0.04, 3000, 0.18, 'highpass'); noiseBurst(0.05, 2000, 0.18, 'highpass', 0.14); [392, 523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.25, 'square', 0.045, 0.25 + i * 0.07)); },
  streak(i) { const base = 440 * Math.pow(2, Math.max(0, i) / 6); [1, 1.25, 1.5, 2].forEach((m, k) => tone(base * m, 0.16, 'square', 0.035, k * 0.06)); },
  record() { [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone(f, 0.35, 'triangle', 0.06, i * 0.1)); },
  lose() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.35, 'sawtooth', 0.04, i * 0.18)); },
  win() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 0.3, 'square', 0.05, i * 0.13)); noiseBurst(2.5, 2500, 0.12); },
  groan() { tone(110 + Math.random() * 60, 0.9, 'sawtooth', 0.018, 0, 80 + Math.random() * 30); },
};
addEventListener('pointerdown', () => { try { ac().resume(); } catch {} });

// ---------------- main loop ----------------
const camPos = new THREE.Vector3(0, 20, 40), camLook = new THREE.Vector3(0, 0, 2), lookNow = camLook.clone();
let spawnAcc = 0, last = performance.now();
const maxZ = () => (smooth.on ? Math.min(30, CFG.maxZombies) : CFG.maxZombies);
function step(dt) {
  G.stateT += dt; hurtCd -= dt; G.streakT += dt;
  if (G.state === 'play') {
    G.nightT += dt;
    G.hp = Math.min(maxHp(), G.hp + stats().regen * dt);
    // release queued zombies a few at a time so a tap storm becomes a stream down the street
    spawnAcc += dt * (8 + G.queue.length * 0.2);
    while (spawnAcc >= 1 && G.queue.length && G.zombies.filter(z => z.state !== 'dying').length < maxZ()) { spawnAcc -= 1; spawnZombie(G.queue.shift()); }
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
  updateNums(dt);
  const h = hero.r; h.body.position.y = Math.sin(performance.now() / 400) * 0.02; h.legL.rotation.x = 0.15; h.legR.rotation.x = -0.25;
}
function frame(now) {
  const rdt = Math.min(0.05, (now - last) / 1000); last = now;
  watchFps(rdt);
  // slow motion when a boss falls, easing back to full speed
  let ts = 1;
  if (G.slowT > 0) { G.slowT -= rdt; ts = G.slowT > 0.6 ? 0.22 : 0.22 + 0.78 * (1 - Math.max(0, G.slowT) / 0.6); }
  step(rdt * ts);
  updateParticles(rdt * ts);
  const HL = window.HYPE ? HYPE.level() : 0, t = now / 1000;
  if (G.state === 'dawn') { hemi.color.setHex(0xffd1a1); hemi.intensity = 0.9 + Math.min(1, G.stateT / 2) * 0.8; }
  else if (HL === 3) { hemi.color.setHSL((t * 0.15) % 1, 0.7, 0.7); hemi.intensity = 1.1; }
  else { hemi.color.setHex(0x8fa6ff); hemi.intensity = 0.9; }
  // the camera leans in on a falling boss, then settles back (no shaking)
  const slow = G.slowT > 0, fov = slow ? 44 : 52;
  if (Math.abs(camera.fov - fov) > 0.01) { camera.fov += (fov - camera.fov) * Math.min(1, rdt * 4); camera.updateProjectionMatrix(); }
  lookNow.lerp(slow ? tmpP.copy(camLook).lerp(G.slowFocus, 0.4) : camLook, Math.min(1, rdt * 4));
  camera.position.copy(camPos); camera.lookAt(lookNow);
  updateHud(rdt);
  renderer.render(scene, camera); labels.render(scene, camera);
  requestAnimationFrame(frame);
}
heroLook();
requestAnimationFrame(frame);
if (G.resumed) banner('🧟 WELCOME BACK!', `Hero is still Lv ${G.level} · night ${G.night} · ${G.kills.toLocaleString('en-US')} kills`, '#a3e635', 3.5);
else banner('🧟 ZOMBIE BLOCK PARTY', 'Every like sends a zombie · hold the barricade till dawn', '#a3e635', 3.5);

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
const COLORS = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#06b6d4', '#3b82f6', '#a855f7', '#ec4899'];
// pretend profile photos for the demo (a coloured face drawn in the page, so nothing is fetched)
const fakePhoto = i => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); x.fillStyle = COLORS[i % COLORS.length]; x.fillRect(0, 0, 64, 64); x.fillStyle = '#fde68a'; x.beginPath(); x.arc(32, 36, 18, 0, 7); x.fill(); x.fillStyle = '#1f2937'; x.fillRect(24, 30, 4, 5); x.fillRect(36, 30, 4, 5); x.fillRect(26, 42, 12, 3); return c.toDataURL(); };
const simUsers = Array.from({ length: 40 }, (_, i) => { const name = pick(FIRST) + pick(['', '_fc', '99', '.zz', '_7', 'xo']); return { id: 'sim' + i, name, handle: name.toLowerCase(), avatar: fakePhoto(i) }; });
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
    else if (r < 0.95) SIM.gift(pick(giftNames.slice(0, 7)));
    else if (r < 0.985) SIM.gift(pick(giftNames.slice(0, 11)));
    else SIM.gift(pick(giftNames));
  }, 400);
}
if (SIM_MODE) {
  G.mode = 'sim'; $('sim').style.display = 'block';
  $('simgifts').innerHTML = giftNames.map((n, i) => { const fx = FX[CFG.gifts[n]]; return `<button class="${fx.good ? 'good' : 'bad'}" data-g="${esc(n)}">${'1234567890-=['[i] || ''} · ${esc(title(n))} → ${fx.icon} ${esc(fx.label)}</button>`; }).join('');
  document.querySelectorAll('#sim button').forEach(b => b.onclick = () => b.dataset.g ? SIM.gift(b.dataset.g) : b.dataset.a === 'storm' ? toggleStorm() : SIM[b.dataset.a]());
  addEventListener('keydown', e => {
    const k = e.key.toLowerCase(), gi2 = '1234567890-=['.indexOf(k);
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
window.zombieParty = { handle, state: G, sim: SIM, apply, advance, hurt, checkRecords, stats, xpNeed, camera, camPos, camLook, spawnZombie, sendZombie, records: () => REC, smooth, goSmooth, saveRun, simUsers };
