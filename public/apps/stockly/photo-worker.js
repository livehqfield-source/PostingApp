// Cuts the product out of a photo and puts it on white, on the phone or computer itself (nothing is sent anywhere).
// Runs in the background so the app stays smooth. Model: U2-Net small (Apache 2.0), run by ONNX Runtime Web (MIT).
// Send { id, url } or { id, blob }; answers { id, blob } or { id, keep: reason } when the photo is better left as it is.
'use strict';
const N = 320, LIB = '/vendor/cutout/';
let session = null;
function model() {
  return (session ??= (async () => {
    importScripts(LIB + 'ort.wasm.min.js');
    ort.env.wasm.wasmPaths = LIB; ort.env.wasm.numThreads = 1;
    return ort.InferenceSession.create(LIB + 'u2netp.onnx');
  })().catch((e) => { session = null; throw e; }));
}
const canvas = (w, h) => { const c = new OffscreenCanvas(w, h); return [c, c.getContext('2d', { willReadFrequently: true })]; };

/** How much each point (N x N over the photo) belongs to the product, 0..1. pad: empty space added around the photo. */
async function mask(img, pad) {
  const [, g] = canvas(N, N), p = Math.round(N * pad), n = N - p * 2;
  g.fillStyle = '#fff'; g.fillRect(0, 0, N, N); g.drawImage(img, p, p, n, n);
  const d = g.getImageData(0, 0, N, N).data, x = new Float32Array(3 * N * N), mean = [.485, .456, .406], std = [.229, .224, .225];
  for (let i = 0; i < N * N; i++) for (let k = 0; k < 3; k++) x[k * N * N + i] = (d[i * 4 + k] / 255 - mean[k]) / std[k];
  const s = await model(), out = (await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, N, N]) }))[s.outputNames[0]].data;
  let lo = Infinity, hi = -Infinity; for (let i = 0; i < N * N; i++) { if (out[i] < lo) lo = out[i]; if (out[i] > hi) hi = out[i]; }
  const m = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let q = 0; q < N; q++) { // back to the photo's own area
    const sx = Math.min(N - 1, p + Math.round(q * n / N)), sy = Math.min(N - 1, p + Math.round(y * n / N));
    m[y * N + q] = (out[sy * N + sx] - lo) / (hi - lo || 1);
  }
  return m;
}
const near = (i) => { const x = i % N, y = (i / N) | 0; return [x > 0 ? i - 1 : -1, x < N - 1 ? i + 1 : -1, y > 0 ? i - N : -1, y < N - 1 ? i + N : -1]; };
/** Keeps the biggest piece, fills holes in it, and says how good it looks. */
function tidy(m) {
  const T = N * N, seen = new Int32Array(T), st = new Int32Array(T); let best = 0, size = 0, all = 0, id = 0;
  for (let i = 0; i < T; i++) { if (m[i] < .5 || seen[i]) continue; let sp = 0, n = 0; id++; st[sp++] = i; seen[i] = id; while (sp) { const k = st[--sp]; n++; for (const j of near(k)) if (j >= 0 && !seen[j] && m[j] >= .5) { seen[j] = id; st[sp++] = j; } } all += n; if (n > size) { size = n; best = id; } }
  if (!size) return { bad: 'nothing found' };
  // Everything that can be reached from the edge without crossing the product is background; the rest is inside it
  const out = new Uint8Array(T); let sp = 0;
  for (let i = 0; i < N; i++) for (const e of [i, (N - 1) * N + i, i * N, i * N + N - 1]) if (!out[e] && seen[e] !== best) { out[e] = 1; st[sp++] = e; }
  while (sp) for (const j of near(st[--sp])) if (j >= 0 && !out[j] && seen[j] !== best) { out[j] = 1; st[sp++] = j; }
  let x0 = N, y0 = N, x1 = 0, y1 = 0, area = 0, unsure = 0;
  for (let i = 0; i < T; i++) { if (m[i] > .2 && m[i] < .8) unsure++; if (out[i]) continue; area++; const x = i % N, y = (i / N) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const fill = area / ((x1 - x0 + 1) * (y1 - y0 + 1)), doubt = unsure / area, share = area / T, holes = 1 - size / area;
  const bad = share < .09 ? 'too small' : doubt > .17 ? 'unsure' : fill < .62 || (fill < .7 && doubt > .1) ? 'ragged' : holes > .12 ? 'holes' : size / all < .8 ? 'pieces' : '';
  const a = new Uint8ClampedArray(T); // soft edge; solid inside
  for (let i = 0; i < T; i++) a[i] = out[i] ? (near(i).some((j) => j >= 0 && !out[j]) ? 255 * Math.max(0, (m[i] - .3) / .4) : 0) : seen[i] === best ? 255 * Math.min(1, (m[i] - .3) / .4) : 255;
  return { bad, a, x0, y0, x1, y1, doubt, fill, share };
}
/** Shop pictures are often white already: leave those alone. */
function alreadyWhite(img) {
  const [, g] = canvas(64, 64); g.drawImage(img, 0, 0, 64, 64); const d = g.getImageData(0, 0, 64, 64).data; let w = 0, n = 0;
  for (let i = 0; i < 64; i++) for (const e of [i, 63 * 64 + i, i * 64, i * 64 + 63]) { n++; if (d[e * 4] > 236 && d[e * 4 + 1] > 236 && d[e * 4 + 2] > 236) w++; }
  // Tall products touch the top and bottom, so the four corners count as well
  const corner = [65, 126, 62 * 64 + 1, 62 * 64 + 62].every((e) => d[e * 4] > 232 && d[e * 4 + 1] > 232 && d[e * 4 + 2] > 232);
  return w / n > .85 || (corner && w / n > .5);
}
async function onWhite(blob, max) {
  const img = await createImageBitmap(blob);
  if (alreadyWhite(img)) return { keep: 'already white' };
  let t = tidy(await mask(img, 0));
  if (t.bad) { const u = tidy(await mask(img, .12)); if (!u.bad || !u.a) t = u; }
  if (t.bad) return { keep: t.bad };
  const [mc, mg] = canvas(N, N), md = mg.createImageData(N, N); for (let i = 0; i < N * N; i++) md.data[i * 4 + 3] = t.a[i]; mg.putImageData(md, 0, 0);
  const W = img.width, H = img.height, [cut, q] = canvas(W, H);
  q.imageSmoothingQuality = 'high'; q.drawImage(mc, 0, 0, W, H); q.globalCompositeOperation = 'source-in'; q.drawImage(img, 0, 0);
  const bx = t.x0 / N * W, by = t.y0 / N * H, bw = (t.x1 - t.x0 + 1) / N * W, bh = (t.y1 - t.y0 + 1) / N * H, side = Math.max(bw, bh) * 1.12, out = Math.round(Math.min(max, side)), k = out / side;
  const [c, g] = canvas(out, out); g.fillStyle = '#fff'; g.fillRect(0, 0, out, out); g.imageSmoothingQuality = 'high';
  g.drawImage(cut, bx, by, bw, bh, (out - bw * k) / 2, (out - bh * k) / 2, bw * k, bh * k);
  return { blob: await c.convertToBlob({ type: 'image/jpeg', quality: .9 }) };
}
let line = Promise.resolve();
onmessage = (e) => { const { id, url, blob, max = 360 } = e.data; line = line.then(async () => {
  try { postMessage({ id, ...(await onWhite(blob ?? (await fetch(url, { mode: 'cors', credentials: 'omit' }).then((r) => { if (!r.ok) throw new Error('photo ' + r.status); return r.blob(); })), max)) }); }
  catch (err) { postMessage({ id, error: String(err && err.message || err) }); } }); };
