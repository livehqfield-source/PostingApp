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
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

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
// &shake=1 adds a small camera shake on big explosions (off by default); ?music=0 also turns off the boss music
const SHAKE = Q.has('shake') && Q.get('shake') !== '0';
const MUSIC = Q.get('music') !== '0';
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
scene.fog = new THREE.Fog(0x1a1630, 38, 94);   // thin enough to see zombies come in at the far end
const camera = new THREE.PerspectiveCamera(52, 1080 / 1920, 0.5, 300);
const hemi = new THREE.HemisphereLight(0x8fa6ff, 0x2a1f2e, 0.9); scene.add(hemi);
const moon = new THREE.DirectionalLight(0xc8d6ff, 1.6);
moon.position.set(-18, 30, 8); moon.castShadow = true; moon.shadow.mapSize.set(2048, 2048);
Object.assign(moon.shadow.camera, { left: -16, right: 16, top: 30, bottom: -30, near: 5, far: 90 });
moon.target.position.set(0, 0, -10); moon.shadow.bias = -0.0005;
scene.add(moon, moon.target);
// Glow: bright things (muzzle flashes, the laser, lamps, eyes, exploders, fire) bloom. Smooth mode draws without it.
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1080, 1920, { type: THREE.HalfFloatType, samples: 4 }));
composer.setPixelRatio(1); composer.setSize(1080, 1920);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(540, 960), 0.55, 0.45, 0.92);
composer.addPass(bloom); composer.addPass(new OutputPass());
// soft round glow and a four-point star, drawn in the page
function canvasTex(size, draw) { const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
const GLOWTEX = canvasTex(128, (x, n) => { const g = x.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, n, n); });
const STARTEX = canvasTex(128, (x, n) => {
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.2, 'rgba(255,255,255,.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.beginPath(); for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283, r = i % 2 ? 14 : 64; x.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r); } x.fill();
  x.beginPath(); x.arc(64, 64, 22, 0, 7); x.fill();
});

// ---------------- assets ----------------
const loader = new GLTFLoader(), tl = new THREE.TextureLoader();
const NAMES = ['zombie_body', 'zombie_arm', 'zombie_leg', 'hero_body', 'hero_arm', 'hero_leg', 'blaster', 'shotgun', 'minigun', 'minigun_barrels', 'laser', 'barricade', 'car', 'lamp', 'house',
  'jet', 'turret_base', 'turret_head', 'hero_helmet', 'hero_armor', 'hat_cap', 'hat_beanie', 'hat_hardhat', 'hat_party'];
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
const lampLights = [], CARS = [], BARRS = [];
const ROAD = 12, BARRIER_Z = 13.2, HERO_Z = 15.6, SPAWN_Z = -36, X_MAX = 5.4;
// the street gets wet (shinier) on rain nights
const ROADMAT = pbr('fresh_black_asphalt', 3, 27, { color: 0x8a8a95, roughness: 0.85 });
{
  const road = new THREE.Mesh(new THREE.PlaneGeometry(ROAD, 110), ROADMAT);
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
    // a glowing halo round the bulb and a warm pool of light on the ground (these stay on in smooth mode)
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOWTEX, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.material.color.setHex(0xffb35c).multiplyScalar(0.9); halo.position.copy(p.position); halo.scale.setScalar(2); scene.add(halo);
    const pool = new THREE.Mesh(new THREE.CircleGeometry(4.2, 32), new THREE.MeshBasicMaterial({ map: GLOWTEX, color: 0xffa04a, transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending }));
    pool.rotation.x = -Math.PI / 2; pool.position.set(p.position.x - s * 0.6, 0.03, z); scene.add(pool);
  }
  // floodlights at the far end where the zombies come in, with an eerie green glow in the mist behind them
  const gate = new THREE.PointLight(0xc8ffd8, 110, 22, 1.4); gate.position.set(0, 6, -27); scene.add(gate);
  for (const s of [-1, 1]) {
    const l = clone('lamp'); l.position.set(s * (ROAD / 2 + 0.8), 0.2, -27); l.rotation.y = s < 0 ? 0 : Math.PI; l.scale.setScalar(1.3); scene.add(l);
    const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOWTEX, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    h.material.color.setHex(0xd2ffe0).multiplyScalar(1.6); h.position.set(s * (ROAD / 2 - 0.9), 6.8, -27); h.scale.setScalar(4); scene.add(h);
  }
  const haze = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOWTEX, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.35 }));
  haze.material.color.setHex(0x5dff8f); haze.position.set(0, 2.5, -36); haze.scale.set(24, 8, 1); scene.add(haze);
  // puddles that catch the lamp light
  const PUDDLE = new THREE.MeshStandardMaterial({ color: 0x2a3448, roughness: 0.03, metalness: 0.85, envMapIntensity: 2.5, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
  for (const [x, z, sx, sz] of [[-2.5, 6, 2.2, 1.2], [3, -4, 1.6, 1], [-1, -16, 2.6, 1.4], [2.4, -27, 2, 1.1], [-3.2, -6, 1.2, 0.8], [0.8, 9.5, 1.4, 0.9], [3.6, 2, 1, 0.7]]) {
    const m = new THREE.Mesh(new THREE.CircleGeometry(1, 24), PUDDLE); m.rotation.x = -Math.PI / 2; m.scale.set(sx, sz, 1); m.position.set(x, 0.015, z); m.receiveShadow = true; scene.add(m);
  }
  // wrecked cars
  const PAINT = [0x7f1d1d, 0x1e3a8a, 0x3f6212, 0x52525b].map(c => new THREE.MeshStandardMaterial({ color: c, metalness: 0.4, roughness: 0.6 }));
  for (const [x, z, r, i] of [[-4.6, -8, 0.25, 0], [4.7, -21, -0.35, 1], [-4.4, -33, 2.9, 2], [4.5, 4, 3.3, 3]]) {
    const c2 = clone('car'); c2.position.set(x, 0, z); c2.rotation.y = r; swapMat(c2, 'paint', PAINT[i]); scene.add(c2); CARS.push(c2.position.clone());
  }
  for (let i = 0; i < 3; i++) { const b = clone('barricade'); b.position.set(-4 + i * 4, 0, BARRIER_Z); scene.add(b); BARRS.push(b); }
}

// ---------------- sky: lightning (a boss on the street turns the night blood red) ----------------
const bolt = (() => {
  const pos = new Float32Array(30 * 6), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xe0e8ff, fog: false, transparent: true })); l.material.color.multiplyScalar(4); l.visible = false; l.frustumCulled = false; scene.add(l);
  return { l, pos };
})();

// ---------------- mist drifting low over the street ----------------
const MIST = canvasTex(256, (x, n) => { for (let i = 0; i < 40; i++) { const cx = 30 + Math.random() * 196, cy = 30 + Math.random() * 196, r = 20 + Math.random() * 40, g = x.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, 'rgba(255,255,255,.25)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, n, n); } });
const wisps = [];
for (let i = 0; i < 8; i++) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(24, 9), new THREE.MeshBasicMaterial({ map: MIST, color: 0x9aa6d6, transparent: true, opacity: 0.22, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.set(rand(-12, 12), 0.35 + (i % 4) * 0.25, 14 - i * 6.5); m.userData.v = rand(0.25, 0.6) * (i % 2 ? 1 : -1); scene.add(m); wisps.push(m);
}

// ---------------- weather: every night looks different ----------------
// clear (mist), rain (wet shiny street), thunderstorm (rain + lightning), fire (the wrecked cars burn); then it repeats
const WEATHER = { clear: '🌙 Clear night', rain: '🌧️ Rain tonight', storm: '⛈️ Thunderstorm tonight', fire: '🔥 The cars are on fire tonight' };
const WX = { kind: 'clear', rain: false, wet: 0, red: 0, flash: 0, nextBolt: 6, skyKey: '' };
// how much lightning brightens the street: 0 = no flash (the bolt and thunder stay), 1 = full; ?flash=0.5 overrides the config
const FLASH = Math.max(0, Math.min(1, Q.has('flash') ? +Q.get('flash') || 0 : CFG.lightningFlash ?? 0.3));
const RAIN_N = LITE ? 500 : 1600;
const rainPos = new Float32Array(RAIN_N * 6), rainGeo = new THREE.BufferGeometry();
rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0xb4c6ff, transparent: true, opacity: 0, depthWrite: false }));
rain.frustumCulled = false; rain.visible = false; scene.add(rain);
for (let i = 0; i < RAIN_N; i++) { const k = i * 6; rainPos[k] = rand(-15, 15); rainPos[k + 1] = rand(0, 24); rainPos[k + 2] = rand(-45, 34); }
// the burning cars: licking flame sprites, rising smoke, embers and a flickering orange light on the two nearest cars
const FLAMETEX = canvasTex(128, (x, n) => {
  const g = x.createLinearGradient(0, n, 0, 0); g.addColorStop(0, 'rgba(255,240,180,1)'); g.addColorStop(0.3, 'rgba(255,160,40,.95)'); g.addColorStop(0.7, 'rgba(230,60,10,.6)'); g.addColorStop(1, 'rgba(160,20,0,0)');
  x.fillStyle = g; x.beginPath(); x.moveTo(64, 0); x.bezierCurveTo(96, 40, 120, 80, 104, 108); x.quadraticCurveTo(64, 140, 24, 108); x.bezierCurveTo(8, 80, 32, 40, 64, 0); x.fill();
});
const SMOKETEX = canvasTex(64, (x, n) => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(40,38,44,.8)'); g.addColorStop(1, 'rgba(40,38,44,0)'); x.fillStyle = g; x.fillRect(0, 0, n, n); });
const flames = [], smokes = [], fireLights = [];
for (const [ci, c] of CARS.entries()) {
  for (let k = 0; k < 6; k++) {
    const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: FLAMETEX, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    f.material.color.setHex(0xffffff).multiplyScalar(1.3); f.center.set(0.5, 0.1); f.visible = false; scene.add(f);
    flames.push({ f, c, ox: rand(-0.6, 0.6), oz: rand(-1.3, 1.3), ph: rand(0, 6), sz: rand(0.7, 1.2), ci });
  }
  for (let k = 0; k < 4; k++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: SMOKETEX, transparent: true, depthWrite: false })); s.visible = false; scene.add(s);
    smokes.push({ s, c, t: k / 4 });
  }
}
if (!LITE) for (const c of [CARS[3], CARS[0]]) { const l = new THREE.PointLight(0xff7a20, 0, 14, 1.8); l.position.set(c.x, 2.2, c.z); scene.add(l); fireLights.push(l); }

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
  if (SHAKE) shakeK = Math.min(1, shakeK + r / 8);
}
let shakeK = 0;
const flashes = [];
const smooth = { on: LITE, slow: 0, ema: 1 / 60, t: 0 };

function setWeather(night) {
  const list = CFG.weather || ['clear', 'rain', 'storm', 'fire'];
  WX.kind = list[(night - 1) % list.length]; WX.rain = WX.kind === 'rain' || WX.kind === 'storm'; WX.nextBolt = rand(3, 7);
  for (const f of flames) f.f.visible = WX.kind === 'fire';
  for (const s of smokes) s.s.visible = WX.kind === 'fire';
}
function lightning() {
  WX.flash = 1; bolt.l.visible = true;
  // a jagged bolt behind the houses at the far end of the street
  let x = pick([-1, 1]) * rand(11, 16), y = 34, z = rand(-45, -25);
  for (let i = 0; i < 30; i++) { const k = i * 6, ny = y - 1; bolt.pos[k] = x; bolt.pos[k + 1] = y; bolt.pos[k + 2] = z; x += rand(-1.6, 1.6); bolt.pos[k + 3] = x; bolt.pos[k + 4] = ny; bolt.pos[k + 5] = z; y = ny; }
  bolt.l.geometry.attributes.position.needsUpdate = true;
  sfx.thunder(rand(0.3, 1.1));
}
const FOG0 = new THREE.Color(0x1a1630), FOG_RED = new THREE.Color(0x4a0d18), FOG_FLASH = new THREE.Color(0x8a93c8), HEMI0 = new THREE.Color(0x8fa6ff), HEMI_RED = new THREE.Color(0xff5a6a);
function updateWeather(dt, t, boss, HL) {
  // a boss on the street turns the moon blood red and the fog dark red
  WX.red += ((boss ? 1 : 0) - WX.red) * Math.min(1, dt * 1.2);
  WX.wet += ((WX.rain ? 1 : 0) - WX.wet) * Math.min(1, dt * 0.5);
  ROADMAT.roughness = 0.85 - 0.5 * WX.wet;
  if (WX.kind === 'storm' && G.state !== 'dawn' && (WX.nextBolt -= dt) <= 0) { WX.nextBolt = rand(14, 24); lightning(); }
  WX.flash = Math.max(0, WX.flash - dt * 1.6); bolt.l.visible = WX.flash > 0.75;
  scene.fog.color.copy(FOG0).lerp(FOG_RED, WX.red).lerp(FOG_FLASH, WX.flash * 0.6 * FLASH);
  stage.style.setProperty('--red', WX.red.toFixed(3));
  if (G.state === 'dawn') { hemi.color.setHex(0xffd1a1); hemi.intensity = 0.9 + Math.min(1, G.stateT / 2) * 0.8; }
  else if (HL === 3) { hemi.color.setHSL((t * 0.15) % 1, 0.7, 0.7); hemi.intensity = 1.1; }
  else { hemi.color.copy(HEMI0).lerp(HEMI_RED, WX.red * 0.6); hemi.intensity = 0.9 + WX.flash * 2.2 * FLASH; }
  // rain
  rain.material.opacity += ((WX.rain ? 0.4 : 0) - rain.material.opacity) * Math.min(1, dt * 1.5);
  rain.visible = rain.material.opacity > 0.01;
  if (rain.visible) {
    const n = smooth.on ? Math.min(RAIN_N, 500) : RAIN_N, wind = WX.kind === 'storm' ? -3 : -1;
    rainGeo.setDrawRange(0, n * 2);
    for (let i = 0; i < n; i++) {
      const k = i * 6; let x = rainPos[k] + wind * dt, y = rainPos[k + 1] - 28 * dt, z = rainPos[k + 2];
      if (y < 0) { if (z > -18 && z < 18 && Math.random() < 0.3) emit(x, 0.06, z, rand(-0.6, 0.6), rand(0.8, 1.6), rand(-0.6, 0.6), 0.22, 0x9fb6ff, 9); x = rand(-15, 15); y = rand(20, 24); z = rand(-45, 34); }
      if (x < -16) x += 31;
      rainPos[k] = x; rainPos[k + 1] = y; rainPos[k + 2] = z; rainPos[k + 3] = x - wind * 0.03; rainPos[k + 4] = y + 0.75; rainPos[k + 5] = z + 0.1;
    }
    rainGeo.attributes.position.needsUpdate = true;
  }
  // fire
  const fire = WX.kind === 'fire';
  if (fire) {
    for (const f of flames) {
      const s = f.sz * (1 + Math.sin(t * 11 + f.ph) * 0.18 + Math.sin(t * 27 + f.ph * 2) * 0.12);
      f.f.position.set(f.c.x + f.ox + Math.sin(t * 5 + f.ph) * 0.08, 1.15, f.c.z + f.oz); f.f.scale.set(s * 1.1, s * (1.9 + Math.sin(t * 17 + f.ph) * 0.35), 1);
    }
    for (const s of smokes) {
      s.t = (s.t + dt * 0.28) % 1; const k = s.t;
      s.s.position.set(s.c.x + Math.sin(k * 4 + s.c.z) * 0.6 + k * 1.5, 2.2 + k * 7, s.c.z - k * 1.2); s.s.scale.setScalar(1.5 + k * 4); s.s.material.opacity = Math.sin(k * Math.PI) * 0.55;
    }
  }
  for (const [i, l] of fireLights.entries()) l.intensity = fire && !smooth.on ? 28 + Math.sin(t * 13 + i) * 8 + Math.sin(t * 31 + i * 2) * 5 : 0;
  if (fire && Math.random() < dt * (smooth.on ? 8 : 30)) { const c = pick(CARS); emit(c.x + rand(-0.8, 0.8), rand(1.2, 2), c.z + rand(-1.2, 1.2), rand(-0.4, 0.4), rand(1.5, 3.5), rand(-0.4, 0.4), rand(0.8, 1.6), pick([0xff8c1a, 0xffc04d, 0xff5a00]), -1); }
  for (const m of wisps) { m.position.x += m.userData.v * dt; if (m.position.x > 18) m.position.x = -18; else if (m.position.x < -18) m.position.x = 18; m.material.opacity = 0.22 - 0.1 * WX.wet; }
}

// ---------------- the barricade breaks up as it takes damage (planks fly off), and gets mended as it heals ----------------
const PLANK_GEO = new THREE.BoxGeometry(2.3, 0.24, 0.07), PLANK_MAT = new THREE.MeshStandardMaterial({ color: 0x7a5330, roughness: 0.9 });
const planks = (() => {
  const thr = Array.from({ length: 10 }, (_, i) => 0.1 + i * 0.085).sort(() => Math.random() - 0.5);
  return thr.map((th, i) => {
    const m = new THREE.Mesh(PLANK_GEO, PLANK_MAT); m.castShadow = m.receiveShadow = true;
    const home = { x: -4.8 + (i % 5) * 2.4 + rand(-0.2, 0.2), y: i < 5 ? 0.5 : 1.0, z: BARRIER_Z - 1.42 - (i % 2) * 0.05, rz: rand(-0.3, 0.3) };
    m.position.set(home.x, home.y, home.z); m.rotation.set(0, 0, home.rz); scene.add(m);
    return { m, home, thr: th, off: false, back: 0, v: new THREE.Vector3(), spin: 0, from: new THREE.Vector3(), rest: false };
  });
})();
let barShake = 0;
function updatePlanks(dt) {
  const f = G.state === 'overrun' ? 0 : G.hp / maxHp();
  for (const p of planks) {
    if (!p.off && p.back <= 0 && f < p.thr) {   // snap! a plank flies off toward the street
      p.off = true; p.rest = false; p.v.set(rand(-1.5, 1.5), rand(2.5, 4.5), rand(-3.5, -1.5)); p.spin = rand(-9, 9);
      for (let k = 0; k < 8; k++) emit(p.m.position.x + rand(-1, 1), p.m.position.y, p.m.position.z, rand(-2, 2), rand(1, 4), rand(-3, 0), 0.5, 0xa16207, 9);
      sfx.crack();
    } else if (p.off && p.rest && f > p.thr + 0.08) {   // mended: it flies back into place
      p.off = false; p.back = 0.45; p.from.copy(p.m.position);
    }
    if (p.off && !p.rest) {
      p.v.y -= 16 * dt; p.m.position.addScaledVector(p.v, dt); p.m.rotation.x += p.spin * dt; p.m.rotation.y += p.spin * 0.5 * dt;
      if (p.m.position.y < 0.05) { p.m.position.y = 0.05; p.m.rotation.set(Math.PI / 2, 0, rand(0, 3)); p.rest = true; }
    } else if (p.back > 0) {
      p.back -= dt; const k = 1 - Math.max(0, p.back) / 0.45;
      p.m.position.lerpVectors(p.from, tmpV.set(p.home.x, p.home.y, p.home.z), k); p.m.position.y += Math.sin(k * Math.PI) * 1.2;
      p.m.rotation.set(0, 0, p.home.rz * k);
      if (p.back <= 0) { p.m.position.set(p.home.x, p.home.y, p.home.z); sfx.hammer(); }
    }
  }
  barShake = Math.max(0, barShake - dt * 3);
  for (const [i, b] of BARRS.entries()) b.position.x = -4 + i * 4 + Math.sin(performance.now() / 18 + i) * 0.035 * barShake;
}
const tmpV = new THREE.Vector3();

// ---------------- flying limbs and shell casings ----------------
const limbs = [];
function flingLimb(z, part, from) {
  if (!part || part.parent !== z.r.g) return;
  scene.attach(part);
  const p = part.position, d = from ? tmpV.set(p.x - from.x, 0, p.z - from.z).normalize() : tmpV.set(rand(-1, 1), 0, -1).normalize();
  limbs.push({ o: part, v: new THREE.Vector3(d.x * rand(2, 5), rand(4, 7), d.z * rand(2, 5)), spin: new THREE.Vector3(rand(-12, 12), rand(-12, 12), rand(-12, 12)), t: 0 });
  for (let k = 0; k < 10; k++) emit(p.x, p.y, p.z, rand(-2, 2), rand(1, 4), rand(-2, 2), 0.5, pick([0x84cc16, 0x65a30d]), 12);
  while (limbs.length > (smooth.on ? 8 : 24)) { const o = limbs.shift(); scene.remove(o.o); }
}
function updateLimbs(dt) {
  for (let i = limbs.length - 1; i >= 0; i--) {
    const l = limbs[i], o = l.o; l.t += dt;
    if (l.t < 2.2) {
      l.v.y -= 18 * dt; o.position.addScaledVector(l.v, dt);
      o.rotation.x += l.spin.x * dt; o.rotation.y += l.spin.y * dt; o.rotation.z += l.spin.z * dt;
      if (o.position.y < 0.12) { o.position.y = 0.12; l.v.multiplyScalar(0.35); l.v.y = Math.abs(l.v.y) * 0.4; l.spin.multiplyScalar(0.4); }
    } else o.position.y -= dt * 0.5;
    if (l.t > 3.2) { scene.remove(o); limbs.splice(i, 1); }
  }
}
const CASE_GEO = new THREE.CylinderGeometry(0.035, 0.035, 0.12, 8);
const CASE_MAT = new THREE.MeshStandardMaterial({ color: 0xd4a537, metalness: 0.9, roughness: 0.3 }), SHELL_MAT = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.5 });
const casings = Array.from({ length: 30 }, () => { const m = new THREE.Mesh(CASE_GEO, CASE_MAT); m.visible = false; m.castShadow = true; scene.add(m); return { m, v: new THREE.Vector3(), t: 9 }; });
let caseNext = 0, lastCase = 0;
function eject(gun, heroG) {
  if (smooth.on) return;
  const n = performance.now(); if (n - lastCase < (gun === 'minigun' ? 45 : 70)) return; lastCase = n;
  const c = casings[caseNext++ % casings.length], ry = heroG.rotation.y;
  c.m.material = gun === 'shotgun' ? SHELL_MAT : CASE_MAT; c.m.scale.setScalar(gun === 'shotgun' ? 1.7 : 1);
  heroG.localToWorld(c.m.position.set(0.35, 1.45, -0.5)); c.m.visible = true; c.t = 0;
  const side = rand(2, 3.5), back = rand(0.2, 1.2);
  c.v.set(Math.cos(ry) * side + Math.sin(ry) * back, rand(2.5, 4), -Math.sin(ry) * side + Math.cos(ry) * back);
}
function updateCasings(dt) {
  for (const c of casings) {
    if (c.t > 1.4) { c.m.visible = false; continue; }
    c.t += dt; c.v.y -= 15 * dt; c.m.position.addScaledVector(c.v, dt); c.m.rotation.x += dt * 20; c.m.rotation.z += dt * 13;
    if (c.m.position.y < 0.04) { c.m.position.y = 0.04; c.v.multiplyScalar(0.4); c.v.y = Math.abs(c.v.y) * 0.5; if (c.v.y > 0.6) sfx.tink(); }
  }
}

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
  quietT: 0, idle: false, idleAcc: 0,
  streak: 0, streakT: 9, bestStreak: 0, slowT: 0, slowFocus: new THREE.Vector3(), intro: null, turretDrop: 0, ns: null, recapOn: false,
  connected: false, username: null, mode: 'offline', note: '',
  mod: null, modT: 0, modBoss: false, vote: null, rv: null, goal: { n: 0, need: 500, top: new Map() },
};
const xpNeed = l => Math.round(6 * Math.pow(l, 1.7));
const maxHp = () => Math.round((CFG.heroHp + 15 * (G.level - 1)) * (G.mod === 'wall' ? 1.4 : 1));
// HYPE MODE: every like sends double zombies, and the hero fires a little faster to keep up
const HM = () => (window.HYPE ? HYPE.mult() : 1);
// LAST STAND: with the barricade under 35 % the hero fires faster (a close call, not a sure loss)
const lastStand = () => G.state === 'play' && G.hp < maxHp() * 0.35;
const HYPE_FIRE = () => (HM() > 1 ? CFG.hypeFire ?? 1.25 : 1);
function credit(map, u, pts) {
  if (!u || u.bot || pts <= 0) return;   // the horde is nobody: it never goes on a leaderboard
  const e = map.get(u.id) || { name: u.name, avatar: u.avatar, pts: 0 }; e.pts += pts; e.name = u.name || e.name; e.avatar = u.avatar || e.avatar; map.set(u.id, e);
  if (G.ns && map !== G.ns.people) credit(G.ns.people, u, pts);   // tonight's podium counts everyone who played
}
// what happened tonight, for the recap at dawn
const nightStats = () => ({ kills: 0, sent: 0, bosses: 0, streak: 0, gifts: new Map(), people: new Map(), coins: new Map(), crown: null });
G.ns = nightStats();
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
  const L = G.level, D = 1.6 + 0.7 * (L - 1), w = curGun(), boost = (G.rapidT > 0 ? 2.5 : 1) * HYPE_FIRE() * (lastStand() ? CFG.lastStand ?? 1.4 : 1) * (G.mod === 'guns' ? 1.3 : 1);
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
  // gear that comes with levels: a helmet (Lv 5), body armour (Lv 9) and a power aura (Lv 13); the glow takes the level colour
  const capMesh = r.body.children.find(m => m.material && m.material.name === 'cap');
  const helmet = clone('hero_helmet'); swapMat(helmet, 'glow', glow); helmet.visible = false; r.body.add(helmet);
  const armor = clone('hero_armor'); swapMat(armor, 'glow', glow); armor.visible = false; r.body.add(armor);
  const auraMat = new THREE.MeshBasicMaterial({ map: GLOWTEX, color: 0x33e6ff, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending });
  const aura = new THREE.Mesh(new THREE.CircleGeometry(1.3, 40), auraMat); aura.rotation.x = -Math.PI / 2; aura.position.y = 0.04; aura.visible = false; r.g.add(aura);
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.18, 48), new THREE.MeshBasicMaterial({ color: 0x33e6ff, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06; aura.add(ring); ring.rotation.x = 0; ring.position.set(0, 0, 0.02);
  // muzzle flash: a bright star at the gun's tip for a split second
  const mflash = new THREE.Sprite(new THREE.SpriteMaterial({ map: STARTEX, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); mflash.visible = false; scene.add(mflash);
  const tflash = new THREE.Sprite(new THREE.SpriteMaterial({ map: STARTEX, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); tflash.visible = false; scene.add(tflash);
  tflash.material.color.setHex(0xffd45a).multiplyScalar(3);
  const t = tag(r.g, '⭐ Lv 1 HERO', 'hero', 2.5);
  const shield = new THREE.Mesh(new THREE.BoxGeometry(12.4, 3.2, 0.25), new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x38bdf8, emissiveIntensity: 1.2, transparent: true, opacity: 0.35, depthWrite: false }));
  shield.position.set(0, 1.6, BARRIER_Z - 0.9); shield.visible = false; scene.add(shield);
  // the gift turret: a tripod with a twin-barrel head that turns to aim (it drops in from the sky)
  const turret = new THREE.Group(); turret.add(clone('turret_base'));
  const tg = clone('turret_head'); tg.position.y = 1.42; turret.add(tg);
  turret.position.set(4.2, 0.3, BARRIER_Z + 0.4); turret.scale.setScalar(1.15); turret.visible = false; scene.add(turret);
  // the laser beam: a glowing cylinder from the muzzle to whatever it burns through
  const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true); beamGeo.rotateX(Math.PI / 2); beamGeo.translate(0, 0, 0.5);
  const beam = new THREE.Group();
  beam.add(new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: 0xff2d95, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false })));
  beam.add(new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: 0xffe4f1, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false })));
  beam.children[0].scale.set(0.16, 0.16, 1); beam.children[1].scale.set(0.05, 0.05, 1); beam.visible = false; scene.add(beam);
  return { r, holder, guns, glow, laserGlow, flash, t, shield, turret, tgun: tg, beam, beamT: 0, recoil: 0, gun: null, swapT: 0, spinV: 0, capMesh, helmet, armor, aura, auraMat, ring, mflash, tflash, mfT: 0, tfT: 0 };
})();
const GLOW = [0x33e6ff, 0x4ade80, 0xfacc15, 0xf97316, 0xec4899, 0xa855f7, 0xffffff];
function heroLook() {
  hero.glow.color.setHex(GLOW[Math.min(GLOW.length - 1, Math.floor((G.level - 1) / 3))]); hero.glow.emissive.copy(hero.glow.color);
  const L = G.level;
  hero.helmet.visible = L >= 5; if (hero.capMesh) hero.capMesh.visible = L < 5;
  hero.armor.visible = L >= 9; hero.aura.visible = L >= 13;
  hero.auraMat.color.copy(hero.glow.color); hero.ring.material.color.copy(hero.glow.color).multiplyScalar(2);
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
// every zombie looks a bit different: skin tone, hat, walk; each one has its own copy of its skin and shirt so it can flash white when hit
const SKINS = [0x6f9a4e, 0x7d8a6a, 0x8fa37b, 0x6f7f9a, 0x9a7b8a, 0x8f9e5a, 0x5e8a6e].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 }));
const HATS = ['hat_cap', 'hat_beanie', 'hat_hardhat', 'hat_party'];
const HAT_COLORS = [0xdc2626, 0x2563eb, 0x16a34a, 0x9333ea, 0xf97316, 0x111827].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 }));
const LAVA = new THREE.MeshStandardMaterial({ color: 0xff7a00, emissive: 0xff5a00, emissiveIntensity: 2 });   // exploders' glowing belly (pulses)
const PLATE = new THREE.MeshStandardMaterial({ color: 0x9ca3af, metalness: 0.85, roughness: 0.3 });
const HELMET_GEO = new THREE.SphereGeometry(0.27, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), PLATE_GEO = new THREE.BoxGeometry(0.58, 0.42, 0.12), BELLY_GEO = new THREE.SphereGeometry(0.27, 14, 10);
const ICON = { walker: '', runner: '🏃', crawler: '🕷️', exploder: '💥', brute: '💪', armored: '🛡️', tank: '🦍', boss: '👹' };
function sendZombie(kind, u, n = 1) {
  for (let i = 0; i < n; i++) G.queue.push({ kind, u });
  if (!u.bot) G.ns.sent += n;
  credit(G.senders, u, CFG.zombies[kind].level * n);
  if (G.queue.length > 400) G.queue.splice(0, G.queue.length - 400);
}
function spawnZombie({ kind, u }) {
  const T = CFG.zombies[kind], r = rigOf('zombie'), s = T.size * 1.25;
  const skin = (kind === 'boss' ? BOSS_SKIN : pick(SKINS)).clone(), shirt = (TIER_SHIRT[kind] || pick(SHIRTS)).clone();
  swapMat(r.g, 'shirt', shirt); swapMat(r.g, 'skin', skin);
  if (!T.armor && kind !== 'boss' && Math.random() < 0.45) {
    const hn = pick(HATS), h = clone(hn); if (hn === 'hat_cap' || hn === 'hat_beanie') swapMat(h, 'hat', pick(HAT_COLORS)); r.body.add(h);
  }
  if (T.explode) { const b = new THREE.Mesh(BELLY_GEO, LAVA); b.position.set(0, 1.12, -0.12); r.body.add(b); }
  if (T.armor) {
    const h = new THREE.Mesh(HELMET_GEO, PLATE); h.position.set(0.03, 1.8, -0.04); h.castShadow = true; r.body.add(h);
    const pl = new THREE.Mesh(PLATE_GEO, PLATE); pl.position.set(0, 1.15, -0.17); pl.castShadow = true; r.body.add(pl);
  }
  r.g.scale.setScalar(s); r.g.rotation.y = Math.PI;
  if (T.crawl) r.g.rotation.x = 1.25;   // on all fours, head first
  const x = rand(-X_MAX + s * 0.3, X_MAX - s * 0.3);
  r.g.position.set(x, 0, SPAWN_Z - rand(0, 5)); scene.add(r.g);
  const hp = T.hp * (1 + CFG.nightGrowth * (G.night - 1)) * (1 + (CFG.levelGrowth ?? 0) * (G.level - 1)) * (G.mod === 'giant' ? 1.5 : 1);
  const big = T.level >= 3 && kind !== 'boss';
  const t = tag(r.g, `<div class="tr">${pfp(u)}<span>Lv${T.level} ${ICON[kind]}${G.ns.crown && G.ns.crown.u.id === u.id ? '👑' : ''}${esc(u.name)}</span></div>${big ? '<div class="hp"><i style="width:100%"></i></div>' : ''}`, 'z' + T.level + (kind === 'walker' ? ' small' : '') + (u.bot ? ' bot' : ''), T.crawl ? 1.4 : 2.25);
  const z = { kind, T, u, r, t, s, hp, max: hp, x, state: 'walk', hitT: 0, dieT: 0, sway: rand(0, 6), speed: T.speed * (CFG.zombieSpeed ?? 1) * (1 + (CFG.nightSpeedGrowth ?? 0) * (G.night - 1)) * (G.mod === 'fast' ? 1.3 : 1) * rand(0.85, 1.15),
    mats: [skin, shirt], flashT: 0, fl: 0, gait: T.crawl ? 'crawl' : kind === 'runner' ? 'run' : pick(['shamble', 'limp', 'lurch']), tilt: rand(-0.06, 0.06) };
  G.zombies.push(z);
  if (kind === 'boss') { bossIntro(z); hostSay('boss', { name: '@' + handleOf(u) }, 'scared', true); }
  return z;
}
// src: { bullet, pierce, boom, beam } — armour only stops plain bullets; crawlers dodge some bullets
function hurt(z, dmg, src = {}) {
  if (z.state === 'dying') return;
  const p = z.r.g.position;
  if (z.T.dodge && src.bullet && Math.random() < z.T.dodge) { dmgNum(p, z, 'MISS', 'miss'); return; }
  let cls = '';
  if (z.T.armor && !src.pierce && !src.boom && !src.beam) { dmg *= z.T.armor; cls = 'blocked'; }
  z.hp -= dmg; z.hitT = 0.12; z.flashT = 0.08;
  if (src.bullet && z.kind !== 'boss' && z.state === 'walk') p.z -= Math.min(0.2, dmg / z.max * 0.5);   // knocked back a step
  dmgNum(p, z, (cls ? '🛡️' : '') + (dmg >= 10 ? Math.round(dmg) : dmg.toFixed(1)), cls || (dmg >= 25 ? 'big' : ''));
  if (z.T.level >= 3 && z.kind !== 'boss') { const i = z.t.element.querySelector('.hp i'); if (i) i.style.width = Math.max(0, z.hp / z.max * 100) + '%'; }
  if (z.hp <= 0) kill(z, src, dmg);
}
function kill(z, src = {}, dmg = 0) {
  z.state = 'dying'; z.dieT = 0; G.kills++; G.ns.kills++;
  z.t.element.classList.add('dead');
  const p = z.r.g.position;
  // how it goes down: blown back by explosions, otherwise falls backwards, sideways or crumples; big hits rip an arm off
  z.dieKind = src.boom ? 'blast' : z.T.crawl ? 'flat' : pick(['back', 'back', 'side', 'crumple']); z.dieSide = Math.random() < 0.5 ? -1 : 1;
  if (z.dieKind === 'blast') { const a = src.at || { x: p.x, z: p.z + 1 }, d = tmpV.set(p.x - a.x, 0, p.z - a.z).normalize(); z.dv = new THREE.Vector3(d.x * rand(3, 6), rand(4, 7) / Math.sqrt(z.s), d.z * rand(3, 6) - 1); }
  if (z.kind !== 'boss' && (src.boom || dmg >= z.max * 0.7) && Math.random() < 0.6) {
    flingLimb(z, Math.random() < 0.5 ? z.r.armL : z.r.armR, src.at && new THREE.Vector3(src.at.x, 0, src.at.z));
    if (src.boom && Math.random() < 0.4) flingLimb(z, z.r.armL.parent === z.r.g ? z.r.armL : z.r.armR, src.at && new THREE.Vector3(src.at.x, 0, src.at.z));
  }
  for (let i = 0; i < 18 * z.s; i++) emit(p.x, rand(0.5, 1.6) * z.s, p.z, rand(-3, 3), rand(1, 5), rand(-3, 3), rand(0.4, 0.9), pick([0x84cc16, 0x65a30d, 0xbef264]), 12);
  splat(p.x, p.z, z.s * rand(0.9, 1.4), z.kind === 'boss' ? 0x7f1d1d : pick([0x3f6212, 0x4d7c0f, 0x365314]));
  gainXp(z.T.xp * (G.mod === 'fast' || G.mod === 'giant' ? 2 : 1));
  sfx.splat(z.T.level);
  // kill streaks
  G.streak = G.streakT < CFG.streakWindow ? G.streak + 1 : 1; G.streakT = 0;
  G.bestStreak = Math.max(G.bestStreak, G.streak); G.ns.streak = Math.max(G.ns.streak, G.streak);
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
  const st = stats(), perk = { 5: ' · NEW HELMET!', 6: ' · PIERCING ROUNDS!', 9: ' · BODY ARMOUR!', 13: ' · POWER AURA!' }[G.level] || '';
  if (perk) hostSay('level', { level: G.level }, 'cheer');
  banner(`⭐ LEVEL ${G.level}!`, `Hero is stronger: ${st.dmg.toFixed(1)} dmg · ${st.rate.toFixed(1)} shots/s${perk}`, '#facc15', 2.2);
  sfx.level();
}
function updateZombie(z, dt) {
  const g = z.r.g, s = z.s;
  // white flash when hit
  z.flashT -= dt; const fl = z.flashT > 0 ? 1 : 0;
  if (fl !== z.fl) { z.fl = fl; for (const m of z.mats) { m.emissive.setHex(fl ? 0xffffff : 0x000000); m.emissiveIntensity = fl ? 0.9 : 1; } }
  if (z.state === 'dying') {
    z.dieT += dt; const k = Math.min(1, z.dieT / 0.35), sink = Math.max(0, z.dieT - 0.9) * 0.8 * s;
    if (!z.dieKind) z.dieKind = z.T.crawl ? 'flat' : 'back';
    if (z.dieKind === 'flat') g.position.y = -Math.max(0, z.dieT - 0.4) * 0.6 * s;
    else if (z.dieKind === 'blast') {
      if (z.dieT < 0.9) { z.dv.y -= 18 * dt; g.position.addScaledVector(z.dv, dt); if (g.position.y < 0) { g.position.y = 0; z.dv.multiplyScalar(0.3); z.dv.y = 0; } }
      g.rotation.x = -Math.min(1, z.dieT / 0.5) * Math.PI / 2; if (z.dieT > 0.9) g.position.y = -sink;
    } else if (z.dieKind === 'side') { g.rotation.z = z.dieSide * k * Math.PI / 2; g.position.y = -sink; }
    else if (z.dieKind === 'crumple') { g.scale.y = s * Math.max(0.2, 1 - z.dieT * 2.2); g.rotation.x = -k * 0.4; g.position.y = -sink * 0.5; }
    else { g.rotation.x = -k * Math.PI / 2; g.position.y = -sink; }
    return z.dieT < 1.7;
  }
  z.hitT = Math.max(0, z.hitT - dt);
  // the boss stops and roars while the camera shows it off
  if (G.intro && G.intro.z === z && G.intro.t < 2.5) {
    const a = 2.6 + Math.sin(performance.now() / 90) * 0.15; z.r.armL.rotation.x = a; z.r.armR.rotation.x = a; z.r.armL.rotation.z = -0.5; z.r.armR.rotation.z = 0.5;
    return true;
  }
  z.r.armL.rotation.z = 0; z.r.armR.rotation.z = 0;
  const front = BARRIER_Z - 0.7 - 0.35 * s - (z.T.crawl ? 0.8 * s : 0);
  let moved = 0;
  if (z.state === 'walk') {
    // don't walk through zombies already at the barricade: queue up behind them
    let stop = front;
    for (const o of G.zombies) if (o !== z && o.state === 'attack' && Math.abs(o.r.g.position.x - g.position.x) < 0.45 * (s + o.s)) stop = Math.min(stop, o.r.g.position.z - 0.55 * (s + o.s));
    // close to the barricade they lunge: CFG.lunge times faster for the last CFG.lungeRange metres
    const lunge = front - g.position.z < (CFG.lungeRange ?? 0) ? CFG.lunge ?? 1 : 1;
    const st = Math.max(0, Math.min(z.speed * lunge * dt, stop - g.position.z));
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
  z.r.phase += moved / s * (z.T.crawl ? 6 : z.gait === 'run' ? 2.6 : 3.4);
  const ph = z.r.phase, w = Math.sin(ph) * (z.gait === 'run' ? 0.8 : 0.55);
  z.r.legL.rotation.x = w; z.r.legR.rotation.x = z.gait === 'limp' ? -w * 0.3 + 0.15 : -w;   // a limp drags one stiff leg
  if (z.T.crawl) { z.r.armL.rotation.x = 0.9 + Math.sin(ph) * 0.6; z.r.armR.rotation.x = 0.9 - Math.sin(ph) * 0.6; }
  else {
    const att = z.state === 'attack', swing = z.gait === 'lurch' ? Math.sin(ph) * 0.45 : z.gait === 'run' ? Math.sin(ph) * 0.3 : Math.sin(ph * 0.5) * 0.1;
    const reach = 1.35 + (att ? Math.sin(performance.now() / 120 + z.sway) * 0.4 : swing);
    z.r.armL.rotation.x = reach; z.r.armR.rotation.x = att ? 2.7 - reach : (z.gait === 'lurch' ? 2.7 - reach : reach + 0.12);
    z.r.body.rotation.z = z.tilt + (z.gait === 'limp' ? Math.max(0, Math.sin(ph)) * 0.08 : Math.sin(ph * 0.5) * 0.06);
  }
  const bob = z.gait === 'lurch' || z.gait === 'run' ? Math.abs(Math.sin(ph)) * 0.06 * s : 0;
  g.position.y = (z.T.crawl ? 0.12 : 0) + (z.hitT > 0 ? 0.05 : 0) + bob;
  return true;
}
let hurtCd = 0;
function damageHero(d, z) {
  if (G.state !== 'play') return;
  const x = z ? z.r.g.position.x : 0;
  if (G.shieldT > 0) { emit(x, 1.5, BARRIER_Z - 0.9, rand(-2, 2), rand(1, 3), -2, 0.4, 0x7dd3fc, 4); return; }
  if (z && z.u.bot && !z.u.crowd) d *= 0.5;   // the horde only scratches the barricade
  G.hp -= d; barShake = 1;
  if (hurtCd <= 0) { $('flash').style.background = '#ef4444'; $('flash').style.opacity = 0.18; setTimeout(() => ($('flash').style.opacity = 0), 90); hurtCd = 0.6; sfx.hit(); }
  for (let i = 0; i < 4; i++) emit(x, 1.2, BARRIER_Z - 0.3, rand(-1, 1), rand(1, 3), rand(0, 2), 0.5, 0xa16207, 9);
  if (G.hp <= 0) downed();
}
function overrun() {
  hostSay('overrun', {}, 'scared', true);
  G.hp = 0; G.state = 'overrun'; G.stateT = 0;
  const lost = G.level > 1;
  banner('💀 OVERRUN!', `The zombies broke through${lost ? ' · hero drops to Lv ' + (G.level - 1) : ''}${G.wins > 0 ? ' · -1 win' : ''}`, '#ef4444', 3.5);
  if (lost) G.level--; G.xp = 0; G.wins = Math.max(0, G.wins - 1); heroLook();
  for (const z of G.zombies) if (z.state !== 'dying') { z.state = 'dying'; z.dieT = 0; z.t.element.classList.add('dead'); }
  for (let i = 0; i < 5; i++) boom(rand(-5, 5), BARRIER_Z - rand(1, 8), 4);
  G.queue.length = 0; G.streak = 0; sfx.boom(); sfx.lose();
}

// ---------------- the host: your hero talks to the viewers (speech bubbles) and waves, cheers and dances ----------------
// It runs on its own, so the LIVE feels looked after even when you step away. The lines are in config.js (host.lines).
const HOST_ON = Q.get('host') !== '0' && (CFG.host?.on ?? true);
const HOST = { q: [], t: 0, emote: null, emoteT: 0, el: null, last: {}, idleT: 6, recentChat: [], likers: new Map() };
{
  // the bubble sits inside a wrapper, because the label renderer moves the wrapper with an inline transform
  const wrap = document.createElement('div'), el = document.createElement('div'); el.className = 'say'; wrap.appendChild(el);
  const o = new CSS2DObject(wrap); o.position.set(0, 3.3, 0); hero.r.g.add(o); HOST.el = el;
}
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => (v[k] ?? ''));
// the host can speak in YOUR voice: recordings listed in config.js (voice.<line type>) play with the bubble,
// and the hero's mouth opens and closes with how loud the recording is. ?voice=0 turns voices off.
const VOICE_ON = Q.get('voice') !== '0' && !!CFG.voice;
const VOICE = { cache: new Map(), src: null, an: null, buf: null, level: 0, mouth: null };
{
  // a dark open mouth over the model's closed one; it only shows while the hero speaks
  const m = hero.r.body.children.find(x => x.material && x.material.name === 'mouth');
  if (m) {
    m.geometry.computeBoundingBox(); const c = m.geometry.boundingBox.getCenter(new THREE.Vector3()), sz = m.geometry.boundingBox.getSize(new THREE.Vector3());
    const o = new THREE.Mesh(new THREE.BoxGeometry(Math.max(sz.x, 0.1), 0.07, Math.max(sz.z, 0.03) + 0.01), new THREE.MeshStandardMaterial({ color: 0x2a0a0a, roughness: 0.8 }));
    o.position.copy(c); o.scale.y = 0.01; o.visible = false; m.parent.add(o); VOICE.mouth = o;
  }
}
function voiceClip(kind) {
  const list = VOICE_ON && CFG.voice[kind]; if (!Array.isArray(list) || !list.length) return null;
  const url = pick(list); let p = VOICE.cache.get(url);
  if (!p) { p = fetch(url).then(r => (r.ok ? r.arrayBuffer() : Promise.reject(r.status))).then(b => ac().decodeAudioData(b)).catch(() => null); VOICE.cache.set(url, p); }
  return p;
}
function speak(kind) {
  const p = voiceClip(kind); if (!p || VOICE.src) return;
  p.then(buf => {
    if (!buf || VOICE.src) return;
    const a = ac(), s = a.createBufferSource(), g = a.createGain(), an = a.createAnalyser();
    an.fftSize = 512; g.gain.value = CFG.voice.volume ?? 1; s.buffer = buf; s.connect(an).connect(g).connect(master);
    VOICE.src = s; VOICE.an = an; VOICE.buf = new Uint8Array(an.fftSize);
    HOST.t = Math.max(HOST.t, buf.duration + 0.6);
    s.onended = () => { VOICE.src = null; VOICE.an = null; };
    s.start();
  });
}
function updateMouth(dt) {
  const m = VOICE.mouth; if (!m) return;
  let lv = 0;
  if (VOICE.an) { VOICE.an.getByteTimeDomainData(VOICE.buf); let sum = 0; for (const v of VOICE.buf) { const d = (v - 128) / 128; sum += d * d; } lv = Math.min(1, Math.sqrt(sum / VOICE.buf.length) * 6); }
  VOICE.level += (lv - VOICE.level) * Math.min(1, dt * 25);
  m.visible = VOICE.level > 0.04; m.scale.y = 0.15 + VOICE.level * 1.1;
}
// say a line: kind picks a random line from host.lines[kind]; urgent lines jump the queue
function hostSay(kind, vars = {}, emote, urgent) {
  if (!HOST_ON) return;
  const list = CFG.host?.lines?.[kind]; if (!list || !list.length) return;
  const item = { text: fill(pick(list), vars), emote, kind };
  if (urgent) HOST.q.unshift(item); else HOST.q.push(item);
  if (HOST.q.length > 4) HOST.q.length = 4;
}
const every = (k, secs) => { const n = performance.now(); if (n - (HOST.last[k] || -1e9) < secs * 1000) return false; HOST.last[k] = n; return true; };
function hostHears(ev) {
  if (!HOST_ON || !ev.user) return;
  const name = '@' + handleOf(ev.user);
  switch (ev.type) {
    case 'join': if (every('join', 7)) hostSay('welcome', { name }, 'wave'); break;
    case 'follow': hostSay('follow', { name }, 'cheer'); break;
    case 'share': if (every('share', 4)) hostSay('share', { name }, 'cheer'); break;
    case 'gift': if (every('gift:' + ev.user.id, 3)) hostSay((ev.diamonds || 0) >= 99 ? 'bigGift' : 'gift', { name, gift: title(String(ev.gift || 'gift')) }, (ev.diamonds || 0) >= 99 ? 'dance' : 'cheer', (ev.diamonds || 0) >= 99); break;
    case 'comment': HOST.recentChat.push(name); if (HOST.recentChat.length > 10) HOST.recentChat.shift(); if (every('chat', 30)) hostSay('chat', { name: pick(HOST.recentChat) }, 'point'); break;
    case 'like': {
      HOST.likers.set(name, (HOST.likers.get(name) || 0) + (ev.count || 1));
      if (every('likes', 25)) { const top = [...HOST.likers.entries()].sort((a, b) => b[1] - a[1])[0]; if (top && top[1] >= 10) hostSay('likes', { name: top[0] }, 'point'); HOST.likers.clear(); }
      break;
    }
  }
}
const EMOTE_SECS = { wave: 2.2, cheer: 1.8, dance: 3.5, point: 1.8, scared: 1.6, shrug: 1.8 };
function updateHost(dt, busy) {
  if (!HOST_ON) return;
  updateMouth(dt);
  // when nothing is happening, the host calls viewers in
  if (G.state === 'play' && (G.idle || G.quietT > 12) && (HOST.idleT -= dt) <= 0) { HOST.idleT = rand(8, 12); hostSay('idle', {}, pick(['wave', 'point', 'shrug', 'dance'])); }
  HOST.t -= dt;
  if (HOST.t <= 0 && HOST.q.length) {
    const it = HOST.q.shift(); HOST.t = 3.2;
    HOST.el.textContent = it.text; HOST.el.classList.remove('on'); void HOST.el.offsetWidth; HOST.el.classList.add('on');
    if (it.emote) { HOST.emote = it.emote; HOST.emoteT = 0; }
    sfx.blip(); speak(it.kind);
  } else if (HOST.t <= 0) HOST.el.classList.remove('on');
  // emotes play when there's nothing in range to shoot (or the night is over); while fighting it just talks
  const r = hero.r, e = HOST.emote, canEmote = e && (!busy || G.state !== 'play');
  if (e) { HOST.emoteT += dt; if (HOST.emoteT > EMOTE_SECS[e]) HOST.emote = null; }
  if (!canEmote) {
    if (HOST.posed) { HOST.posed = false; r.armL.rotation.set(1.45, 0, -0.35); r.armR.rotation.set(1.45, 0, 0.15); r.g.position.y = 0; hero.holder.visible = true; }
    return;
  }
  HOST.posed = true; hero.holder.visible = e === 'point';
  const t = HOST.emoteT, face = Math.PI;   // turn round to face the camera (the viewers)
  if (e === 'dance') { turn(r.g, face + Math.sin(t * 5) * 0.7, dt, 8); r.g.position.y = Math.abs(Math.sin(t * 8)) * 0.18; r.armL.rotation.set(2.2 + Math.sin(t * 8) * 0.6, 0, -0.6); r.armR.rotation.set(2.2 - Math.sin(t * 8) * 0.6, 0, 0.6); r.legL.rotation.x = Math.max(0, Math.sin(t * 8)) * 0.7; r.legR.rotation.x = Math.max(0, -Math.sin(t * 8)) * 0.7; return; }
  turn(r.g, face, dt, 8);
  if (e === 'wave') { r.armL.rotation.set(0.1, 0, -0.1); r.armR.rotation.set(2.9, 0, 0.35 + Math.sin(t * 10) * 0.4); r.g.position.y = 0; }
  else if (e === 'cheer') { const k = Math.sin(t * 9) * 0.2; r.armL.rotation.set(3, 0, -0.4 + k); r.armR.rotation.set(3, 0, 0.4 - k); r.g.position.y = Math.abs(Math.sin(t * 7)) * 0.3; }
  else if (e === 'point') { r.armL.rotation.set(0.1, 0, -0.1); r.armR.rotation.set(1.5 + Math.sin(t * 12) * 0.08, 0, 0.1); r.g.position.y = 0; }
  else if (e === 'scared') { const s = Math.sin(t * 40) * 0.06; r.armL.rotation.set(2.6 + s, 0, -0.7); r.armR.rotation.set(2.6 - s, 0, 0.7); r.g.position.y = Math.max(0, 0.25 - t * 0.6); }
  else if (e === 'shrug') { const k = Math.min(1, t * 4); r.armL.rotation.set(0.6, 0, -1.1 * k); r.armR.rotation.set(0.6, 0, 1.1 * k); r.g.position.y = 0; }
}

// ---------------- quiet street ----------------
const HORDE = { id: 'horde', name: 'Horde', bot: true };
// what the chat vote and the like goal send: nobody's name, never on a leaderboard, but full strength
const CROWD = { id: 'chat', name: 'Chat', bot: true, crowd: true };

// ---------------- CHAT VOTE: during the recap, chat types 1, 2 or 3 to pick a twist for the next night ----------------
const MODS = {
  guns:  { icon: '🔫', name: 'Bigger guns',     desc: 'the hero fires 30% faster',          good: true },
  wall:  { icon: '🧱', name: 'Steel barricade', desc: '+40% barricade health',              good: true },
  nades: { icon: '💣', name: 'Grenade rain',    desc: 'a free grenade every 20 s',          good: true },
  fast:  { icon: '🏃', name: 'Fast zombies',    desc: 'zombies 30% faster · double XP',     good: false },
  giant: { icon: '🦍', name: 'Giant zombies',   desc: 'zombies 50% tougher · double XP',    good: false },
  boss:  { icon: '👹', name: 'Midnight boss',   desc: 'a boss walks in halfway through',    good: false },
};
const VOTE_ON = CFG.vote?.on !== false && Q.get('vote') !== '0';
const shuffle = a => a.map(v => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
const recapSecs = () => (VOTE_ON ? Math.max(CFG.recapSeconds ?? 10, CFG.vote?.seconds ?? 15) : CFG.recapSeconds ?? 10);
function openVote() {
  if (!VOTE_ON) return;
  const ids = Object.keys(MODS), good = shuffle(ids.filter(k => MODS[k].good)), bad = shuffle(ids.filter(k => !MODS[k].good));
  G.vote = { opts: shuffle([good[0], bad[0], pick([good[1], bad[1]])]), votes: new Map() };
  renderVote(); hostSay('vote', {}, 'point', true);
}
function castVote(u, text) {
  const m = /^\s*#?\s*([1-3])(?![0-9])/.exec(String(text || '')); if (!m || u.bot) return;
  G.vote.votes.set(u.id, +m[1] - 1); renderVote();
}
function voteCounts(V) { const n = [0, 0, 0]; for (const i of V.votes.values()) n[i]++; return n; }
function renderVote() {
  const V = G.vote, el = $('recap').querySelector('.rv'); if (!V) { el.innerHTML = ''; return; }
  const n = voteCounts(V), tot = V.votes.size;
  el.innerHTML = `<div class="vh">🗳️ VOTE NEXT NIGHT'S TWIST · type <b>1</b>, <b>2</b> or <b>3</b> in chat</div>` + V.opts.map((k, i) => {
    const M = MODS[k]; return `<div class="vo ${M.good ? 'good' : 'bad'}"><span class="vn">${i + 1}</span><span class="vi">${M.icon}</span><div class="vt"><b>${esc(M.name)}</b><small>${esc(M.desc)}</small><div class="vb"><i style="width:${tot ? n[i] / tot * 100 : 0}%"></i></div></div><span class="vc">${n[i]}</span></div>`;
  }).join('');
}
// tonight's twist: the option with the most votes (a tie is decided at random); no votes, no twist
function closeVote() {
  const V = G.vote; G.vote = null; renderVote();
  G.mod = null; G.modT = 0; G.modBoss = false;
  if (!V || !V.votes.size) return '';
  const n = voteCounts(V), best = Math.max(...n), win = pick(n.map((c, i) => (c === best ? i : -1)).filter(i => i >= 0));
  G.mod = V.opts[win]; const M = MODS[G.mod];
  return `🗳️ Chat picked ${M.icon} ${M.name} (${best} of ${V.votes.size} votes)`;
}

// ---------------- LIKE GOAL: everyone's likes fill one bar; when it's full the crowd gets a reward ----------------
const GOAL = Object.assign({ start: 500, growth: 1.5, max: 5000, reward: 'airstrike' }, CFG.likeGoal || {});
const GOAL_ON = CFG.likeGoal !== false && Q.get('goal') !== '0' && !!FX[GOAL.reward];
G.goal.need = GOAL.start;
function goalLikes(u, n) {
  if (!GOAL_ON || u.bot) return;
  const g = G.goal, e = g.top.get(u.id) || { u, n: 0 }; e.n += n; e.u = u; g.top.set(u.id, e); g.n += n;
}
function goalReached() {
  const g = G.goal, top = [...g.top.values()].sort((a, b) => b.n - a.n)[0], u = top ? top.u : CROWD, fx = FX[GOAL.reward];
  banner('🎯 LIKE GOAL REACHED!', `${g.need.toLocaleString('en-US')} likes → ${fx.icon} ${fx.label.toUpperCase()}${top ? ' · top tapper @' + handleOf(u) : ''}`, '#f472b6', 3.2);
  apply(GOAL.reward, u, true); sfx.good(); window.HYPE && HYPE.confetti && HYPE.confetti();
  hostSay('goal', { name: top ? '@' + handleOf(u) : 'everyone' }, 'cheer', true);
  g.n -= g.need; g.need = Math.min(GOAL.max, Math.round(g.need * GOAL.growth / 50) * 50); g.top.clear();
}

// ---------------- REVIVE: when the barricade falls the hero goes down, and the viewers have a few seconds to save them ----------------
const RV = Object.assign({ seconds: 15, points: 3, likesPerPoint: 25, instantCoins: 20 }, CFG.revive || {});
const RV_ON = CFG.revive !== false && Q.get('revive') !== '0';
if (!GOAL_ON) $('goal').style.display = 'none';
if (CFG.crown === false) $('crown').style.display = 'none';
$('revive').querySelector('.how').textContent = `Save the hero: ↗️ Share · ➕ Follow · 🎁 any gift · ❤️ ${RV.likesPerPoint} likes = 1 ❤️`;
function downed() {
  if (!RV_ON || G.idle) { overrun(); return; }   // nobody is watching: nobody to save the hero
  G.hp = 0; G.state = 'downed'; G.stateT = 0; G.streak = 0; G.rv = { pts: 0, likes: 0, who: new Map() };
  $('revive').classList.add('on'); renderRevive();
  hostSay('down', {}, 'scared', true); sfx.bad();
}
function reviveHit(ev, u) {
  const R = G.rv; let p = 0;
  if (ev.type === 'share' || ev.type === 'follow') p = 1;
  else if (ev.type === 'gift') p = (ev.diamonds || 0) >= RV.instantCoins ? RV.points : 1;
  else if (ev.type === 'like') { R.likes += ev.count || 1; p = Math.floor(R.likes / RV.likesPerPoint); R.likes -= p * RV.likesPerPoint; }
  if (!p) return;
  R.pts += p; R.who.set(u.id, u); renderRevive(); sfx.blip();
  if (R.pts >= RV.points) revive();
}
function revive() {
  const who = [...G.rv.who.values()]; G.rv = null; $('revive').classList.remove('on');
  G.state = 'play'; G.stateT = 0; G.hp = maxHp() * 0.5;
  for (const u of who) credit(G.defenders, u, 10);
  // a shockwave throws back the zombies at the barricade
  for (const x of [-4.5, -1.5, 1.5, 4.5]) { boom(x, BARRIER_Z - 1.6, 2.6, 0x4ade80); dmgArea(x, BARRIER_Z - 1.6, 2.6, 40); }
  const names = who.slice(0, 3).map(u => '@' + handleOf(u)).join(', ') + (who.length > 3 ? ` +${who.length - 3}` : '');
  banner('❤️ HERO REVIVED!', `Saved by ${names}`, '#4ade80', 3);
  hostSay('revived', { name: '@' + handleOf(who[who.length - 1]) }, 'cheer', true); sfx.good(); sfx.boom();
}
function renderRevive() {
  const el = $('revive'), R = G.rv; if (!R) return;
  el.querySelector('.rt').textContent = Math.max(0, Math.ceil(RV.seconds - G.stateT));
  el.querySelector('.pips').textContent = '❤️'.repeat(Math.min(R.pts, RV.points)) + '🤍'.repeat(Math.max(0, RV.points - R.pts));
}

// ---------------- TOP FAN: whoever gifted the most coins tonight wears the crown ----------------
function crownGift(u, coins) {
  if (CFG.crown === false || u.bot || !coins) return;
  const N = G.ns, e = N.coins.get(u.id) || { u, c: 0 }; e.c += coins; e.u = u; N.coins.set(u.id, e);
  if (N.crown && N.crown.u.id === u.id) { N.crown = e; return; }
  if (!N.crown || e.c > N.crown.c) {
    N.crown = e; hostSay('crown', { name: '@' + handleOf(u) }, 'cheer');
    card('👑', u.name, 'is tonight\'s TOP FAN', true, u);
  }
}
const IDLE_AFTER = Q.get('idle') === '0' ? 0 : CFG.idleAfter ?? 20;
function quietStreet(on) {
  G.idle = on; G.idleAcc = on ? 3.5 : 0;
  $('idle').classList.toggle('on', on);
}

// ---------------- boss: health bar across the top with the sender's photo, slow motion when it falls ----------------
function bossDown(z) {
  const p = z.r.g.position; G.ns.bosses++;
  G.slowT = 1.8; G.slowFocus.copy(p);
  boom(p.x, p.z, 5, 0xff3355); splat(p.x, p.z, 4, 0x7f1d1d);
  banner(`👹 @${handleOf(z.u)}'s BOSS IS DOWN!`, `+${z.T.xp} XP for the hero`, '#f43f5e', 3);
  sfx.bossdown(); window.HYPE && HYPE.celebrate && HYPE.celebrate();
}
// the boss's entrance: the camera swoops down the street to it while a card shows who sent it
const megaOn = () => !!document.querySelector('#hype .mega.on');
function bossIntro(z) {
  // wait for a full-screen MEGA GIFT moment to finish first, so the swoop is seen
  if (megaOn() && !G.intro && G.state === 'play') { G.pendingIntro = z; return; }
  sfx.boss();
  if (G.intro || G.state !== 'play') { banner('👹 BOSS INCOMING!', `@${handleOf(z.u)} sent a Lv 5 boss`, '#f43f5e', 2.6); return; }
  G.intro = { z, t: 0 };
  const el = $('bossintro');
  el.querySelector('.pf').outerHTML = pfp(z.u, 'pf');
  el.querySelector('.nm').textContent = '@' + handleOf(z.u);
  el.querySelector('.sb').textContent = `sent a Lv 5 BOSS · ${Math.round(z.max).toLocaleString('en-US')} HP`;
  el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
  setTimeout(() => sfx.roar(), 700);
}
const ease = k => k * k * (3 - 2 * k);
const introPos = new THREE.Vector3(), introLook = new THREE.Vector3();
function introK(dt) {
  if (G.pendingIntro && !megaOn()) { const z = G.pendingIntro; G.pendingIntro = null; if (z.state !== 'dying') bossIntro(z); }
  const I = G.intro; if (!I) return 0;
  I.t += dt; if (I.z.state === 'dying' && I.t < 2.5) I.t = 2.5;
  if (I.t > 3.3) { G.intro = null; return 0; }
  const b = I.z.r.g.position, s = I.z.s;
  introPos.set(b.x * 0.5, 2.5 * s, b.z + 5.2 * s); introLook.set(b.x, 1.3 * s, b.z);
  if (I.t > 1 && !I.stomp) { I.stomp = true; for (let i = 0; i < 40; i++) { const a = rand(0, 6.283); emit(b.x + Math.cos(a) * s * 0.5, 0.2, b.z + Math.sin(a) * s * 0.5, Math.cos(a) * 5, rand(0.5, 2), Math.sin(a) * 5, 0.8, 0x9ca3af, 3); } if (SHAKE) shakeK = 1; }
  return I.t < 0.8 ? ease(I.t / 0.8) : I.t < 2.5 ? 1 : 1 - ease(Math.min(1, (I.t - 2.5) / 0.8));
}

// ---------------- end-of-night recap: podium of tonight's top 3, the most-sent gift and the stats ----------------
function showRecap(survived) {
  const N = G.ns, top = [...N.people.values()].sort((a, b) => b.pts - a.pts).slice(0, 3);
  const gift = [...N.gifts.entries()].sort((a, b) => b[1] - a[1])[0];
  const el = $('recap');
  el.querySelector('.rt').textContent = survived ? `🌅 NIGHT ${G.night} SURVIVED!` : `💀 NIGHT ${G.night} LOST`;
  el.querySelector('.rt').style.color = survived ? '#4ade80' : '#f87171';
  const spot = (e, place) => e ? `<div class="p p${place}">${pfp(e, 'ph')}<div class="pn">${esc(e.name)}</div><div class="pp">${Math.round(e.pts).toLocaleString('en-US')} pts</div><div class="blk">${['🥇', '🥈', '🥉'][place - 1]}</div></div>` : `<div class="p p${place} none"><div class="blk"></div></div>`;
  el.querySelector('.pod').innerHTML = top.length ? spot(top[1], 2) + spot(top[0], 1) + spot(top[2], 3) : '<div class="empty">No players tonight: like, comment or gift to get on the podium!</div>';
  el.querySelector('.rs').innerHTML = [`💀 <b>${N.kills.toLocaleString('en-US')}</b> kills`, `🧟 <b>${N.sent.toLocaleString('en-US')}</b> zombies sent`, `👹 <b>${N.bosses}</b> ${N.bosses === 1 ? "boss" : "bosses"} down`, `🔥 best streak <b>×${N.streak}</b>`,
    gift ? `🎁 top gift <b>${esc(gift[0])} ×${gift[1]}</b>` : '🎁 no gifts yet', `⭐ hero <b>Lv ${G.level}</b>`].map(s => `<span>${s}</span>`).join('');
  el.classList.add('on'); G.recapOn = true; stage.classList.add('recapon'); openVote();
  document.querySelector('#banner .b').classList.remove('on'); bannerT = 0;
  sfx.recap();
}
function hideRecap() { $('recap').classList.remove('on'); G.recapOn = false; stage.classList.remove('recapon'); }

let bossShown = null;
function updateBossBar() {
  const bosses = G.zombies.filter(z => z.kind === 'boss' && z.state !== 'dying').sort((a, b) => b.r.g.position.z - a.r.g.position.z);
  const b = bosses[0], el = $('boss');
  stage.classList.toggle('hasboss', !!b); bossMusic(!!b);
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
  if (n >= 12) hostSay('streak', { streak: name }, 'cheer');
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
  // the hero's guns reach this far down the street (CFG.gunRange metres from the barricade)
  const reach = Math.max(SPAWN_Z + 5, BARRIER_Z - (CFG.gunRange ?? 99));
  return G.zombies.filter(z => z.state !== 'dying' && z.r.g.position.z > reach).sort((a, b) => b.r.g.position.z - a.r.g.position.z).slice(0, n);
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
      if (!s.beam) {
        hero.mflash.position.copy(mp); hero.mflash.material.color.setHex(WEAPONS[s.gun].color).lerp(tmpC.setHex(0xffffff), 0.5).multiplyScalar(3);
        hero.mflash.material.rotation = rand(0, 6.283); hero.mflash.scale.setScalar((s.gun === 'shotgun' ? 1.6 : s.gun === 'minigun' ? 0.9 : 1.1) * rand(0.8, 1.2)); hero.mfT = 0.05;
        eject(s.gun, hero.r.g);
      }
      const spinUp = performance.now() - lastFired > 600; lastFired = performance.now();
      sfx.shot(s.gun, spinUp);
    }
  } else if (!HOST.emote) turn(hero.r.g, 0, dt, 4);
  updateHost(dt, tg.length > 0);
  // minigun barrels spin while it fires; the laser core pulses; a new gun spins in
  hero.spinV += ((performance.now() - lastFired < 250 ? 40 : 0) - hero.spinV) * Math.min(1, dt * 4);
  if (gun.spin) gun.spin.rotation.z += hero.spinV * dt;
  hero.laserGlow.emissiveIntensity = 3 + Math.sin(performance.now() / 60) * 1.5;
  hero.holder.position.z = -0.62 + hero.recoil * 0.06; hero.r.body.rotation.x = hero.recoil * 0.025;
  hero.mfT -= dt; hero.mflash.visible = hero.mfT > 0; hero.tfT -= dt; hero.tflash.visible = hero.tfT > 0;
  if (hero.aura.visible) { const k = 1 + Math.sin(performance.now() / 200) * 0.08; hero.aura.scale.set(k, k, 1); hero.ring.rotation.z += dt; if (!smooth.on && Math.random() < dt * 12) { const a = rand(0, 6.283), hp = hero.r.g.position; emit(hp.x + Math.cos(a) * 1.4, 0.2, hp.z + Math.sin(a) * 1.4, 0, rand(1.5, 3), 0, 0.8, hero.glow.color.getHex(), -1); } }
  if (hero.swapT > 0) { hero.swapT -= dt; const k = 1 - hero.swapT / 0.5; hero.holder.rotation.z = (1 - k) * Math.PI * 2; hero.holder.scale.setScalar(0.4 + 0.6 * k + Math.sin(k * Math.PI) * 0.3); }
  else { hero.holder.rotation.z = 0; hero.holder.scale.setScalar(1); }
  hero.flash.intensity *= Math.exp(-dt * 30);
  if (hero.beamT > 0 && (hero.beamT -= dt) <= 0) hero.beam.visible = false;
  if (G.turretT > 0) {
    G.turretT -= dt; hero.turret.visible = true;
    // it drops in from the sky and lands with a thump
    if (G.turretDrop > 0) {
      G.turretDrop -= dt; const k = Math.max(0, G.turretDrop) / 0.6; hero.turret.position.y = 0.3 + 9 * k * k;
      if (G.turretDrop <= 0) { const q = hero.turret.position; for (let i = 0; i < 30; i++) { const a = rand(0, 6.283); emit(q.x + Math.cos(a) * 0.8, 0.2, q.z + Math.sin(a) * 0.8, Math.cos(a) * 3, rand(0.5, 1.5), Math.sin(a) * 3, 0.6, 0x9ca3af, 4); } sfx.thud(); }
    }
    const t2 = targets(1)[0];
    if (t2 && G.turretDrop <= 0) {
      const p = t2.r.g.position, q = hero.turret.position; turn(hero.tgun, headingTo(p.x - q.x, p.z - q.z), dt, 14);
      if (G.turretCd <= 0 && G.state === 'play') {
        G.turretCd = 1 / 6; G.turretSide = -(G.turretSide || 1);
        hero.tgun.localToWorld(mp.set(0.11 * G.turretSide, 0.02, -1.4));
        fire(mp, t2, { dmg: 1.2 + 0.5 * G.level, pierce: 0, spread: 0.02, pellets: 1, speed: 48 }, MAT.turret); sfx.shot('turret');
        hero.tflash.position.copy(mp); hero.tflash.scale.setScalar(rand(0.8, 1.1)); hero.tflash.material.rotation = rand(0, 6.283); hero.tfT = 0.05;
      }
    }
  } else hero.turret.visible = false;
  updateCasings(dt);
  for (let i = G.bullets.length - 1; i >= 0; i--) {
    const b = G.bullets[i]; b.life -= dt;
    let done = b.life <= 0 || b.m.position.z < SPAWN_Z - 6;
    // move in short hops so a fast bullet can't skip through a zombie on a slow frame
    const hops = Math.max(1, Math.ceil(b.v.length() * dt / 0.5));
    for (let h = 0; h < hops && !done; h++) {
      b.m.position.addScaledVector(b.v, dt / hops);
      for (const z of G.zombies) {
        if (z.state === 'dying' || b.hit.has(z)) continue;
        const p = z.r.g.position, r = 0.45 * z.s;
        if (Math.abs(p.z - b.m.position.z) < r + 0.4 && Math.abs(p.x - b.m.position.x) < r && b.m.position.y < (z.T.crawl ? 0.9 : 2.1) * z.s) {
          b.hit.add(z); hurt(z, b.dmg, b.src);
          for (let k = 0; k < 3; k++) emit(b.m.position.x, b.m.position.y, b.m.position.z, rand(-2, 2), rand(0, 3), rand(-3, 0), 0.3, 0x9ae66e, 6);
          if (b.pierce-- <= 0) { done = true; break; }
        }
      }
    }
    if (done) { scene.remove(b.m); bulletPool.push(b.m); G.bullets.splice(i, 1); }
  }
}

// ---------------- gift effects ----------------
function dmgArea(x, z, r, dmg, src) {
  src = src || { boom: true, at: { x, z } };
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
    case 'turret': if (G.turretT <= 0) G.turretDrop = 0.6; G.turretT = 30; break;
    case 'rapid': G.rapidT = 15; break;
    case 'airstrike':
      banner('✈️ AIRSTRIKE!', `${u.name} called in the jets`, '#38bdf8', 2.4);
      {   // a jet roars in over the camera and drops a line of bombs down the street
        const xs = Array.from({ length: 7 }, () => rand(-4, 4));
        for (let i = 0; i < 7; i++) G.fx.push({ kind: 'strike', x: xs[i], z: BARRIER_Z - 4 - i * 5.5, t: -2.1 - i * 0.22 });
        const m = clone('jet'); m.scale.setScalar(1.4); m.position.set(-0.5, 9, 55); scene.add(m);
        const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOWTEX, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
        glow.material.color.setHex(0xff8a2a).multiplyScalar(3); glow.position.set(0, 0, 3.1); glow.scale.setScalar(2.2); m.add(glow);
        G.fx.push({ kind: 'jet', m, t: 0, xs, dropped: 0 });
      }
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
    } else if (f.kind === 'jet') {
      const m = f.m; m.position.z = 55 - 25 * f.t; m.rotation.z = Math.sin(f.t * 2) * 0.12;
      if (!smooth.on) for (const s of [-1, 1]) emit(m.position.x + s * 0.5, m.position.y, m.position.z + 4.4, rand(-0.2, 0.2), rand(-0.2, 0.2), rand(-0.2, 0.2), 0.7, 0xffd9a8, 0);
      while (f.dropped < 7 && m.position.z <= BARRIER_Z - 4 - f.dropped * 5.5 + 2) {   // bombs away
        const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.6, 4, 8), new THREE.MeshStandardMaterial({ color: 0x2f3a24, roughness: 0.6 }));
        b.rotation.x = Math.PI / 2; b.position.copy(m.position); b.position.y -= 0.6; scene.add(b);
        G.fx.push({ kind: 'bomb', m: b, from: b.position.clone(), to: new THREE.Vector3(f.xs[f.dropped], 0, BARRIER_Z - 4 - f.dropped * 5.5), t: 0 });
        f.dropped++;
      }
      if (m.position.z < -95) { scene.remove(m); G.fx.splice(i, 1); }
    } else if (f.kind === 'bomb') {
      const k = Math.min(1, f.t / 0.35); f.m.position.lerpVectors(f.from, f.to, k); f.m.rotation.x = Math.PI / 2 + k * 0.9;
      if (k >= 1) { scene.remove(f.m); G.fx.splice(i, 1); }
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
    if (run.goal && run.goal.need > 0) { G.goal.n = Math.max(0, +run.goal.n || 0); G.goal.need = +run.goal.need; }
    G.hp = maxHp(); G.resumed = true;
  }
}
function saveRun() {
  if (!PERSIST) return;
  const top = m => [...m.entries()].sort((a, b) => b[1].pts - a[1].pts).slice(0, 10).map(([id, e]) => ({ id, name: e.name, avatar: e.avatar, pts: e.pts }));
  save(KEY + ':run', { t: Date.now(), level: G.level, xp: G.xp, wins: G.wins, night: G.night, nightT: G.nightT, kills: G.kills, bestStreak: G.bestStreak, senders: top(G.senders), defenders: top(G.defenders), goal: { n: G.goal.n, need: G.goal.need } });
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
  for (const l of fireLights) l.visible = false;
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
  G.quietT = 0; if (G.idle) quietStreet(false);   // a real viewer is here: the horde stops
  hostHears(ev);
  if (G.state === 'downed' && G.rv && !u.bot) reviveHit(ev, u);
  switch (ev.type) {
    case 'like': sendZombie(CFG.like, u, Math.min((ev.count || 1) * HM(), 40)); goalLikes(u, ev.count || 1); break;   // one zombie per like (two in HYPE MODE)
    case 'comment': {
      if (G.vote) castVote(u, ev.text);
      const now = performance.now(); if (now - (lastComment.get(u.id) || 0) < 3000) return; lastComment.set(u.id, now);
      gainXp(CFG.commentXp); credit(G.defenders, u, 1);
      break;
    }
    case 'follow': apply(CFG.follow, u); break;
    case 'share': apply(CFG.share, u); break;
    case 'gift': {
      const per = Math.max(1, Math.round((ev.diamonds || 1) / (ev.count || 1)));
      { const gn = title(String(ev.gift || 'Gift')); G.ns.gifts.set(gn, (G.ns.gifts.get(gn) || 0) + (ev.count || 1)); }
      crownGift(u, ev.diamonds || 0);
      const eff = giftEffect(ev.gift, per);
      const once = ['airstrike', 'shield', 'turret', 'rapid', 'jam', 'horde', 'boss', 'crawlers', 'exploders', 'randomgun'].includes(eff);
      const times = once ? 1 : Math.min(ev.count || 1, 10);
      for (let i = 0; i < times; i++) apply(eff, u, i > 0);
      if (window.HYPE && (ev.diamonds || 0) >= 99) { document.querySelector('#banner .b').classList.remove('on'); bannerT = 0; }   // the MEGA GIFT moment says it already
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
  const buffs = [G.tempGunT > 0 && `🎲 ${Math.ceil(G.tempGunT)}s`, G.rapidT > 0 && `⚡ ${Math.ceil(G.rapidT)}s`, G.turretT > 0 && `🔫 ${Math.ceil(G.turretT)}s`, G.jamT > 0 && `🔧 JAMMED ${Math.ceil(G.jamT)}s`, G.mod && `${MODS[G.mod].icon} ${MODS[G.mod].name}`].filter(Boolean);
  $('sub').innerHTML = [`🌙 Night ${G.night} · ${mmss(Math.max(0, CFG.nightSeconds - G.nightT))}`, `🏆 ${G.wins} wins`, `🧟 ${alive + G.queue.length}`, `💀 ${G.kills.toLocaleString('en-US')}`, `${W.icon} ${W.name}`, ...buffs]
    .map(c => `<span class="chip">${c}</span>`).join('');
  $('conn').textContent = G.connected ? (G.username ? '@' + G.username : 'connected') : G.note || (G.mode === 'sim' ? 'simulator' : 'waiting for LIVE');
  if (bannerT > 0 && (bannerT -= dt) <= 0) document.querySelector('#banner .b').classList.remove('on');
  if (streakT > 0 && (streakT -= dt) <= 0) $('streak').classList.remove('on');
  updateBossBar();
  if (GOAL_ON) { const g = G.goal, fx = FX[GOAL.reward]; $('goaln').textContent = `${Math.min(g.n, g.need).toLocaleString('en-US')} / ${g.need.toLocaleString('en-US')}`; $('goalfill').style.width = clamp(g.n / g.need * 100, 0, 100) + '%'; $('goalt').textContent = `❤️ LIKE GOAL → ${fx.icon} ${fx.label.toUpperCase()}`; }
  if (CFG.crown !== false) { const c = G.ns.crown, h = c ? `👑 TOP FAN <b>${esc(c.u.name)}</b> · ${c.c.toLocaleString('en-US')}🪙` : '👑 Gift to be TOP FAN'; if (h !== G.crownH) { G.crownH = h; $('crown').innerHTML = h; } }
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
const ac = () => { if (!actx) { actx = new (window.AudioContext || window.webkitAudioContext)(); master = actx.createGain(); master.gain.value = 0.8; master.connect(actx.destination); startAmbience(); } return actx; };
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
  // a groan from one zombie: louder the closer it is, from its side of the street, deeper for big ones
  groan(z) {
    try {
      const a = ac(), t = a.currentTime, p = z.r.g.position, k = clamp((p.z - SPAWN_Z) / (BARRIER_Z - SPAWN_Z), 0, 1), f = (120 + Math.random() * 50) / Math.sqrt(z.s / 1.25);
      const o = a.createOscillator(), lp = a.createBiquadFilter(), g = a.createGain(), pan = a.createStereoPanner ? a.createStereoPanner() : null;
      o.type = 'sawtooth'; o.frequency.setValueAtTime(f, t); o.frequency.linearRampToValueAtTime(f * 1.15, t + 0.25); o.frequency.exponentialRampToValueAtTime(f * 0.65, t + 1);
      lp.type = 'lowpass'; lp.frequency.value = 500 + 500 * k; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.006 + 0.04 * k * k, t + 0.15); g.gain.exponentialRampToValueAtTime(0.0001, t + 1);
      o.connect(lp).connect(g); if (pan) { pan.pan.value = clamp(p.x / X_MAX, -1, 1) * 0.7; g.connect(pan).connect(master); } else g.connect(master);
      o.start(t); o.stop(t + 1.05);
    } catch {}
  },
  roar() { noiseBurst(1.4, 260, 0.45); tone(70, 1.4, 'sawtooth', 0.09, 0, 40); tone(105, 1.2, 'sawtooth', 0.06, 0.05, 55); },
  thunder(w) { noiseBurst(2.8, 140, 0.55, 'lowpass', w); noiseBurst(0.25, 900, 0.25, 'lowpass', w); tone(42, 2, 'sine', 0.12, w, 30); },
  crack() { noiseBurst(0.08, 1800, 0.2, 'bandpass'); tone(240, 0.08, 'square', 0.02, 0, 120); },
  hammer() { noiseBurst(0.04, 2500, 0.12, 'bandpass'); tone(520, 0.06, 'square', 0.015); },
  tink() { const n = performance.now(); if (n - (sfx.lt || 0) < 60) return; sfx.lt = n; tone(3200 + Math.random() * 1500, 0.05, 'sine', 0.008); },
  thud() { noiseBurst(0.35, 160, 0.5); tone(60, 0.3, 'sine', 0.12, 0, 35); },
  blip() { tone(880, 0.06, 'sine', 0.025); tone(1320, 0.08, 'sine', 0.02, 0.05); },
  recap() { [392, 494, 587, 784].forEach((f, i) => tone(f, 0.5, 'triangle', 0.05, i * 0.14)); },
};
// ---------------- night sounds: wind, crickets, rain, the fire crackling ----------------
const amb = { on: false, rainG: null, windG: null, cricketT: 2, crackT: 0 };
function loopNoise(a, secs) { const n = Math.floor(a.sampleRate * secs), b = a.createBuffer(1, n, a.sampleRate), x = b.getChannelData(0); for (let i = 0; i < n; i++) x[i] = Math.random() * 2 - 1; const s = a.createBufferSource(); s.buffer = b; s.loop = true; return s; }
function startAmbience() {
  if (amb.on) return; amb.on = true;
  try {
    const a = actx;
    const w = loopNoise(a, 3), wl = a.createBiquadFilter(); wl.type = 'lowpass'; wl.frequency.value = 320; amb.windG = a.createGain(); amb.windG.gain.value = 0.02;
    w.connect(wl).connect(amb.windG).connect(master); w.start();
    const r = loopNoise(a, 2.3), rh = a.createBiquadFilter(), rl = a.createBiquadFilter(); rh.type = 'highpass'; rh.frequency.value = 900; rl.type = 'lowpass'; rl.frequency.value = 6500; amb.rainG = a.createGain(); amb.rainG.gain.value = 0;
    r.connect(rh).connect(rl).connect(amb.rainG).connect(master); r.start();
  } catch {}
}
function updateSound(dt) {
  if (!actx || !amb.on) return;
  const t = actx.currentTime;
  try {
    amb.rainG.gain.setTargetAtTime(WX.rain ? (WX.kind === 'storm' ? 0.07 : 0.05) : 0, t, 1);
    amb.windG.gain.setTargetAtTime(0.015 + 0.01 * Math.sin(t * 0.3) + (WX.kind === 'storm' ? 0.02 : 0), t, 0.5);
  } catch {}
  if (!WX.rain && WX.kind !== 'fire' && G.state === 'play' && (amb.cricketT -= dt) <= 0) { amb.cricketT = rand(1.5, 4.5); const f = rand(4200, 4800); for (let i = 0; i < 3; i++) tone(f, 0.035, 'sine', 0.004, i * 0.07); }
  if (WX.kind === 'fire' && (amb.crackT -= dt) <= 0) { amb.crackT = rand(0.05, 0.3); noiseBurst(0.025, rand(2000, 4000), 0.05, 'bandpass'); }
}
// ---------------- boss music: a tense drum-and-bass loop while a boss is on the street (?music=0 turns it off) ----------------
const BM = { want: 0, timer: 0, step: 0, next: 0, bus: null };
function voice(f, d, type, v, at, dest, slide) { const a = actx, o = a.createOscillator(), g = a.createGain(); o.type = type; o.frequency.setValueAtTime(f, at); if (slide) o.frequency.exponentialRampToValueAtTime(slide, at + d); g.gain.setValueAtTime(v, at); g.gain.exponentialRampToValueAtTime(0.0001, at + d); o.connect(g).connect(dest); o.start(at); o.stop(at + d + 0.02); }
function hit(d, f, v, type, at, dest) { const a = actx, n = Math.floor(a.sampleRate * d), b = a.createBuffer(1, n, a.sampleRate), x = b.getChannelData(0); for (let i = 0; i < n; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2); const s = a.createBufferSource(), fl = a.createBiquadFilter(), g = a.createGain(); s.buffer = b; fl.type = type; fl.frequency.value = f; g.gain.value = v; s.connect(fl).connect(g).connect(dest); s.start(at); }
const BASS = [55, 0, 55, 65.4, 55, 0, 82.4, 73.4];
function bmTick() {
  const a = actx; if (!a) return;
  BM.bus.gain.setTargetAtTime(BM.want ? 0.8 : 0.0001, a.currentTime, BM.want ? 0.5 : 0.7);
  if (!BM.want && BM.bus.gain.value < 0.003) { clearInterval(BM.timer); BM.timer = 0; return; }
  if (BM.next < a.currentTime) BM.next = a.currentTime + 0.05;
  try {
    while (BM.next < a.currentTime + 0.25) {
      const t = BM.next, s = BM.step % 16, bar = Math.floor(BM.step / 16), up = bar % 4 === 3 ? 1.06 : 1;
      if (s % 4 === 0) voice(130, 0.22, 'sine', 0.3, t, BM.bus, 40);
      if (s === 4 || s === 12) hit(0.14, 1800, 0.12, 'highpass', t, BM.bus);
      if (s % 2 === 1) hit(0.03, 7000, 0.025, 'highpass', t, BM.bus);
      const b = BASS[(s >> 1) % 8]; if (s % 2 === 0 && b) voice(b * up, 0.16, 'sawtooth', 0.06, t, BM.bus);
      if (s === 0) for (const f of [220, 261.6, 311.1]) voice(f * up, 0.5, 'square', 0.012, t, BM.bus);
      BM.next += 0.15; BM.step++;
    }
  } catch {}
}
function bossMusic(on) {
  if (!MUSIC) return;
  if (ST.ok) on = false;   // the boss track plays instead
  if (on && window.HYPE && HYPE.musicState && HYPE.musicState().on) on = false;   // HYPE MODE's music already plays
  BM.want = on ? 1 : 0;
  if (on && !BM.timer) { try { const a = ac(); if (!BM.bus) { BM.bus = a.createGain(); BM.bus.gain.value = 0.0001; BM.bus.connect(master); } BM.step = 0; BM.next = 0; BM.timer = setInterval(bmTick, 50); } catch {} }
}
addEventListener('pointerdown', () => { try { ac().resume(); } catch {} });

// ---------------- soundtrack: real music tracks (made with ACE-Step) that change with what's happening ----------------
// night (two tracks, taking turns), boss (a boss on the street), hype (HYPE MODE) and dawn (the recap). Each loops with a
// crossfade and the next mood fades in. If the tracks can't load, the built-in synth music plays as before.
const ST_ON = MUSIC && CFG.music?.on !== false;
const TRACKS = Object.assign({ night: ['music/night1.mp3', 'music/night2.mp3'], boss: ['music/boss.mp3'], hype: ['music/hype.mp3'], dawn: ['music/dawn.mp3'] }, CFG.music?.tracks || {});
const MOOD_VOL = { night: 0.75, boss: 1, hype: 1, dawn: 1 };
const ST = { ok: false, loading: false, bufs: {}, cur: null, bus: null, last: {} };
function loadTracks() {
  if (ST.loading || !ST_ON) return; ST.loading = true;
  const a = actx;
  ST.bus = a.createGain(); ST.bus.gain.value = CFG.music?.volume ?? 0.45; ST.bus.connect(master);
  for (const [mood, list] of Object.entries(TRACKS)) {
    ST.bufs[mood] = [];
    for (const url of list) fetch(url).then(r => (r.ok ? r.arrayBuffer() : Promise.reject(r.status))).then(b => a.decodeAudioData(b)).then(buf => {
      ST.bufs[mood].push(buf);
      if (mood === 'night' && !ST.ok) { ST.ok = true; window.HYPE_NO_MUSIC = true; }
    }).catch(() => {});
  }
}
function playTrack(mood, fadeIn) {
  const list = ST.bufs[mood]; if (!list || !list.length) return null;
  // take turns between a mood's tracks
  const i = list.length > 1 ? (ST.last[mood] === 0 ? 1 : 0) % list.length : 0; ST.last[mood] = i;
  const a = actx, s = a.createBufferSource(), g = a.createGain(), t = a.currentTime;
  s.buffer = list[i]; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(MOOD_VOL[mood], t + fadeIn);
  s.connect(g).connect(ST.bus); s.start(t);
  return { mood, s, g, end: t + list[i].duration };
}
function stopTrack(tr, fade) {
  if (!tr) return; const t = actx.currentTime;
  try { tr.g.gain.cancelScheduledValues(t); tr.g.gain.setValueAtTime(Math.max(0.0001, tr.g.gain.value), t); tr.g.gain.exponentialRampToValueAtTime(0.0001, t + fade); tr.s.stop(t + fade + 0.05); } catch {}
}
function updateSoundtrack() {
  if (!ST_ON || !actx) return;
  if (!ST.loading) loadTracks();
  if (!ST.ok) return;
  const boss = G.zombies.some(z => z.kind === 'boss' && z.state !== 'dying');
  const mood = G.state === 'dawn' ? 'dawn' : HM() > 1 ? 'hype' : boss ? 'boss' : 'night';
  const t = actx.currentTime, cur = ST.cur;
  if (!cur || cur.mood !== mood) {
    stopTrack(cur, mood === 'dawn' ? 0.8 : 1.6);
    ST.cur = playTrack(mood, mood === 'dawn' ? 0.3 : 1.2) || (ST.bufs.night.length ? playTrack('night', 1.2) : null);
  } else if (mood !== 'dawn' && t > cur.end - 2.5) {
    stopTrack(cur, 2.5); ST.cur = playTrack(mood, 2.5);   // loop: crossfade into the next take
  }
  // the music ducks while the hero speaks in your voice
  ST.bus.gain.setTargetAtTime((CFG.music?.volume ?? 0.45) * (VOICE.src ? 0.4 : 1), t, 0.15);
}

// ---------------- main loop ----------------
const camPos = new THREE.Vector3(0, 20, 40), camLook = new THREE.Vector3(0, 0, 2), lookNow = camLook.clone();
let spawnAcc = 0, last = performance.now();
setWeather(G.night);
const maxZ = () => (smooth.on ? Math.min(30, CFG.maxZombies) : CFG.maxZombies);
function step(dt) {
  G.stateT += dt; hurtCd -= dt; G.streakT += dt;
  if (G.state === 'play') {
    G.nightT += dt;
    G.hp = Math.min(maxHp(), G.hp + stats().regen * dt);
    if (G.mod === 'nades' && (G.modT += dt) >= 20) { G.modT = 0; apply('grenade', CROWD, true); }
    if (G.mod === 'boss' && !G.modBoss && G.nightT > CFG.nightSeconds / 2) { G.modBoss = true; sendZombie('boss', CROWD); }
    if (GOAL_ON && G.goal.n >= G.goal.need) goalReached();
    // release queued zombies a few at a time so a tap storm becomes a stream down the street
    spawnAcc += dt * (8 + G.queue.length * 0.2);
    while (spawnAcc >= 1 && G.queue.length && G.zombies.filter(z => z.state !== 'dying').length < maxZ()) { spawnAcc -= 1; spawnZombie(G.queue.shift()); }
    spawnAcc = Math.min(spawnAcc, 3);
    if (G.nightT >= CFG.nightSeconds) {
      G.state = 'dawn'; G.stateT = 0; G.wins++; G.intro = null;
      banner('🌅 NIGHT SURVIVED!', `+1 win · ${G.wins} total · night ${G.night + 1} will be tougher`, '#4ade80', 4);
      sfx.win(); window.HYPE && HYPE.celebrate(); hostSay('dawn', {}, 'dance', true);
      for (const z of G.zombies) if (z.state !== 'dying') { z.state = 'dying'; z.dieT = 0; z.t.element.classList.add('dead'); }
    }
    // quiet street: nothing from the LIVE for a while, so an unnamed horde keeps coming (it never gets on a leaderboard,
    // only does half damage and holds back while the barricade is under half); it stops the moment a viewer does anything
    if (IDLE_AFTER > 0) {
      G.quietT += dt;
      if (!G.idle && G.quietT > IDLE_AFTER) quietStreet(true);
      if (G.idle && G.hp > maxHp() * 0.5 && G.queue.length < 10 && (G.idleAcc += dt * (CFG.idleRate ?? 0.7)) >= 4) {
        const n = Math.floor(G.idleAcc); G.idleAcc -= n;
        sendZombie(Math.random() < 0.12 ? pick(['runner', 'crawler', 'brute']) : 'walker', HORDE, Math.random() < 0.12 ? 1 : n);
      }
    }
    // zombies groan, louder the closer they get to the barricade
    if (Math.random() < dt * Math.min(1.5, G.zombies.length * 0.03) && groans < 3) {
      const alive = G.zombies.filter(z => z.state !== 'dying');
      if (alive.length) { const z = alive.reduce((a, b) => (Math.random() < 0.5 ? a : b.r.g.position.z > a.r.g.position.z ? b : a)); groans++; sfx.groan(z); setTimeout(() => groans--, 900); }
    }
  } else if (G.state === 'overrun' && G.stateT > 4) {
    G.state = 'play'; G.hp = maxHp(); G.nightT = 0; G.ns = nightStats();
    banner(`🌙 NIGHT ${G.night}`, 'Try again: hold the barricade!', '#a78bfa', 2.5);
  } else if (G.state === 'downed') {
    renderRevive();
    if (G.stateT > RV.seconds) { G.rv = null; $('revive').classList.remove('on'); overrun(); }
  } else if (G.state === 'dawn') {
    const D = recapSecs();
    if (G.stateT > 1.4 && !G.recapOn && G.stateT < D - 0.5) showRecap(true);
    if (G.recapOn) $('recap').querySelector('.rn').textContent = `Night ${G.night + 1} starts in ${Math.max(1, Math.ceil(D - G.stateT))}…`;
    if (G.stateT > D) {
      hideRecap(); const tw = closeVote(); G.state = 'play'; G.night++; G.nightT = 0; G.hp = maxHp(); G.ns = nightStats(); setWeather(G.night);
      banner(`🌙 NIGHT ${G.night}`, tw || `${WEATHER[WX.kind]} · zombies ${Math.round(CFG.nightGrowth * (G.night - 1) * 100)}% tougher and faster`, '#a78bfa', tw ? 3.6 : 2.8);
    }
  }
  G.zombies = G.zombies.filter(z => {
    const keep = updateZombie(z, dt);
    if (!keep) { z.t.element.remove(); z.r.g.remove(z.t); scene.remove(z.r.g); for (const m of z.mats) m.dispose(); }
    return keep;
  });
  updateShooting(dt);
  updateFx(dt);
  updateNums(dt);
  updatePlanks(dt);
  updateLimbs(dt);
  if (lastStand() && !G.lsOn) { G.lsOn = true; banner('🔥 LAST STAND!', 'The barricade is breaking · the hero fires faster', '#fb923c', 2.2); hostSay('help', {}, 'scared', true); }
  else if (G.lsOn && G.hp > maxHp() * 0.5) G.lsOn = false;
  const h = hero.r; h.body.position.y = Math.sin(performance.now() / 400) * 0.02; h.legL.rotation.x = 0.15; h.legR.rotation.x = -0.25;
}
function frame(now) {
  const raw = (now - last) / 1000, rdt = Math.min(0.05, raw); last = now;
  watchFps(Math.min(0.5, raw));   // the real frame time, so a very slow PC is spotted quickly
  // slow motion when a boss falls, easing back to full speed
  let ts = 1;
  if (G.slowT > 0) { G.slowT -= rdt; ts = G.slowT > 0.6 ? 0.22 : 0.22 + 0.78 * (1 - Math.max(0, G.slowT) / 0.6); }
  step(rdt * ts);
  updateParticles(rdt * ts);
  const HL = window.HYPE ? HYPE.level() : 0, t = now / 1000;
  updateWeather(rdt * ts, t, G.zombies.some(z => z.kind === 'boss' && z.state !== 'dying'), HL);
  updateSound(rdt); updateSoundtrack();
  // the camera leans in on a falling boss and swoops to a new one, then settles back (it only shakes with &shake=1)
  const slow = G.slowT > 0, fov = slow ? 44 : 52;
  if (Math.abs(camera.fov - fov) > 0.01) { camera.fov += (fov - camera.fov) * Math.min(1, rdt * 4); camera.updateProjectionMatrix(); }
  lookNow.lerp(slow ? tmpP.copy(camLook).lerp(G.slowFocus, 0.4) : camLook, Math.min(1, rdt * 4));
  const ik = introK(rdt);
  camera.position.copy(camPos).lerp(introPos, ik); camera.lookAt(tmpV.copy(lookNow).lerp(introLook, ik));
  if (shakeK > 0) { camera.position.x += rand(-1, 1) * shakeK * 0.3; camera.position.y += rand(-1, 1) * shakeK * 0.3; shakeK = Math.max(0, shakeK - rdt * 2.5); }
  updateHud(rdt);
  if (smooth.on) renderer.render(scene, camera); else composer.render(rdt);
  labels.render(scene, camera);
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
  vote: () => simSend({ type: 'comment', text: String(1 + Math.floor(Math.random() * 3)) }),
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
const advance = (secs, dt = 0.05) => { for (let t = 0; t < secs; t += dt) { step(dt); updateParticles(dt); } };
window.zombieParty = { handle, state: G, sim: SIM, apply, advance, hurt, checkRecords, stats, xpNeed, camera, camPos, camLook, spawnZombie, sendZombie, records: () => REC, smooth, goSmooth, saveRun, simUsers,
  weather: WX, setWeather, lightning, showRecap, hideRecap, planks, heroLook, flashAmount: FLASH, music: () => ({ ok: ST.ok, mood: ST.cur && ST.cur.mood, loaded: Object.fromEntries(Object.entries(ST.bufs).map(([k, v]) => [k, v.length])) }), voiceState: () => ({ playing: !!VOICE.src, level: +VOICE.level.toFixed(2), mouth: !!VOICE.mouth && VOICE.mouth.visible }), MODS, openVote, closeVote, downed, revive, goalReached, bossMusicState: () => ({ want: BM.want, on: !!BM.timer }), host: HOST, hostSay };
// the hype layer's full-screen MEGA GIFT moment also says what the gift does in this game
if (window.HYPE) HYPE.describe = ev => { const per = Math.max(1, Math.round((ev.diamonds || 1) / (ev.count || 1))), fx = FX[giftEffect(ev.gift, per)]; return fx && { text: `${fx.icon} ${fx.label.toUpperCase()}`, good: fx.good }; };
