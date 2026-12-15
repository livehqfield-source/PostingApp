// Snow Day Stadium LIVE: a TikTok LIVE game where the chat clears a snowed-in football pitch before kick-off.
// The pitch holds a real snow layer (a height grid) that units dig through: the groundskeeper's snowblower
// (driven by likes), shovel helpers (comments, roses), snowblower helpers, plow trucks and heat waves.
// Saboteurs pile snow back on: snowballs, snow clouds, blizzards, giant snowmen and avalanches.
// 3D models: Sculta (models/snow-day/*.sculta) and Rootcause (pine trees); textures: hypbr. See THIRD_PARTY.md.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

const CFG = window.SNOW_DAY_CONFIG, FX = window.SNOW_DAY_EFFECTS;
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
scene.environmentIntensity = 0.4;
{ const c = document.createElement('canvas'); c.width = 4; c.height = 512; const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#0d1b3d'); g.addColorStop(0.45, '#35508f'); g.addColorStop(0.75, '#9fb4dc'); g.addColorStop(1, '#f3c6b5');
  x.fillStyle = g; x.fillRect(0, 0, 4, 512); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; scene.background = t; }
scene.fog = new THREE.Fog(0x9fb4dc, 70, 190);
const camera = new THREE.PerspectiveCamera(38, 1080 / 1920, 1, 600);
const hemi = new THREE.HemisphereLight(0xb8d0ff, 0x3a4560, 0.95); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff4e6, 2.6);
sun.position.set(-42, 26, 12); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -32, right: 32, top: 32, bottom: -32, near: 5, far: 130 });
sun.shadow.bias = -0.0005;
scene.add(sun);

// ---------------- assets ----------------
const loader = new GLTFLoader(), tl = new THREE.TextureLoader();
const NAMES = ['keeper_body', 'keeper_leg', 'keeper_arm', 'snowblower', 'shovel', 'plow', 'snowman', 'goal', 'stand', 'floodlight', 'cloud', 'pine'];
const M = {};
await Promise.all(NAMES.map(n => loader.loadAsync(`models/${n}.glb`).then(g => { M[n] = g.scene; })));
const shadowy = o => { o.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } }); return o; };
const clone = n => shadowy(M[n].clone(true));
function tex(name, map, repeat, srgb) {
  const t = tl.load(`textures/${name}/${map}.webp`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function pbr(name, repeat, extra = {}) {
  const orm = tex(name, 'orm', repeat);
  return new THREE.MeshStandardMaterial({ map: tex(name, 'albedo_delit', repeat, true), normalMap: tex(name, 'normal', repeat), roughnessMap: orm, aoMap: orm, ...extra });
}

// ---------------- stadium ----------------
const W = 28, L = 46;                                   // pitch size (m)
const grassMat = pbr('green_lawn_grass', 1, { color: 0xd8f0c8 });
grassMat.map.repeat.set((W + 6) / 3, (L + 6) / 3); grassMat.normalMap.repeat.copy(grassMat.map.repeat); grassMat.roughnessMap.repeat.copy(grassMat.map.repeat);
const grass = new THREE.Mesh(new THREE.PlaneGeometry(W + 6, L + 6), grassMat);
grass.rotation.x = -Math.PI / 2; grass.receiveShadow = true; scene.add(grass);
{ // pitch lines + mowing stripes on a transparent overlay
  const s = 24, c = document.createElement('canvas'); c.width = (W + 6) * s; c.height = (L + 6) * s;
  const x = c.getContext('2d'), X = v => (v + (W + 6) / 2) * s, Z = v => (v + (L + 6) / 2) * s;
  for (let i = 0; i < 12; i++) if (i % 2) { x.fillStyle = 'rgba(255,255,255,0.07)'; x.fillRect(X(-W / 2), Z(-L / 2 + i * L / 12), W * s, L / 12 * s); }
  x.strokeStyle = 'rgba(255,255,255,0.92)'; x.lineWidth = 0.12 * s;
  x.strokeRect(X(-W / 2), Z(-L / 2), W * s, L * s);
  x.beginPath(); x.moveTo(X(-W / 2), Z(0)); x.lineTo(X(W / 2), Z(0)); x.stroke();
  x.beginPath(); x.arc(X(0), Z(0), 3.8 * s, 0, 7); x.stroke();
  for (const e of [-1, 1]) {
    x.strokeRect(X(-8.5), e < 0 ? Z(-L / 2) : Z(L / 2 - 7), 17 * s, 7 * s);
    x.strokeRect(X(-3.9), e < 0 ? Z(-L / 2) : Z(L / 2 - 2.4), 7.8 * s, 2.4 * s);
    x.fillStyle = '#fff'; x.beginPath(); x.arc(X(0), Z(e * (L / 2 - 4.8)), 0.15 * s, 0, 7); x.fill();
  }
  x.beginPath(); x.arc(X(0), Z(0), 0.15 * s, 0, 7); x.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const lines = new THREE.Mesh(new THREE.PlaneGeometry(W + 6, L + 6), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.9, depthWrite: false }));
  lines.rotation.x = -Math.PI / 2; lines.position.y = 0.01; lines.receiveShadow = true; scene.add(lines);
}
{ // concrete surround and snowy land outside the stadium
  const conc = pbr('smooth_architectural_concrete', 12, { color: 0xb8bcc8 });
  const ring = new THREE.Mesh(new THREE.PlaneGeometry(W + 20, L + 22), conc); ring.rotation.x = -Math.PI / 2; ring.position.y = -0.02; ring.receiveShadow = true; scene.add(ring);
  const snowLand = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), pbr('fresh_snow_ground', 120));
  snowLand.rotation.x = -Math.PI / 2; snowLand.position.y = -0.05; snowLand.receiveShadow = true; scene.add(snowLand);
}
for (const e of [-1, 1]) { const g = clone('goal'); g.scale.setScalar(0.62); g.position.z = e * (L / 2 + 0.05); g.rotation.y = e < 0 ? 0 : Math.PI; scene.add(g); }
// grandstands (Sculta) with an instanced crowd
const crowdMeshes = [];
function stand(x, z, rotY, scaleX) {
  const s = clone('stand'); s.position.set(x, 0, z); s.rotation.y = rotY; s.scale.x = scaleX; scene.add(s);
  const n = 8 * 52, geo = new THREE.BoxGeometry(0.42, 0.62, 0.32), mat = new THREE.MeshStandardMaterial({ roughness: 0.8 });
  const im = new THREE.InstancedMesh(geo, mat, n); const m = new THREE.Matrix4(), base = [];
  const cols = [0xef4444, 0x3b82f6, 0xfacc15, 0xffffff, 0x22c55e, 0x1e293b, 0xf97316, 0xa855f7];
  let k = 0;
  for (let t = 0; t < 8; t++) for (let i = 0; i < 52; i++) {
    if (Math.random() < 0.18) continue;
    const p = new THREE.Vector3((-14.5 + i * 0.56) / 1, 1.05 + 0.6 * t, 0.5 + 1.2 * t);
    base.push({ p, ph: Math.random() * 6 }); m.makeTranslation(p.x, p.y, p.z); im.setMatrixAt(k, m); im.setColorAt(k, new THREE.Color(pick(cols))); k++;
  }
  im.count = k; im.castShadow = true; s.add(im); crowdMeshes.push({ im, base });
}
stand(-W / 2 - 4.2, 0, -Math.PI / 2, 1.75); stand(W / 2 + 4.2, 0, Math.PI / 2, 1.75); stand(0, -L / 2 - 4.5, Math.PI, 1.15);
for (const [x, z] of [[-24, -33], [24, -33], [-24, 30], [24, 30]]) {
  const f = clone('floodlight'); f.position.set(x, 0, z); f.rotation.y = Math.atan2(x, z); scene.add(f);
}
{ // Rootcause pine forest around the stadium (instanced; the tree's skin is not needed for a still tree)
  let src = null; M.pine.updateMatrixWorld(true);
  M.pine.traverse(o => { if (o.isMesh && !src) src = o; });
  const parts = []; M.pine.traverse(o => { if (o.isMesh) parts.push(o); });
  const spots = [];
  for (let i = 0; i < 70; i++) {
    const a = rand(0, Math.PI * 2), r = rand(46, 95);
    const x = Math.cos(a) * r * 0.85, z = Math.sin(a) * r - 10;
    if (z > 25 && Math.abs(x) < 30) continue;                 // keep the camera's side open
    spots.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand(0, 6)), new THREE.Vector3().setScalar(rand(0.9, 1.6))));
  }
  for (const p of parts) {
    const im = new THREE.InstancedMesh(p.geometry, p.material, spots.length);
    spots.forEach((s, i) => im.setMatrixAt(i, s.clone().multiply(p.matrixWorld)));
    im.castShadow = false; scene.add(im);
    if (/needle|leaf|leaves/i.test(p.material.name || '')) p.material.color.multiplyScalar(0.85);
  }
}

// ---------------- the snow layer ----------------
const CELL = 0.2, NX = Math.round(W / CELL) + 1, NZ = Math.round(L / CELL) + 1, N = NX * NZ;
const D = new Float32Array(N);                      // snow depth per grid point (1.0 = a fresh storm)
const KG = CFG.startKg / N;                         // kg per unit of depth per point
const snowGeo = new THREE.BufferGeometry();
const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), uv = new Float32Array(N * 2);
for (let iz = 0; iz < NZ; iz++) for (let ix = 0; ix < NX; ix++) {
  const i = iz * NX + ix; pos[i * 3] = -W / 2 + ix * CELL; pos[i * 3 + 2] = -L / 2 + iz * CELL;
  uv[i * 2] = pos[i * 3] / 2.5; uv[i * 2 + 1] = pos[i * 3 + 2] / 2.5;
}
const idx = new Uint32Array((NX - 1) * (NZ - 1) * 6); let q = 0;
for (let iz = 0; iz < NZ - 1; iz++) for (let ix = 0; ix < NX - 1; ix++) {
  const a = iz * NX + ix, b = a + 1, c = a + NX, d = c + 1; idx.set([a, c, b, b, c, d], q); q += 6;
}
snowGeo.setIndex(new THREE.BufferAttribute(idx, 1));
snowGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
snowGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
snowGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
const snowMat = pbr('fresh_snow_ground', 1, { vertexColors: true, color: 0xffffff, normalScale: new THREE.Vector2(0.6, 0.6) });
const snowMesh = new THREE.Mesh(snowGeo, snowMat); snowMesh.receiveShadow = true; snowMesh.castShadow = false; scene.add(snowMesh);
let snowDirty = true;
const H = d => (d > 0.02 ? 0.05 + d * 0.6 : -0.16);
function rebuildSnow() {
  for (let iz = 0; iz < NZ; iz++) for (let ix = 0; ix < NX; ix++) {
    const i = iz * NX + ix, edge = ix === 0 || iz === 0 || ix === NX - 1 || iz === NZ - 1;
    const d = D[i]; pos[i * 3 + 1] = edge ? Math.min(H(d), 0.02) : H(d);
    const t = clamp(d / 0.3, 0, 1);                  // thin snow shows a bit of grass through
    col[i * 3] = 0.7 + 0.3 * t; col[i * 3 + 1] = 0.82 + 0.18 * t; col[i * 3 + 2] = 0.74 + 0.26 * t;
  }
  snowGeo.attributes.position.needsUpdate = true; snowGeo.attributes.color.needsUpdate = true;
  snowGeo.computeVertexNormals(); snowGeo.computeBoundingSphere();
}
const gi = (x, z) => [Math.round((x + W / 2) / CELL), Math.round((z + L / 2) / CELL)];
function depthAt(x, z) { const [ix, iz] = gi(x, z); if (ix < 0 || iz < 0 || ix >= NX || iz >= NZ) return 0; return D[iz * NX + ix]; }
const heightAt = (x, z) => Math.max(0, H(depthAt(x, z)));
// remove snow in a circle; rate = depth removed per second at the centre. Returns kg removed.
function clearSnow(x, z, r, rate, dt) {
  const [cx, cz] = gi(x, z), R = Math.ceil(r / CELL); let got = 0;
  for (let iz = Math.max(0, cz - R); iz <= Math.min(NZ - 1, cz + R); iz++) for (let ix = Math.max(0, cx - R); ix <= Math.min(NX - 1, cx + R); ix++) {
    const dx = (ix - cx) * CELL, dz = (iz - cz) * CELL, dd = Math.sqrt(dx * dx + dz * dz); if (dd > r) continue;
    const i = iz * NX + ix; if (D[i] <= 0) continue;
    let take = Math.min(D[i], rate * dt * (1 - 0.5 * dd / r)); if (D[i] - take < 0.04) take = D[i];
    D[i] -= take; got += take;
  }
  if (got) snowDirty = true;
  return got * KG;
}
// add snow in a circle (amount = depth added at the centre per call). Returns kg added.
function addSnow(x, z, r, amount) {
  const [cx, cz] = gi(x, z), R = Math.ceil(r / CELL); let got = 0;
  for (let iz = Math.max(0, cz - R); iz <= Math.min(NZ - 1, cz + R); iz++) for (let ix = Math.max(0, cx - R); ix <= Math.min(NX - 1, cx + R); ix++) {
    const dx = (ix - cx) * CELL, dz = (iz - cz) * CELL, dd = Math.sqrt(dx * dx + dz * dz); if (dd > r) continue;
    const i = iz * NX + ix, k = Math.cos(dd / r * Math.PI / 2), before = D[i];
    D[i] = Math.min(2.6, D[i] + amount * k); got += D[i] - before;
  }
  if (got) snowDirty = true;
  return got * KG;
}
const noise = (x, z, s) => 0.5 + 0.25 * Math.sin(x * 0.37 + s) * Math.cos(z * 0.29 - s) + 0.25 * Math.sin(x * 0.11 + z * 0.13 + s * 2);
function totalKg() { let s = 0; for (let i = 0; i < N; i++) s += D[i]; return s * KG; }

// ---------------- particles (snow spray, flakes, confetti) ----------------
const flake = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d');
  const g = x.createRadialGradient(16, 16, 0, 16, 16, 16); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.5, 'rgba(255,255,255,.8)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c); })();
const PMAX = 6000;
const pPos = new Float32Array(PMAX * 3).fill(-999), pCol = new Float32Array(PMAX * 3).fill(1), pVel = new Float32Array(PMAX * 3), pLife = new Float32Array(PMAX), pGrav = new Float32Array(PMAX);
const pGeo = new THREE.BufferGeometry();
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3)); pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
const pts = new THREE.Points(pGeo, new THREE.PointsMaterial({ size: 0.32, map: flake, vertexColors: true, transparent: true, depthWrite: false }));
pts.frustumCulled = false; scene.add(pts);
let pNext = 0;
function emit(x, y, z, vx, vy, vz, life, color = 0xffffff, grav = 9) {
  const i = pNext; pNext = (pNext + 1) % PMAX;
  pPos[i * 3] = x; pPos[i * 3 + 1] = y; pPos[i * 3 + 2] = z; pVel[i * 3] = vx; pVel[i * 3 + 1] = vy; pVel[i * 3 + 2] = vz;
  pLife[i] = life; pGrav[i] = grav; const c = new THREE.Color(color); pCol[i * 3] = c.r; pCol[i * 3 + 1] = c.g; pCol[i * 3 + 2] = c.b;
}
function updateParticles(dt) {
  for (let i = 0; i < PMAX; i++) {
    if (pLife[i] <= 0) continue;
    pLife[i] -= dt; if (pLife[i] <= 0) { pPos[i * 3 + 1] = -999; continue; }
    pVel[i * 3 + 1] -= pGrav[i] * dt;
    pPos[i * 3] += pVel[i * 3] * dt; pPos[i * 3 + 1] += pVel[i * 3 + 1] * dt; pPos[i * 3 + 2] += pVel[i * 3 + 2] * dt;
  }
  pGeo.attributes.position.needsUpdate = true; pGeo.attributes.color.needsUpdate = true;
}
// ambient snowfall
const FL = 2200, fPos = new Float32Array(FL * 3);
for (let i = 0; i < FL; i++) { fPos[i * 3] = rand(-40, 40); fPos[i * 3 + 1] = rand(0, 35); fPos[i * 3 + 2] = rand(-50, 40); }
const fGeo = new THREE.BufferGeometry(); fGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
const flakes = new THREE.Points(fGeo, new THREE.PointsMaterial({ size: 0.22, map: flake, transparent: true, opacity: 0.8, depthWrite: false }));
flakes.frustumCulled = false; scene.add(flakes);

// ---------------- people & vehicles ----------------
function tint(obj, name, color) {
  obj.traverse(m => { if (m.isMesh && m.material && m.material.name === name) { m.material = m.material.clone(); m.material.color.set(color); } });
}
function person(coat, hat) {
  const g = new THREE.Group(), body = clone('keeper_body'); g.add(body);
  const limb = (n, x, y) => { const p = new THREE.Group(); p.position.set(x, y, 0); p.add(clone(n)); g.add(p); return p; };
  const rig = { g, body, legL: limb('keeper_leg', -0.12, 0.88), legR: limb('keeper_leg', 0.12, 0.88), armL: limb('keeper_arm', -0.32, 1.45), armR: limb('keeper_arm', 0.32, 1.45), phase: Math.random() * 6 };
  if (coat) tint(g, 'coat', coat);
  if (hat) tint(g, 'beanie', hat);
  return rig;
}
function walk(rig, moved, arms = null) {
  rig.phase += moved * 3.2;
  const s = moved > 0.0001 ? Math.sin(rig.phase) * 0.7 : 0;
  rig.legL.rotation.x = s; rig.legR.rotation.x = -s;
  if (arms === null) { rig.armL.rotation.x = -s * 0.8; rig.armR.rotation.x = s * 0.8; }
  else { rig.armL.rotation.x = rig.armR.rotation.x = arms; }
  rig.body.position.y = Math.abs(s) * 0.05;
}
function tag(obj, text, cls, y = 2.45) {
  const el = document.createElement('div'); el.className = 'tag ' + (cls || ''); el.textContent = text;
  const o = new CSS2DObject(el); o.position.set(0, y, 0); obj.add(o); return o;
}
const headingTo = (dx, dz) => Math.atan2(-dx, -dz);
function turn(obj, target, dt, k = 6) {
  let d = target - obj.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); obj.rotation.y += d * Math.min(1, dt * k);
}
const COATS = [0xef4444, 0x3b82f6, 0x22c55e, 0xa855f7, 0xf59e0b, 0x14b8a6, 0xec4899, 0x64748b];

// ---------------- game state ----------------
const G = {
  storm: 1, matches: 0, state: 'play', stateT: 0, stormStart: performance.now(),
  likeBoost: 0, likers: new Map(), helpers: new Map(), saboteurs: new Map(),
  units: [], fx: [], shown: 0, connected: false, username: null, mode: 'offline',
  blizzardT: 0, heatT: 0, heatUser: null,
};
function credit(map, u, kg) { if (!u || kg <= 0) return; const e = map.get(u.id) || { name: u.name, avatar: u.avatar, kg: 0 }; e.kg += kg; e.name = u.name || e.name; e.avatar = u.avatar || e.avatar; map.set(u.id, e); }
function fillSnow(depth, rnd = 0.3) {
  const s = Math.random() * 10;
  for (let iz = 0; iz < NZ; iz++) for (let ix = 0; ix < NX; ix++) D[iz * NX + ix] = depth * (1 - rnd / 2 + rnd * noise(ix * CELL, iz * CELL, s));
  snowDirty = true;
}
fillSnow(1);

// ---- groundskeeper: pushes a snowblower up and down the pitch in lanes (the satisfying stripes) ----
const keeper = (() => {
  const rig = person(null, null); const blower = clone('snowblower'); blower.position.set(0, 0, -1.15); rig.g.add(blower);
  rig.g.position.set(-W / 2 + 0.8, 0, L / 2 - 1.6); scene.add(rig.g);
  const t = tag(rig.g, '👷 Groundskeeper', 'keeper');
  return { rig, blower, t, lane: 0, dir: -1, dazed: 0, laneStep: 1 };
})();
const LANES = []; { const a = -W / 2 + 0.55, n = Math.ceil((W - 1.1) / 1.35); for (let i = 0; i <= n; i++) LANES.push(a + i * (W - 1.1) / n); }   // evenly spread, touchline to touchline
function keeperSpeed() { return keeper.dazed > 0 || G.state !== 'play' ? 0 : CFG.keeperSpeed + G.likeBoost; }
function updateKeeper(dt) {
  const k = keeper, g = k.rig.g;
  k.dazed = Math.max(0, k.dazed - dt);
  k.t.element.textContent = k.dazed > 0 ? '😵 Groundskeeper' : '👷 Groundskeeper';
  const lx = LANES[k.lane], endZ = k.dir < 0 ? -L / 2 + 1.75 : L / 2 - 1.75;
  let sp = keeperSpeed();
  const fwd = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), g.rotation.y);
  const front = g.position.clone().addScaledVector(fwd, 1.75);
  if (sp > 0) {   // race through lanes that are already clear
    let ahead = 0; for (let s = 0; s <= 4; s += 1) for (const ox of [-0.5, 0, 0.5]) ahead = Math.max(ahead, depthAt(front.x + ox, front.z + k.dir * s));
    if (ahead < 0.05) sp *= 5;
  }
  let moved = 0;
  if (Math.abs(g.position.x - lx) > 0.05) {         // changing lane at the end of the pitch
    const dx = lx - g.position.x, st = Math.min(Math.abs(dx), sp * dt);
    g.position.x += Math.sign(dx) * st; moved = st; turn(g, headingTo(Math.sign(dx), k.dir * 0.4), dt);
  } else {
    g.position.x = lx;
    const dz = endZ - g.position.z, st = Math.min(Math.abs(dz), sp * dt);
    g.position.z += Math.sign(dz) * st; moved = st; turn(g, headingTo(0, k.dir), dt);
    if (Math.abs(dz) < 0.02) {
      k.dir = -k.dir; k.lane += k.laneStep;
      if (k.lane >= LANES.length || k.lane < 0) { k.laneStep = -k.laneStep; k.lane += k.laneStep; }   // redo the edge lane the other way, so every lane gets driven both ways (no uncleared strips at the ends)
    }
  }
  g.position.y = 0;
  walk(k.rig, moved, 0.95);
  if (sp > 0 && G.state === 'play') {
    const kg = clearSnow(front.x, front.z, 0.72, 4, dt);
    shareKeeperCredit(kg);
    if (kg > 0) blowerSpray(k.blower, 3);
  }
}
function blowerSpray(blower, n) {
  const p = new THREE.Vector3(0.4, 1.15, -0.45); blower.localToWorld(p);
  const side = new THREE.Vector3(1, 0.9, -0.3).applyQuaternion(blower.getWorldQuaternion(new THREE.Quaternion()));
  for (let i = 0; i < n; i++) emit(p.x, p.y, p.z, side.x * rand(4, 7) + rand(-1, 1), side.y * rand(4, 7), side.z * rand(4, 7) + rand(-1, 1), rand(0.6, 1.1));
}
function shareKeeperCredit(kg) {
  if (kg <= 0 || G.likeBoost <= 0) return;
  const crowdShare = kg * G.likeBoost / (CFG.keeperSpeed + G.likeBoost);
  let tot = 0; for (const e of G.likers.values()) tot += e.heat;
  if (tot <= 0) return;
  for (const e of G.likers.values()) credit(G.helpers, e.u, crowdShare * e.heat / tot);
}

// ---- helpers & saboteur effects ----
function bestSpot(x, z, r, samples = 24) {
  let best = null, bs = -1;
  for (let i = 0; i < samples; i++) {
    const a = Math.random() * 6.283, d = r ? Math.sqrt(Math.random()) * r : 0;
    const sx = r ? clamp(x + Math.cos(a) * d, -W / 2 + 0.5, W / 2 - 0.5) : rand(-W / 2 + 0.5, W / 2 - 0.5);
    const sz = r ? clamp(z + Math.sin(a) * d, -L / 2 + 0.5, L / 2 - 0.5) : rand(-L / 2 + 0.5, L / 2 - 0.5);
    const s = depthAt(sx, sz) - (r ? 0 : Math.hypot(sx - x, sz - z) * 0.01);
    if (s > bs) { bs = s; best = { x: sx, z: sz }; }
  }
  return bs > 0.05 ? best : null;
}
function spawnFan(u, life, coat, cap = CFG.maxShovelFans) {
  const existing = G.units.find(v => v.kind === 'fan' && v.u.id === u.id && !v.leaving);
  if (existing) { existing.life = Math.max(existing.life, life); return existing; }
  if (G.units.filter(v => v.kind === 'fan').length >= cap) return null;
  const rig = person(coat || pick(COATS), pick(COATS));
  const sh = new THREE.Group(); sh.position.set(0.2, 1.12, -0.42); sh.add(clone('shovel')); rig.g.add(sh);
  const side = Math.random() < 0.5 ? -1 : 1;
  rig.g.position.set(side * (W / 2 + 1), 0, rand(-L / 2 + 3, L / 2 - 3)); scene.add(rig.g);
  const t = tag(rig.g, '🧑‍🔧 ' + u.name, '');
  const f = { kind: 'fan', u, rig, sh, t, life, target: null, dig: 0, leaving: false, exitX: side * (W / 2 + 2) };
  G.units.push(f); return f;
}
function updateFan(f, dt) {
  const g = f.rig.g; f.life -= dt;
  if (f.life <= 0 && !f.leaving) { f.leaving = true; f.target = { x: f.exitX, z: g.position.z }; }
  let moved = 0;
  if (!f.target || (!f.leaving && f.dig <= 0 && depthAt(f.target.x, f.target.z) < 0.05)) f.target = bestSpot(g.position.x, g.position.z, 6) || bestSpot(g.position.x, g.position.z, 0);
  if (f.target) {
    const dx = f.target.x - g.position.x, dz = f.target.z - g.position.z, d = Math.hypot(dx, dz);
    if (d > 0.9 || f.leaving) {
      const st = Math.min(d, 1.8 * dt); g.position.x += dx / d * st || 0; g.position.z += dz / d * st || 0; moved = st; turn(g, headingTo(dx, dz), dt);
      f.dig = 0; if (f.leaving && d < 0.3) return false;
    } else {
      f.dig += dt;
      const fp = g.position.clone().add(new THREE.Vector3(0, 0, -0.9).applyAxisAngle(new THREE.Vector3(0, 1, 0), g.rotation.y));
      const kg = clearSnow(fp.x, fp.z, 0.6, 1.1, dt); credit(G.helpers, f.u, kg);
      if (kg > 0 && Math.random() < 0.5) emit(fp.x, 0.6, fp.z, rand(-1.5, 1.5), rand(3, 5), rand(-1.5, 1.5), 0.7);
      if (f.dig > 2.5 || depthAt(fp.x, fp.z) < 0.05) { f.target = null; f.dig = 0; }
    }
  } else if (!f.leaving) { f.life = Math.min(f.life, 0.01); }
  g.position.y = heightAt(g.position.x, g.position.z) * 0.6;
  walk(f.rig, moved, 0.75);
  f.sh.rotation.x = f.dig > 0 ? 0.35 + Math.sin(f.dig * 7) * 0.35 : 0.2;
  return true;
}
function spawnBlower(u) {
  const rig = person(pick(COATS), pick(COATS)); const blower = clone('snowblower'); blower.position.set(0, 0, -1.15); rig.g.add(blower);
  rig.g.position.set(rand(-W / 2 + 2, W / 2 - 2), 0, L / 2 + 2); scene.add(rig.g);
  G.units.push({ kind: 'blower', u, rig, blower, t: tag(rig.g, '❄️ ' + u.name, ''), life: 35, target: null, leaving: false });
}
function updateBlower(b, dt) {
  const g = b.rig.g; b.life -= dt;
  if (b.life <= 0 && !b.leaving) { b.leaving = true; b.target = { x: g.position.x, z: L / 2 + 3 }; }
  if (!b.leaving && (!b.target || depthAt(b.target.x, b.target.z) < 0.05 || Math.hypot(b.target.x - g.position.x, b.target.z - g.position.z) < 0.5)) b.target = bestSpot(g.position.x, g.position.z, 8) || bestSpot(g.position.x, g.position.z, 0);
  let moved = 0;
  if (b.target) {
    const dx = b.target.x - g.position.x, dz = b.target.z - g.position.z, d = Math.hypot(dx, dz) || 1;
    const st = Math.min(d, 2.2 * dt); g.position.x += dx / d * st; g.position.z += dz / d * st; moved = st; turn(g, headingTo(dx, dz), dt, 3);
    if (b.leaving && d < 0.3) return false;
  }
  walk(b.rig, moved, 0.95);
  const fp = g.position.clone().add(new THREE.Vector3(0, 0, -1.75).applyAxisAngle(new THREE.Vector3(0, 1, 0), g.rotation.y));
  if (!b.leaving) { const kg = clearSnow(fp.x, fp.z, 0.72, 4, dt); credit(G.helpers, b.u, kg); if (kg > 0) blowerSpray(b.blower, 2); }
  return true;
}
function spawnPlow(u, x, delay = 0, lead = true) {
  const g = clone('plow'); g.position.set(x, 0, L / 2 + 9 + delay * 7); scene.add(g);
  G.units.push({ kind: 'plow', u, g, t: lead ? tag(g, '🚜 ' + u.name, '', 3.2) : null, x });
  sfx.horn();
}
function updatePlow(p, dt) {
  p.g.position.z -= 7.5 * dt;
  const z = p.g.position.z - 1.9;
  if (z < L / 2 && z > -L / 2) {
    const kg = clearSnow(p.x, z, 1.35, 30, dt); credit(G.helpers, p.u, kg);
    if (kg > 0) for (let i = 0; i < 6; i++) { const s = Math.random() < 0.5 ? -1 : 1; emit(p.x + s * 1.3, 0.6, z, s * rand(2, 5), rand(2, 4), rand(-1, 1), rand(0.5, 0.9)); }
  }
  return p.g.position.z > -L / 2 - 12;
}
function bestColumn(exclude = []) {
  let best = 0, bs = -1;
  for (let x = -W / 2 + 1.4; x <= W / 2 - 1.4; x += 0.7) {
    if (exclude.some(e => Math.abs(e - x) < 2.7)) continue;
    let s = 0; for (let z = -L / 2; z < L / 2; z += 1) s += depthAt(x, z) + depthAt(x - 0.9, z) + depthAt(x + 0.9, z);
    if (s > bs) { bs = s; best = x; }
  }
  return best;
}
function lowestSpot(r) { // where the snow is thinnest: the most annoying place for saboteurs to dump it
  let best = { x: 0, z: 0 }, bs = 99;
  for (let i = 0; i < 30; i++) { const x = rand(-W / 2 + r, W / 2 - r), z = rand(-L / 2 + r, L / 2 - r), s = depthAt(x, z) + depthAt(x + r / 2, z) + depthAt(x, z + r / 2); if (s < bs) { bs = s; best = { x, z }; } }
  return best;
}
function spawnCloud(u) {
  const s = lowestSpot(4), g = clone('cloud'); g.position.set(s.x, 14, s.z); g.scale.setScalar(1.5); scene.add(g);
  G.units.push({ kind: 'cloud', u, g, t: tag(g, '🌨️ ' + u.name, 'bad', 3.6), life: 7, x: s.x, z: s.z });
}
function updateCloud(c, dt) {
  c.life -= dt; c.g.position.y += ((c.life > 1 ? 9 : 16) - c.g.position.y) * Math.min(1, dt * 2);
  if (c.life > 1 && c.life < 6.5) {
    credit(G.saboteurs, c.u, addSnow(c.x, c.z, 4.5, 0.17 * dt));
    for (let i = 0; i < 10; i++) emit(c.x + rand(-3.5, 3.5), c.g.position.y - 1, c.z + rand(-3.5, 3.5), 0, -rand(4, 7), 0, 1.6, 0xffffff, 0);
  }
  return c.life > 0;
}
function spawnSnowman(u) {
  const s = lowestSpot(2.5), g = clone('snowman'); g.position.set(s.x, 30, s.z); g.rotation.y = rand(-0.6, 0.6); scene.add(g);
  G.units.push({ kind: 'snowman', u, g, t: tag(g, '☃️ ' + u.name, 'bad', 4.6), x: s.x, z: s.z, landed: false, melt: 0, age: 0 });
}
function updateSnowman(s, dt) {
  s.age += dt;
  if (!s.landed) {
    s.g.position.y -= 40 * dt;
    const floor = heightAt(s.x, s.z);
    if (s.g.position.y <= floor) {
      s.landed = true; credit(G.saboteurs, s.u, addSnow(s.x, s.z, 2.8, 1.5)); shake = 0.6; sfx.thud();
      for (let i = 0; i < 80; i++) emit(s.x, 0.5, s.z, rand(-6, 6), rand(2, 7), rand(-6, 6), rand(0.6, 1.2));
    }
    return true;
  }
  s.g.position.y = Math.max(0, H(depthAt(s.x, s.z)) - 0.35);
  if (depthAt(s.x, s.z) < 0.3 || s.age > 90) s.melt += dt;          // dig it out and it falls apart
  if (s.melt > 0) { s.g.scale.setScalar(Math.max(0.01, 1 - s.melt)); if (s.melt >= 1) return false; }
  return true;
}
function throwSnowball(u) {
  const from = new THREE.Vector3(rand(-W / 2 - 6, W / 2 + 6), 7, -L / 2 - 6), ball = new THREE.Mesh(new THREE.SphereGeometry(0.35, 16, 12), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }));
  ball.position.copy(from); scene.add(ball);
  G.units.push({ kind: 'snowball', u, g: ball, from, t: 0 });
}
function updateSnowball(b, dt) {
  b.t += dt / 0.9; const to = keeper.rig.g.position.clone().add(new THREE.Vector3(0, 1.6, 0));
  b.g.position.lerpVectors(b.from, to, Math.min(1, b.t)); b.g.position.y += Math.sin(Math.min(1, b.t) * Math.PI) * 5;
  if (b.t >= 1) {
    keeper.dazed = 3; sfx.thud();
    for (let i = 0; i < 40; i++) emit(to.x, to.y, to.z, rand(-3, 3), rand(0, 4), rand(-3, 3), 0.8);
    return false;
  }
  return true;
}
let shake = 0;

function apply(effect, u) {
  const fx = FX[effect]; if (!fx) return;
  fx.good ? sfx.good() : sfx.bad();
  card(fx.icon, `${u.name}`, `sent ${fx.label.toUpperCase()}`, fx.good);
  switch (effect) {
    case 'fan': spawnFan(u, 40); break;
    case 'squad': for (let i = 0; i < 5; i++) spawnFan({ ...u, id: u.id + '#' + i + Math.random() }, 40); break;
    case 'blower': spawnBlower(u); break;
    case 'plow': spawnPlow(u, bestColumn()); break;
    case 'fleet': { const xs = []; for (let i = 0; i < 3; i++) xs.push(bestColumn(xs)); xs.forEach((x, i) => spawnPlow(u, x, i * 0.6, i === 0)); break; }
    case 'heatwave': G.heatT = 4; G.heatUser = u; banner('☀️ HEAT WAVE!', `${u.name} is melting the pitch`, '#fbbf24', 2.4); break;
    case 'snowball': throwSnowball(u); break;
    case 'cloud': spawnCloud(u); break;
    case 'blizzard': G.blizzardT = 8; G.blizzardUser = u; banner('🌪️ BLIZZARD!', `${u.name} summoned a storm`, '#93c5fd', 2.4); break;
    case 'snowman': spawnSnowman(u); break;
    case 'avalanche': G.fx.push({ kind: 'avalanche', u, side: Math.random() < 0.5 ? -1 : 1, t: 0 }); banner('🏔️ AVALANCHE!', `${u.name} dumped the roof snow`, '#f87171', 2.6); sfx.rumble(); break;
  }
}
function updateGlobalFx(dt) {
  if (G.heatT > 0) {
    G.heatT -= dt; let s = 0; const k = 1 - Math.exp(-dt * 0.07);   // ~25 % of the snow melts
    for (let i = 0; i < N; i++) { const t = D[i] * k; D[i] -= t; if (D[i] < 0.04) { s += D[i]; D[i] = 0; } s += t; }
    snowDirty = true; credit(G.helpers, G.heatUser, s * KG);
  }
  sun.color.setHex(G.heatT > 0 ? 0xffc27a : 0xfff4e6); sun.intensity = G.heatT > 0 ? 3.8 : 2.6;
  if (G.blizzardT > 0) {
    G.blizzardT -= dt; let s = 0; const sd = performance.now() / 1000;
    for (let iz = 0; iz < NZ; iz += 1) for (let ix = 0; ix < NX; ix++) { const i = iz * NX + ix, a = 0.012 * dt * (0.5 + noise(ix * CELL, iz * CELL, sd)); D[i] = Math.min(2.6, D[i] + a); s += a; }
    snowDirty = true; credit(G.saboteurs, G.blizzardUser, s * KG);
  }
  scene.fog.near = G.blizzardT > 0 ? 25 : 70; scene.fog.far = G.blizzardT > 0 ? 80 : 190;
  for (let i = G.fx.length - 1; i >= 0; i--) {
    const f = G.fx[i]; f.t += dt;
    if (f.kind === 'avalanche') {
      const front = f.side * (W / 2 - (W / 2) * Math.min(1, f.t / 2.5)); let s = 0;
      for (let iz = 0; iz < NZ; iz++) for (let ix = 0; ix < NX; ix++) {
        const x = -W / 2 + ix * CELL; if (f.side * x < f.side * front) continue;
        const a = 0.3 * dt * clamp(f.side * x / (W / 2) + 0.35, 0, 1.3); const i = iz * NX + ix; D[i] = Math.min(2.6, D[i] + a); s += a;
      }
      snowDirty = true; credit(G.saboteurs, f.u, s * KG); shake = Math.max(shake, 0.35);
      for (let k = 0; k < 25; k++) emit(front + rand(-0.5, 0.5), rand(0.3, 2.5), rand(-L / 2, L / 2), -f.side * rand(1, 4), rand(1, 4), 0, 0.8);
      if (f.t > 2.8) G.fx.splice(i, 1);
    }
  }
}

// ---------------- events from TikTok (or the simulator) ----------------
const lastComment = new Map();
function giftEffect(name, coins) {
  const key = String(name || '').toLowerCase().trim(); if (CFG.gifts[key]) return CFG.gifts[key];
  let fx = CFG.coinTiers[0][1]; for (const [c, e] of CFG.coinTiers) if (coins >= c) fx = e; return fx;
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
      G.likeBoost = Math.min(CFG.maxLikeSpeed * HM(), G.likeBoost + n * CFG.likeSpeed);
      const e = G.likers.get(u.id) || { u, heat: 0 }; e.heat += n; e.u = u; G.likers.set(u.id, e);
      // likers walk onto the pitch with a shovel too (a few spots stay free for commenters)
      spawnFan(u, CFG.likeHelperSecs ?? 12, undefined, CFG.maxShovelFans - 4);
      break;
    }
    case 'comment': {
      const now = performance.now(); if (now - (lastComment.get(u.id) || 0) < 1500) return; lastComment.set(u.id, now);
      const had = G.units.some(v => v.kind === 'fan' && v.u.id === u.id && !v.leaving);
      if (spawnFan(u, CFG.commentHelperSecs) && !had) sfx.pop();
      break;
    }
    case 'follow': apply(CFG.follow, u); break;
    case 'share': apply(CFG.share, u); break;
    case 'gift': {
      const per = Math.max(1, Math.round((ev.diamonds || 1) / (ev.count || 1)));
      const eff = giftEffect(ev.gift, per);
      const times = ['avalanche', 'blizzard', 'heatwave', 'fleet'].includes(eff) ? 1 : Math.min(ev.count || 1, 4);
      for (let i = 0; i < times; i++) apply(eff, u);
      break;
    }
  }
}

// ---------------- HUD ----------------
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const av = u => `<span class="av"${u.avatar ? ` style="background-image:url('${esc(u.avatar)}')"` : ''}>${u.avatar ? '' : esc((u.name || '?').charAt(0).toUpperCase())}</span>`;
const kgFmt = v => Math.round(v).toLocaleString('en-US');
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
function board(map, n, cls) {
  const top = [...map.values()].sort((a, b) => b.kg - a.kg).slice(0, n);
  if (!top.length) return '<div class="empty">Nobody yet…</div>';
  return top.map((e, i) => `<div class="row"><span style="color:#94a3b8">${i + 1}</span>${av(e)}<span class="nm">${esc(e.name)}</span><span class="pt ${cls}">${kgFmt(e.kg)} kg</span></div>`).join('');
}
let hudTick = 0;
function updateHud(dt, total) {
  G.shown += (total - G.shown) * Math.min(1, dt * 6);
  $('count').innerHTML = `${kgFmt(G.shown)} <small>kg</small>`;
  const full = CFG.startKg * (1 + CFG.stormGrowth * (G.storm - 1));
  $('barfill').style.width = clamp(100 - total / full * 100, 0, 100) + '%';
  const secs = Math.floor((performance.now() - G.stormStart) / 1000);
  const onPitch = G.units.filter(v => v.kind === 'fan' || v.kind === 'blower' || v.kind === 'plow').length;
  $('sub').innerHTML = [`🌨️ Storm #${G.storm}`, `⚽ Matches saved: ${G.matches}`, `⚡ ${keeperSpeed().toFixed(1)} m/s`, `👥 ${onPitch} helping`, `⏱ ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`]
    .map(c => `<span class="chip">${c}</span>`).join('');
  $('conn').textContent = G.connected ? (G.username ? '@' + G.username : 'connected') : G.note || (G.mode === 'sim' ? 'simulator' : 'waiting for LIVE');
  if (bannerT > 0 && (bannerT -= dt) <= 0) document.querySelector('#banner .b').classList.remove('on');
  if ((hudTick += dt) > 0.5) { hudTick = 0; $('helpers').innerHTML = board(G.helpers, 5, 'good'); $('saboteurs').innerHTML = board(G.saboteurs, 2, 'bad'); }
}

// ---------------- sound ----------------
let actx = null;
const ac = () => (actx = actx || new (window.AudioContext || window.webkitAudioContext)());
function tone(f, d, type = 'triangle', v = 0.06, w = 0, slide = 0) { try { const a = ac(), t = a.currentTime + w, o = a.createOscillator(), g = a.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + d); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(g).connect(a.destination); o.start(t); o.stop(t + d); } catch {} }
function noiseBurst(d, f, v) { try { const a = ac(), n = a.sampleRate * d, b = a.createBuffer(1, n, a.sampleRate), x = b.getChannelData(0); for (let i = 0; i < n; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2); const s = a.createBufferSource(), fl = a.createBiquadFilter(), g = a.createGain(); s.buffer = b; fl.type = 'lowpass'; fl.frequency.value = f; g.gain.value = v; s.connect(fl).connect(g).connect(a.destination); s.start(); } catch {} }
const sfx = {
  good() { tone(660, 0.12); tone(990, 0.18, 'triangle', 0.06, 0.08); },
  bad() { tone(320, 0.3, 'sawtooth', 0.05, 0, 110); },
  pop() { tone(900, 0.06, 'sine', 0.04); },
  horn() { tone(330, 0.25, 'square', 0.04); tone(330, 0.25, 'square', 0.04, 0.3); },
  thud() { noiseBurst(0.4, 400, 0.4); },
  rumble() { noiseBurst(2.2, 250, 0.6); },
  win() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 0.3, 'square', 0.05, i * 0.13)); noiseBurst(2.5, 2500, 0.15); },
};
addEventListener('pointerdown', () => { try { ac().resume(); } catch {} });

// ---------------- main loop ----------------
const camBase = new THREE.Vector3(0, 74, 60), camLook = new THREE.Vector3(0, 0, 6);   // whole pitch between the top and bottom panels
let last = performance.now();
function step(dt) {
  G.stateT += dt;
  G.likeBoost *= Math.exp(-dt * 0.35);
  for (const [id, e] of G.likers) { e.heat *= Math.exp(-dt * 0.35); if (e.heat < 0.05) G.likers.delete(id); }
  updateKeeper(dt);
  G.units = G.units.filter(un => {
    let keep = true;
    if (un.kind === 'fan') keep = updateFan(un, dt);
    else if (un.kind === 'blower') keep = updateBlower(un, dt);
    else if (un.kind === 'plow') keep = updatePlow(un, dt);
    else if (un.kind === 'cloud') keep = updateCloud(un, dt);
    else if (un.kind === 'snowman') keep = updateSnowman(un, dt);
    else if (un.kind === 'snowball') keep = updateSnowball(un, dt);
    if (!keep) { const o = un.rig ? un.rig.g : un.g; o.traverse(c => { if (c.isCSS2DObject) c.element.remove(); }); scene.remove(o); }
    return keep;
  });
  updateGlobalFx(dt);
  const total = totalKg();
  if (G.state === 'play' && total < 2500) {
    G.state = 'win'; G.stateT = 0; G.matches++;
    const secs = Math.floor((performance.now() - G.stormStart) / 1000), mvp = [...G.helpers.values()].sort((a, b) => b.kg - a.kg)[0];
    banner('⚽ PITCH CLEAR!', `Kick-off! Storm #${G.storm} cleared in ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}${mvp ? ' · MVP ' + mvp.name : ''}`, '#4ade80', CFG.winSeconds - 3);
    sfx.win(); window.HYPE && HYPE.celebrate();
  }
  if (G.state === 'win') {
    if (Math.random() < 0.6) for (let i = 0; i < 12; i++) emit(rand(-W / 2, W / 2), rand(8, 14), rand(-L / 2, L / 2), rand(-2, 2), rand(0, 3), rand(-2, 2), 3, pick([0xef4444, 0xfacc15, 0x3b82f6, 0x22c55e, 0xffffff]), 3);
    if (G.stateT > CFG.winSeconds) { G.state = 'storm'; G.stateT = 0; G.storm++; G.helpers.clear(); G.saboteurs.clear(); G.stormDepth = 1 + CFG.stormGrowth * (G.storm - 1); G.stormSeed = Math.random() * 10;
      banner(`🌨️ STORM #${G.storm}`, 'It is snowing again… clear the pitch!', '#93c5fd', 3); }
  }
  if (G.state === 'storm') {   // the next storm buries the pitch again
    const k = Math.min(1, dt * 0.9);
    for (let iz = 0; iz < NZ; iz++) for (let ix = 0; ix < NX; ix++) { const i = iz * NX + ix, tgt = G.stormDepth * (0.85 + 0.3 * noise(ix * CELL, iz * CELL, G.stormSeed)); D[i] += (tgt - D[i]) * k; }
    snowDirty = true;
    if (G.stateT > 4) { G.state = 'play'; G.stormStart = performance.now(); }
  }
  return total;
}
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const total = step(dt);
  if (snowDirty) { rebuildSnow(); snowDirty = false; }
  updateParticles(dt);
  // ambient snowfall (heavier in a blizzard or a new storm)
  const heavy = G.blizzardT > 0 || G.state === 'storm', wind = heavy ? 6 : 0.6;
  for (let i = 0; i < FL; i++) { fPos[i * 3 + 1] -= (heavy ? 7 : 1.6) * dt; fPos[i * 3] += wind * dt; if (fPos[i * 3 + 1] < 0) { fPos[i * 3 + 1] = 35; fPos[i * 3] = rand(-40, 40); } if (fPos[i * 3] > 40) fPos[i * 3] = -40; }
  fGeo.attributes.position.needsUpdate = true; flakes.material.size = heavy ? 0.35 : 0.22;
  // crowd bounce (cheers harder when the pitch is nearly clear / after a win)
  const HL = window.HYPE ? HYPE.level() : 0, t = now / 1000;
  const hype = Math.max(G.state === 'win' ? 1 : clamp(1 - total / CFG.startKg, 0, 1) * 0.5 + 0.1, [0, 0.2, 0.6, 1.2][HL]), m = new THREE.Matrix4();
  // HYPE MODE: party lights and sparkles shooting up from the stands
  if (HL === 3) {
    hemi.color.setHSL((t * 0.15) % 1, 0.7, 0.78);
    for (let k = 0; k < 4; k++) { const side = Math.random() < 0.5 ? -1 : 1; emit(side * rand(15, 18), rand(3, 6), rand(-22, 22), -side * rand(0, 2), rand(8, 13), rand(-1, 1), 1.8, [0xff2d75, 0x25f4ee, 0xfacc15, 0xa78bfa][k], 9); }
  } else hemi.color.setHex(0xb8d0ff);
  for (const c of crowdMeshes) { c.base.forEach((b, i) => { m.makeTranslation(b.p.x, b.p.y + Math.max(0, Math.sin(t * 8 + b.ph)) * 0.25 * hype, b.p.z); c.im.setMatrixAt(i, m); }); c.im.instanceMatrix.needsUpdate = true; }
  camera.position.copy(camBase); if (shake > 0) { camera.position.x += rand(-1, 1) * shake; camera.position.y += rand(-1, 1) * shake; shake = Math.max(0, shake - dt); }
  camera.lookAt(camLook);
  updateHud(dt, total);
  renderer.render(scene, camera); labels.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
banner('❄️ SNOW DAY!', 'Clear the pitch before kick-off · like or comment to grab a shovel', '#bae6fd', 3.5);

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
const simUsers = Array.from({ length: 40 }, (_, i) => ({ id: 'sim' + i, name: pick(FIRST) + pick(['', '_fc', '99', '.snow', '_7', 'xo']), avatar: '' }));
const simSend = ev => { ev.sim = true; ev.user = ev.user || pick(simUsers); if (ws && ws.readyState === 1) ws.send(JSON.stringify(ev)); else handle(ev); };
const giftNames = Object.keys(CFG.gifts), title = s => s.replace(/\b\w/g, c => c.toUpperCase());
const SIM = {
  likes: () => simSend({ type: 'like', count: 25 }),
  comment: () => simSend({ type: 'comment', text: 'lets go' }),
  follow: () => simSend({ type: 'follow' }),
  share: () => simSend({ type: 'share' }),
  gift: n => simSend({ type: 'gift', gift: title(n), count: 1, diamonds: CFG.giftCoins[n] || 1 }),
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
    if (r < 0.6) simSend({ type: 'like', count: 1 + Math.floor(Math.random() * 15) });
    else if (r < 0.85) SIM.comment();
    else if (r < 0.88) SIM.share();
    else if (r < 0.9) SIM.follow();
    else if (r < 0.985) SIM.gift(pick(giftNames.slice(0, 6)));
    else SIM.gift(pick(giftNames));
  }, 300);
}
if (Q.has('sim')) {
  G.mode = 'sim'; $('sim').style.display = 'block';
  $('simgifts').innerHTML = giftNames.map((n, i) => { const fx = FX[CFG.gifts[n]]; return `<button class="${fx.good ? 'good' : 'bad'}" data-g="${esc(n)}">${'1234567890-'[i] || ''} · ${esc(title(n))} → ${fx.icon} ${esc(fx.label)}</button>`; }).join('');
  document.querySelectorAll('#sim button').forEach(b => b.onclick = () => b.dataset.g ? SIM.gift(b.dataset.g) : b.dataset.a === 'storm' ? toggleStorm() : SIM[b.dataset.a]());
  addEventListener('keydown', e => {
    const k = e.key.toLowerCase(), gi2 = '1234567890-'.indexOf(k);
    if (gi2 >= 0 && giftNames[gi2]) SIM.gift(giftNames[gi2]);
    else if (k === 'l') SIM.likes(); else if (k === 'c') SIM.comment(); else if (k === 'f') SIM.follow(); else if (k === 's') SIM.share(); else if (k === 'b') toggleStorm();
  });
  { // the panel folds away: tap its title (a hosted copy starts folded so the game shows in full)
    const box = document.getElementById('sim'), h = box.querySelector('h3'), t = h.textContent;
    const set = min => { box.classList.toggle('min', min); h.textContent = (min ? '▸ ' : '▾ ') + t; };
    h.onclick = () => set(!box.classList.contains('min')); set(!!window.TIKTOK_HOSTED);
  }
  if (Q.has('auto')) toggleStorm();
}
// test hook: advance the game without waiting for frames (used by automated checks)
const advance = secs => { for (let t = 0; t < secs; t += 0.05) step(0.05); };
window.snowDay = { handle, state: G, sim: SIM, apply, D, totalKg, advance, camera, camBase, camLook };
