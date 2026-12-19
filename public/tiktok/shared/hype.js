// Hype layer shared by every game: crowd hype meter (HYPE MODE doubles likes), floating like hearts,
// full-screen moments for big gifts, gift combos and confetti. Draws in its own 1080×1920 layer over the game.
// A game calls HYPE.feed(ev) for every event, HYPE.mult() to scale likes, and HYPE.celebrate() on a win.
(() => {
  const W = 1080, H = 1920;
  const LEVELS = [
    { at: 0, name: '', c1: '#64748b', c2: '#94a3b8' },
    { at: 150, name: 'WARMING UP', c1: '#22d3ee', c2: '#38bdf8' },
    { at: 450, name: '🔥 ON FIRE', c1: '#f97316', c2: '#facc15' },
    { at: 850, name: '⚡ HYPE MODE', c1: '#ff2d75', c2: '#25f4ee' },
  ];
  const MAX = 1000, TAU = 6, HYPE_HOLD = 15, MEGA_COINS = 99;

  const css = `
  #hype{position:fixed;left:50%;top:50%;width:${W}px;height:${H}px;pointer-events:none;z-index:4;overflow:hidden;transform-origin:50% 50%;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#fff}
  #hype canvas{position:absolute;inset:0;width:${W}px;height:${H}px}
  #hype .edge{position:absolute;inset:0;opacity:0;transition:opacity .6s;box-shadow:inset 0 0 60px 18px #ff2d75,inset 0 0 140px 40px #25f4ee66;animation:hyEdge 1.1s ease-in-out infinite alternate}
  #hype.on .edge{opacity:1}
  @keyframes hyEdge{from{filter:hue-rotate(0)}to{filter:hue-rotate(60deg)}}
  #hype .meter{position:absolute;right:8px;width:16px;border-radius:9px;background:rgba(10,14,30,.75);border:2px solid rgba(255,255,255,.18);overflow:hidden}
  #hype .fill{position:absolute;left:0;right:0;bottom:0;height:0;border-radius:7px;transition:height .25s,background .4s;box-shadow:0 0 18px currentColor}
  #hype.on .fill{animation:hyRain 0.8s linear infinite;background:linear-gradient(0deg,#ff2d75,#facc15,#25f4ee,#ff2d75)!important;background-size:100% 200%!important}
  @keyframes hyRain{to{background-position:0 200%}}
  #hype .mlabel{position:absolute;right:8px;width:16px;text-align:center;font:900 13px system-ui,sans-serif;letter-spacing:3px;color:#fff;writing-mode:vertical-rl;transform:rotate(180deg);text-shadow:0 2px 6px #000;opacity:.9}
  #hype .lvl{position:absolute;left:0;right:0;top:930px;padding:30px 0;background:radial-gradient(ellipse 50% 50% at 50% 50%,rgba(0,0,0,.6),transparent);text-align:center;font-weight:900;font-size:96px;letter-spacing:2px;opacity:0;transform:scale(.4);text-shadow:0 0 30px var(--c),0 6px 0 rgba(0,0,0,.45);-webkit-text-stroke:3px rgba(0,0,0,.35)}
  #hype .lvl small{display:block;font-size:40px;letter-spacing:1px;-webkit-text-stroke:0;margin-top:6px}
  #hype .lvl.go{animation:hyLvl 1.9s cubic-bezier(.2,1.4,.4,1) forwards}
  @keyframes hyLvl{0%{opacity:0;transform:scale(.4)}15%{opacity:1;transform:scale(1.12)}25%{transform:scale(1)}80%{opacity:1;transform:scale(1)}100%{opacity:0;transform:scale(1.3)}}
  #hype .mile{position:absolute;left:0;right:0;top:640px;text-align:center;opacity:0;pointer-events:none}
  #hype .mile.go{animation:hyMile 2.6s cubic-bezier(.2,1.5,.4,1) forwards}
  #hype .mile b{display:inline-block;font-size:130px;font-weight:900;line-height:1;background:linear-gradient(180deg,#fff,#ff9ec4 55%,#ff2d75);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 6px 0 rgba(0,0,0,.45)) drop-shadow(0 0 30px #ff2d75)}
  #hype .mile small{display:block;font-size:44px;font-weight:900;color:#fff;text-shadow:0 4px 0 rgba(0,0,0,.5);letter-spacing:3px}
  @keyframes hyMile{0%{opacity:0;transform:scale(.2) rotate(-10deg)}14%{opacity:1;transform:scale(1.15) rotate(3deg)}24%{transform:scale(1) rotate(0)}82%{opacity:1;transform:scale(1)}100%{opacity:0;transform:scale(.8) translateY(-80px)}}
  #hype .heart{position:absolute;font-size:56px;will-change:transform,opacity;filter:drop-shadow(0 4px 8px rgba(0,0,0,.35))}
  #hype .mega{position:absolute;inset:0;display:grid;place-items:center;opacity:0;transition:opacity .25s}
  #hype .mega.on{opacity:1}
  #hype .mega .dim{position:absolute;inset:0;background:radial-gradient(circle at 50% 50%,rgba(0,0,0,.15),rgba(0,0,0,.7))}
  #hype .mega .rays{position:absolute;left:50%;top:50%;width:2400px;height:2400px;margin:-1200px 0 0 -1200px;background:repeating-conic-gradient(from 0deg,rgba(255,215,90,.32) 0 8deg,transparent 8deg 20deg);animation:hySpin 7s linear infinite;mask:radial-gradient(circle,#000 10%,transparent 55%);-webkit-mask:radial-gradient(circle,#000 10%,transparent 55%)}
  @keyframes hySpin{to{transform:rotate(360deg)}}
  #hype .mega .box{position:relative;text-align:center;transform:scale(.3);transition:transform .45s cubic-bezier(.2,1.6,.4,1)}
  #hype .mega.on .box{transform:scale(1)}
  #hype .mega .tag{display:inline-block;font-size:40px;font-weight:900;letter-spacing:6px;padding:6px 26px;border-radius:999px;background:linear-gradient(90deg,#ff2d75,#facc15);color:#1a0b00;margin-bottom:26px;box-shadow:0 8px 30px rgba(255,45,117,.6)}
  #hype .mega .av{width:250px;height:250px;margin:0 auto;border-radius:50%;border:12px solid #facc15;box-shadow:0 0 0 8px rgba(0,0,0,.35),0 0 80px #facc15;background:#334155 center/cover;display:grid;place-items:center;font-size:120px;font-weight:900}
  #hype .mega .nm{font-size:84px;font-weight:900;margin-top:22px;text-shadow:0 6px 0 rgba(0,0,0,.5),0 0 40px rgba(250,204,21,.7);max-width:980px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  #hype .mega .fx{display:inline-block;margin-top:18px;font-size:46px;font-weight:900;padding:8px 30px;border-radius:999px;background:#16a34a;color:#fff;box-shadow:0 6px 24px rgba(0,0,0,.5)}
  #hype .mega .fx.bad{background:#dc2626}
  #hype .mega .fx:empty{display:none}
  #hype .mega .gf{font-size:50px;font-weight:800;color:#fde68a;text-shadow:0 4px 0 rgba(0,0,0,.5)}
  #hype .combo{position:absolute;right:46px;text-align:right;font-weight:900;font-size:58px;line-height:1;color:#fde047;text-shadow:0 0 24px #f97316,0 5px 0 rgba(0,0,0,.5);animation:hyCombo 1.6s ease-out forwards}
  #hype .combo small{display:block;font-size:28px;color:#fff;margin-bottom:4px}
  @keyframes hyCombo{0%{opacity:0;transform:scale(2.2) rotate(-8deg)}12%{opacity:1;transform:scale(1) rotate(-4deg)}75%{opacity:1}100%{opacity:0;transform:translateY(-60px) rotate(-4deg)}}
  `;
  const root = document.createElement('div');
  root.id = 'hype';
  root.innerHTML = `<style>${css}</style><div class="edge"></div><canvas width="${W}" height="${H}"></canvas><div class="mega"><div class="dim"></div><div class="rays"></div><div class="box"><div class="tag">MEGA GIFT</div><div class="av"></div><div class="nm"></div><div class="gf"></div><div class="fx"></div></div></div><div class="meter"><div class="fill"></div></div><div class="mlabel">HYPE</div><div class="lvl"></div><div class="mile"></div>`;
  const $ = s => root.querySelector(s);
  const cv = $('canvas'), g = cv.getContext('2d');
  const opts = { meterTop: 330, meterBottom: 1420, speedLines: false };
  const fit = () => { root.style.transform = `translate(-50%,-50%) scale(${Math.min(innerWidth / W, innerHeight / H)})`; };
  const place = () => {
    const m = $('.meter'), l = $('.mlabel');
    m.style.top = opts.meterTop + 'px'; m.style.height = (opts.meterBottom - opts.meterTop) + 'px';
    l.style.top = (opts.meterBottom - 90) + 'px';
  };
  addEventListener('resize', fit);
  const mount = () => { document.body.appendChild(root); fit(); place(); };
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', mount) : mount();

  // ---------- sound ----------
  if (new URLSearchParams(location.search).get('sound') === '0') {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
      class Muted extends AC { constructor(...a) { super(...a); this._m = super.createGain(); this._m.gain.value = 0; this._m.connect(super.destination); } get destination() { return this._m || super.destination; } }
      window.AudioContext = window.webkitAudioContext = Muted;
    }
  }
  let ac = null;
  const audio = () => { try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); return ac; } catch { return null; } };
  addEventListener('pointerdown', audio);
  const tone = (f0, f1, dur, type = 'sawtooth', vol = 0.08, delay = 0) => {
    const a = audio(); if (!a) return;
    const t = a.currentTime + delay, o = a.createOscillator(), v = a.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(vol, t + 0.03); v.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(v).connect(a.destination); o.start(t); o.stop(t + dur + 0.05);
  };
  // HYPE MODE music: a 4-chord loop (Am F C G) at 120 bpm with drums, bass, pads and a lead that changes
  // every few bars. It fades in and out, has its own volume, and keeps time with its own timer (not the
  // game's frame rate, which can be low in LIVE Studio). ?music=0 turns it off.
  const MUSIC_ON = new URLSearchParams(location.search).get('music') !== '0';
  const BPM = 120, STEP = 60 / BPM / 4; // sixteenth notes
  const CHORDS = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]; // MIDI notes: Am F C G
  const LEADS = [[0, 1, 2, 1], [2, 1, 0, 1], [0, 2, 1, 2], [2, 0, 1, 0]];
  const hz = n => 440 * Math.pow(2, (n - 69) / 12);
  let bus = null, musicStep = 0, musicNext = 0, musicTimer = 0, musicWant = 0;
  function noise(a, t, dur, vol, hp, out) {
    const b = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2);
    const src = a.createBufferSource(), f = a.createBiquadFilter(), v = a.createGain();
    src.buffer = b; f.type = 'highpass'; f.frequency.value = hp; v.gain.value = vol;
    src.connect(f).connect(v).connect(out); src.start(t);
  }
  function note(a, out, f, t, dur, type, vol, cutoff = 4000) {
    const o = a.createOscillator(), v = a.createGain(), lp = a.createBiquadFilter();
    o.type = type; o.frequency.value = f; lp.type = 'lowpass'; lp.frequency.value = cutoff;
    v.gain.setValueAtTime(0.0001, t); v.gain.linearRampToValueAtTime(vol, t + Math.min(0.02, dur / 4));
    v.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(lp).connect(v).connect(out); o.start(t); o.stop(t + dur + 0.05);
  }
  function musicTick() {
    const a = ac; if (!a || a.state !== 'running') return;
    if (!bus) { // master: fade, soft limiter
      const comp = a.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 4;
      bus = a.createGain(); bus.gain.value = 0.0001; bus.connect(comp).connect(a.destination);
    }
    bus.gain.setTargetAtTime(musicWant ? 0.9 : 0.0001, a.currentTime, musicWant ? 0.6 : 0.8);
    if (!musicWant && bus.gain.value < 0.003) { clearInterval(musicTimer); musicTimer = 0; return; }
    if (musicNext < a.currentTime) musicNext = a.currentTime + 0.05;
    while (musicNext < a.currentTime + 0.25) {
      const t = musicNext, s = musicStep % 16, bar = Math.floor(musicStep / 16), chord = CHORDS[bar % 4];
      const section = Math.floor(bar / 4) % 4;             // 0 intro, 1 groove, 2 lead, 3 lead + breakdown at the end
      const breakdown = section === 3 && bar % 4 === 3;
      if (!breakdown && s % 4 === 0) { // kick on every beat, softer on the off-beats of a bar
        const o = a.createOscillator(), v = a.createGain();
        o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
        v.gain.setValueAtTime(s % 8 === 0 ? 0.5 : 0.36, t); v.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
        o.connect(v).connect(bus); o.start(t); o.stop(t + 0.25);
      }
      if (s === 4 || s === 12) noise(a, t, 0.16, 0.14, 1200, bus);                // clap
      if (section > 0 && s % 2 === 1) noise(a, t, 0.03, s % 4 === 3 ? 0.05 : 0.025, 8000, bus); // hats
      if (!breakdown && s % 2 === 0) note(a, bus, hz(chord[0] - 24 + (s % 8 === 6 ? 12 : 0)), t, STEP * 1.8, 'triangle', 0.2, 900); // bass
      if (s === 0) chord.forEach(n => note(a, bus, hz(n), t, STEP * 15, 'sawtooth', 0.025, 1400)); // pad
      if (section >= 2) { // lead arpeggio: pattern changes every 4 bars
        const pat = LEADS[(Math.floor(bar / 4) + bar) % LEADS.length];
        if (s % 2 === 0 && !(s === 14 && bar % 2)) note(a, bus, hz(chord[pat[(s / 2) % 4]] + 12), t, STEP * 1.6, 'square', 0.035, 2600);
      }
      musicNext += STEP; musicStep++;
    }
  }
  function music(on) {
    if (!MUSIC_ON) return;
    if (window.HYPE_NO_MUSIC) on = false;   // the game plays its own music tracks
    musicWant = on ? 1 : 0;
    if (on && !musicTimer) { if (!ac) audio(); musicStep = 0; musicNext = 0; musicTimer = setInterval(musicTick, 50); }
  }
  const sfx = {
    level: n => { tone(220, 880 * n, 0.6, 'sawtooth', 0.05); tone(330, 1320 * n, 0.6, 'square', 0.03, 0.05); },
    mega: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, f * 1.01, 0.5, 'triangle', 0.09, i * 0.11)),
    combo: n => tone(600 + n * 60, 900 + n * 80, 0.18, 'square', 0.04),
    mile: () => [784, 988, 1175, 1568].forEach((f, i) => tone(f, f, 0.35, 'square', 0.05, i * 0.08)),
  };

  // ---------- state ----------
  let energy = 0, level = 0, hypeUntil = 0, now = 0, last = performance.now();
  const megaQ = []; let megaT = 0;
  const combos = new Map();
  let likes = 0, nextMile = 0;
  const MILES = [500, 1000, 2500, 5000, 10000];
  const mileAt = i => (i < MILES.length ? MILES[i] : (i - MILES.length + 2) * 10000);
  const mileQ = []; let mileT = 0;
  function countLikes(n) {
    likes += n;
    while (likes >= mileAt(nextMile)) { if (mileQ.length < 2) mileQ.push(mileAt(nextMile)); nextMile++; }
  }
  function showMile(v) {
    const el = $('.mile');
    el.innerHTML = `<b>${v.toLocaleString('en-US')}</b><small>❤️ LIKES! THANK YOU ❤️</small>`;
    el.classList.remove('go'); void el.offsetWidth; el.classList.add('go');
    sfx.mile(); confetti(W / 2, 700, 160); heart(5); heart(5);
    mileT = 2.8;
  }
  // speed lines (a game opts in with HYPE.layout({ speedLines: true })), drawn in HYPE MODE
  const lines = [];
  const parts = [];   // confetti
  const hearts = [];  // DOM hearts
  const HEARTS = ['❤️', '💖', '💗', '💕', '💘', '🩷'];

  const lvlFor = e => LEVELS.reduce((n, L, i) => (e >= L.at ? i : n), 0);
  function setLevel(n) {
    if (n === level) return;
    const up = n > level; level = n;
    root.classList.toggle('on', n === 3); music(n === 3);
    if (n === 3) hypeUntil = now + HYPE_HOLD;
    if (up && n > 0) {
      const el = $('.lvl'), L = LEVELS[n];
      el.style.setProperty('--c', L.c1);
      el.style.color = L.c2;
      el.innerHTML = L.name + (n === 3 ? '<small>LIKES COUNT DOUBLE!</small>' : n === 2 ? '<small>keep tapping for HYPE MODE</small>' : '');
      el.classList.remove('go'); void el.offsetWidth; el.classList.add('go');
      sfx.level(n);
      if (n === 3) confetti(W / 2, 1000, 160);
    }
  }
  const add = e => { energy = Math.min(MAX, energy + e); };

  function heart(n) {
    for (let i = 0; i < Math.min(n, 5); i++) {
      if (hearts.length > 45) return;
      const el = document.createElement('div');
      el.className = 'heart'; el.textContent = HEARTS[(Math.random() * HEARTS.length) | 0];
      root.appendChild(el);
      hearts.push({ el, x: 960 + Math.random() * 50, y: 1560 + Math.random() * 60, vy: 260 + Math.random() * 180, ph: Math.random() * 6, amp: 25 + Math.random() * 35, s: 0.7 + Math.random() * 0.6, t: 0, life: 2.2 + Math.random() * 0.8 });
    }
  }

  function confetti(x = W / 2, y = 700, n = 120) {
    const cols = ['#ff2d75', '#25f4ee', '#facc15', '#4ade80', '#a78bfa', '#fb923c', '#ffffff'];
    for (let i = 0; i < n && parts.length < 700; i++) {
      const a = Math.random() * Math.PI * 2, s = 500 + Math.random() * 1100;
      parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 600, r: Math.random() * 6, vr: (Math.random() - 0.5) * 14, w: 10 + Math.random() * 12, h: 6 + Math.random() * 8, c: cols[(Math.random() * cols.length) | 0], t: 0, life: 2.5 + Math.random() * 1.5 });
    }
  }

  function mega(ev) {
    if (megaQ.length < 4) megaQ.push(ev);
  }
  function showMega(ev) {
    const m = $('.mega'), u = ev.user || {}, av = m.querySelector('.av');
    av.style.backgroundImage = u.avatar ? `url("${String(u.avatar).replace(/["\\\n\r]/g, '')}")` : '';
    av.textContent = u.avatar ? '' : (u.name || '?').trim().charAt(0).toUpperCase();
    m.querySelector('.nm').textContent = u.name || 'Someone';
    m.querySelector('.gf').textContent = `sent 🎁 ${ev.gift || 'a gift'}${ev.count > 1 ? ' ×' + ev.count : ''} · ${ev.diamonds || 0} coins`;
    m.querySelector('.tag').textContent = (ev.diamonds || 0) >= 300 ? 'LEGENDARY GIFT' : 'MEGA GIFT';
    // a game can say what the gift does (HYPE.describe(ev) -> { text, good })
    let d = null; try { d = window.HYPE.describe && window.HYPE.describe(ev); } catch {}
    const fx = m.querySelector('.fx'); fx.textContent = d ? d.text : ''; fx.classList.toggle('bad', !!(d && !d.good));
    m.classList.add('on'); megaT = 2.6;
    sfx.mega(); confetti(W / 2, 960, 200);
  }

  function combo(ev) {
    const id = (ev.user && (ev.user.id || ev.user.name)) || '?';
    const c = combos.get(id);
    const n = c && now - c.t < 6 ? c.n + 1 : 1;
    combos.set(id, { n, t: now });
    if (n < 2) return;
    const el = document.createElement('div');
    el.className = 'combo';
    el.style.top = (1180 + Math.random() * 120) + 'px';
    el.innerHTML = `<small></small>×${n} COMBO!`;
    el.querySelector('small').textContent = (ev.user && ev.user.name) || '';
    root.appendChild(el); setTimeout(() => el.remove(), 1700);
    sfx.combo(Math.min(n, 10));
  }

  // ---------- public API ----------
  window.HYPE = {
    /** Every event from the bridge or the simulator. */
    feed(ev) {
      switch (ev.type) {
        case 'like': { const n = ev.count || 1; add(n); heart(Math.ceil(n / 3)); countLikes(n); break; }
        case 'comment': add(6); break;
        case 'follow': add(30); heart(3); break;
        case 'share': add(30); break;
        case 'join': add(1); break;
        case 'gift': {
          const d = ev.diamonds || 1;
          add(Math.min(400, 20 + d * 10)); heart(2); combo(ev);
          if (d >= MEGA_COINS) mega(ev);
          break;
        }
      }
    },
    /** Likes count this many times over (2 in HYPE MODE). */
    mult: () => (level === 3 ? 2 : 1),
    level: () => level,
    likes: () => likes,
    musicState: () => ({ step: musicStep, on: !!musicWant, gain: bus ? +bus.gain.value.toFixed(3) : 0, ctx: ac ? ac.state : 'none' }),
    celebrate: (x, y) => { confetti(x ?? W / 2, y ?? 800, 220); confetti(200, 1200, 80); confetti(880, 1200, 80); },
    confetti,
    /** Where the meter sits: { meterTop, meterBottom } in stage pixels. */
    layout(o) { Object.assign(opts, o); place(); },
  };

  // ---------- loop ----------
  function frame(t) {
    const dt = Math.min(0.1, (t - last) / 1000); last = t; now += dt;
    energy *= Math.exp(-dt / TAU);
    if (level === 3 && now < hypeUntil) energy = Math.max(energy, LEVELS[3].at);
    let n = lvlFor(energy);
    if (n < level && level - n === 1 && energy > LEVELS[level].at - 60) n = level; // a little hysteresis
    setLevel(n);
    const f = $('.fill'), L = LEVELS[Math.max(1, level)];
    f.style.height = (energy / MAX * 100).toFixed(1) + '%';
    f.style.background = `linear-gradient(0deg,${L.c1},${L.c2})`; f.style.color = L.c1;

    for (let i = hearts.length - 1; i >= 0; i--) {
      const h = hearts[i]; h.t += dt;
      if (h.t > h.life) { h.el.remove(); hearts.splice(i, 1); continue; }
      const k = h.t / h.life, x = h.x + Math.sin(h.ph + h.t * 3) * h.amp - k * 60, y = h.y - h.vy * h.t;
      h.el.style.transform = `translate(${x}px,${y}px) scale(${h.s * Math.min(1, h.t * 6)})`;
      h.el.style.opacity = String(1 - k * k);
    }

    g.clearRect(0, 0, W, H);
    if (opts.speedLines && level === 3) {
      for (let k = 0; k < 3; k++) if (lines.length < 60) { const a = Math.random() * Math.PI * 2; lines.push({ a, r: 380 + Math.random() * 200, v: 2600 + Math.random() * 1600, len: 120 + Math.random() * 220, t: 0 }); }
    }
    g.lineCap = 'round';
    for (let i = lines.length - 1; i >= 0; i--) {
      const l = lines[i]; l.t += dt; l.r += l.v * dt;
      if (l.r > 1400) { lines.splice(i, 1); continue; }
      const cx = W / 2, cy = 900, c = Math.cos(l.a), sn = Math.sin(l.a);
      g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 5;
      g.beginPath(); g.moveTo(cx + c * l.r, cy + sn * l.r); g.lineTo(cx + c * (l.r + l.len), cy + sn * (l.r + l.len)); g.stroke();
    }
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i]; p.t += dt;
      if (p.t > p.life || p.y > H + 40) { parts.splice(i, 1); continue; }
      p.vx *= Math.exp(-dt * 1.6); p.vy = p.vy * Math.exp(-dt * 1.6) + 1400 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt;
      g.save(); g.globalAlpha = Math.min(1, (p.life - p.t) * 2); g.translate(p.x, p.y); g.rotate(p.r);
      g.scale(1, Math.abs(Math.cos(p.t * 8 + p.r))); g.fillStyle = p.c; g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); g.restore();
    }

    if (mileT > 0) mileT -= dt; else if (mileQ.length && megaT <= 0) showMile(mileQ.shift());
    if (megaT > 0) { megaT -= dt; if (megaT <= 0) { $('.mega').classList.remove('on'); megaT = -0.4; } }
    else if (megaT < 0) megaT = Math.min(0, megaT + dt);
    else if (megaQ.length) showMega(megaQ.shift());
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
