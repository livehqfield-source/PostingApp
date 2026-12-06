// Usage: node brand/music.mjs out.wav <seconds>
// Original upbeat background loop: soft pad, plucked arpeggio, kick, hi-hat. 112 bpm. Writes a 16-bit stereo WAV.
import { writeFileSync } from "node:fs";
const [, , out, secs = "16"] = process.argv;
const SR = 44100, N = Math.floor(SR * Number(secs)), bpm = 112, beat = 60 / bpm, eighth = beat / 2;
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
// I–V–vi–IV in C, one chord per bar (4 beats)
const chords = [[60, 64, 67, 72], [55, 59, 62, 67], [57, 60, 64, 69], [53, 57, 60, 65]];
const bass = [36, 43, 45, 41];
const pat = [0, 2, 1, 3, 2, 1, 3, 2];
const L = new Float32Array(N), R = new Float32Array(N);
let seed = 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
for (let i = 0; i < N; i++) {
  const t = i / SR, bar = Math.floor(t / (beat * 4)) % 4, ch = chords[bar];
  const tb = t % (beat * 4);
  // pad: detuned saws softened, slow attack per bar
  let pad = 0;
  for (const m of ch.slice(0, 3)) for (const d of [-0.07, 0.07]) { const ph = (t * hz(m - 12 + d)) % 1; pad += Math.sin(2 * Math.PI * ph) * 0.6 + Math.sin(4 * Math.PI * ph) * 0.15; }
  pad *= 0.028 * Math.min(1, tb / 0.4);
  // pluck arpeggio
  const k = Math.floor(t / eighth), te = t - k * eighth, note = ch[pat[k % 8]] + 12;
  const pl = (Math.sin(2 * Math.PI * hz(note) * te) + 0.3 * Math.sin(4 * Math.PI * hz(note) * te)) * Math.exp(-te * 9) * Math.min(1, te / 0.006, (eighth - te) / 0.01) * 0.11;
  // bass on each beat
  const tq = t % beat, bs = Math.sin(2 * Math.PI * hz(bass[bar]) * t) * Math.exp(-tq * 3) * Math.min(1, tq / 0.01, (beat - tq) / 0.02) * 0.16;
  // kick on beats 1 and 3, softer on 2 and 4
  const kickAmp = Math.floor(t / beat) % 2 === 0 ? 0.42 : 0.18;
  const kick = Math.sin(2 * Math.PI * (45 * tq + 60 * (1 - Math.exp(-tq * 30)) / 30 * 4)) * Math.exp(-tq * 11) * kickAmp;
  // hi-hat on off-beats
  const th = (t + eighth) % beat, hat = th < 0.05 ? rnd() * Math.exp(-th * 90) * 0.06 : 0;
  // fade in/out
  const env = Math.min(1, t / 0.6, (N / SR - t) / 1.2);
  const mono = (pad + bs + kick) * env;
  L[i] = (mono + pl * 0.8 + hat * 0.6) * env; R[i] = (mono + pl * 0.5 + hat * 1.0) * env;
}
let peak = 0; for (let i = 0; i < N; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
const g = 0.85 / peak, buf = Buffer.alloc(44 + N * 4);
buf.write("RIFF", 0); buf.writeUInt32LE(36 + N * 4, 4); buf.write("WAVEfmt ", 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) { buf.writeInt16LE(Math.round(Math.tanh(L[i] * g) * 32000), 44 + i * 4); buf.writeInt16LE(Math.round(Math.tanh(R[i] * g) * 32000), 46 + i * 4); }
writeFileSync(out, buf);
