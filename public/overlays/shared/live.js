// Shared code for HQ Live stream overlays (browser sources for TikTok LIVE Studio and OBS).
// ?tiktok=user  connects to that TikTok LIVE through the HQ app (needs a free trial or plan, like the games)
// ?twitch=name  reads that Twitch channel's public chat: messages, bits, subs and raids (no login needed)
// otherwise     plays a demo with a pretend crowd
// Looks: ?style=hq|neon|minimal|dark|light|retro|sporty|cartoon  ?color=#hex  ?holiday=christmas|newyear|valentines|easter|halloween|heritage
// Language: ?lang=en|af|zu|pt|es
(() => {
  const Q = new URLSearchParams(location.search);
  const TEXT = {
    en: { latestf: 'Latest follower', topg: 'Top gifter', lastgift: 'Latest gift', nobody: 'No one yet', startsin: 'Stream starts in', brbsub: 'Grab a drink, we\'ll be back in a moment', seeyou: 'See you next time', follow: 'Follow', support: 'Thanks for the support', backin: 'Back in', brb: 'Be right back', ending: 'Thanks for watching', followcta: 'Follow so you don\'t miss the next LIVE', likes: 'Like goal', follows: 'Follow goal', shares: 'Share goal', comments: 'Chat goal', diamonds: 'Gift goal', subs: 'Sub goal', reached: 'Goal reached!', top: 'Top gifters', followed: 'followed', shared: 'shared the LIVE', sent: 'sent', subbed: 'subscribed', raided: 'raided with', viewers: 'viewers', waiting: 'waiting for LIVE', soon: 'Starting soon', done: "We're LIVE!", thanks: 'Thank you', empty: 'Send a gift to get on the board' },
    af: { latestf: 'Nuutste volger', topg: 'Top gewer', lastgift: 'Nuutste geskenk', nobody: 'Nog niemand', startsin: 'Stroom begin oor', brbsub: 'Kry gou iets te drinke, ons is nou-nou terug', seeyou: 'Sien jou volgende keer', follow: 'Volg', support: 'Dankie vir die ondersteuning', backin: 'Terug oor', brb: 'Terug nou-nou', ending: 'Dankie dat jy gekyk het', followcta: 'Volg sodat jy nie die volgende LIVE mis nie', likes: 'Like-doel', follows: 'Volg-doel', shares: 'Deel-doel', comments: 'Klets-doel', diamonds: 'Geskenk-doel', subs: 'Sub-doel', reached: 'Doel bereik!', top: 'Top gewers', followed: 'volg nou', shared: 'het die LIVE gedeel', sent: 'het gestuur', subbed: 'het ingeteken', raided: 'het ingeval met', viewers: 'kykers', waiting: 'wag vir LIVE', soon: 'Begin binnekort', done: 'Ons is LIVE!', thanks: 'Dankie', empty: "Stuur 'n geskenk om op die bord te kom" },
    zu: { latestf: 'Umlandeli wakamuva', topg: 'Umnikeli ophezulu', lastgift: 'Isipho sakamuva', nobody: 'Akekho okwamanje', startsin: 'Ukusakaza kuqala ku', brbsub: 'Thatha isiphuzo, sizobuya maduze', seeyou: 'Sizobonana ngokuzayo', follow: 'Landela', support: 'Siyabonga ngokweseka', backin: 'Sibuya ku', brb: 'Ngizobuya manje', ending: 'Ngiyabonga ngokubukela', followcta: 'Landela ukuze ungaphuthelwa yi-LIVE elandelayo', likes: 'Umgomo wama-like', follows: 'Umgomo wabalandeli', shares: 'Umgomo wokwabelana', comments: 'Umgomo wengxoxo', diamonds: 'Umgomo wezipho', subs: 'Umgomo wama-sub', reached: 'Umgomo ufinyelelwe!', top: 'Abanikeli abaphezulu', followed: 'uyalandela', shared: 'wabelane nge-LIVE', sent: 'uthumele', subbed: 'ubhalisile', raided: 'ungene nabangu', viewers: 'ababukeli', waiting: 'silinde i-LIVE', soon: 'Kuqala maduze', done: 'Sesi-LIVE!', thanks: 'Ngiyabonga', empty: 'Thumela isipho ukuze ungene ebhodini' },
    pt: { latestf: 'Último seguidor', topg: 'Top doador', lastgift: 'Último presente', nobody: 'Ainda ninguém', startsin: 'A live começa em', brbsub: 'Vai buscar uma bebida, voltamos já', seeyou: 'Até à próxima', follow: 'Segue', support: 'Obrigado pelo apoio', backin: 'Voltamos em', brb: 'Volto já', ending: 'Obrigado por assistir', followcta: 'Segue para não perderes a próxima LIVE', likes: 'Meta de likes', follows: 'Meta de seguidores', shares: 'Meta de partilhas', comments: 'Meta de chat', diamonds: 'Meta de presentes', subs: 'Meta de subs', reached: 'Meta atingida!', top: 'Top doadores', followed: 'seguiu', shared: 'partilhou a LIVE', sent: 'enviou', subbed: 'subscreveu', raided: 'fez raid com', viewers: 'espectadores', waiting: 'à espera da LIVE', soon: 'Começa já', done: 'Estamos em LIVE!', thanks: 'Obrigado', empty: 'Envia um presente para entrar no top' },
    es: { latestf: 'Último seguidor', topg: 'Top donador', lastgift: 'Último regalo', nobody: 'Nadie aún', startsin: 'El directo empieza en', brbsub: 'Toma algo, volvemos enseguida', seeyou: 'Nos vemos la próxima', follow: 'Sigue', support: 'Gracias por el apoyo', backin: 'Volvemos en', brb: 'Vuelvo enseguida', ending: 'Gracias por ver', followcta: 'Sígueme para no perderte el próximo LIVE', likes: 'Meta de likes', follows: 'Meta de seguidores', shares: 'Meta de compartidos', comments: 'Meta de chat', diamonds: 'Meta de regalos', subs: 'Meta de subs', reached: '¡Meta alcanzada!', top: 'Top donadores', followed: 'te sigue', shared: 'compartió el LIVE', sent: 'envió', subbed: 'se suscribió', raided: 'hizo raid con', viewers: 'espectadores', waiting: 'esperando el LIVE', soon: 'Empezamos pronto', done: '¡Estamos en LIVE!', thanks: 'Gracias', empty: 'Envía un regalo para entrar al top' },
  };
  const lang = TEXT[Q.get('lang')] ? Q.get('lang') : 'en';
  const t = k => TEXT[lang][k] ?? TEXT.en[k] ?? k;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Looks
  const STYLES = ['hq', 'neon', 'minimal', 'dark', 'light', 'retro', 'sporty', 'cartoon', 'tactical', 'ranked', 'zone'];
  const HOL = {
    christmas: { a: '#e63946', b: '#2a9d8f', glyph: '❄' }, newyear: { a: '#ffd166', b: '#c0c0c0', glyph: '✦' },
    valentines: { a: '#ff4d6d', b: '#ff99ac', glyph: '♥' }, easter: { a: '#b8a1ff', b: '#8ce99a', glyph: '✿' },
    halloween: { a: '#ff7b00', b: '#8f2bff', glyph: '✶' }, heritage: { a: '#007a4d', b: '#ffb612', glyph: '★' },
  };
  const root = document.documentElement;
  let style = STYLES.includes(Q.get('style')) ? Q.get('style') : 'hq', hol = HOL[Q.get('holiday')], holName = Q.get('holiday') || '';
  const fonts = { retro: 'Press+Start+2P', sporty: 'Big+Shoulders+Display:wght@800;900', cartoon: 'Fredoka:wght@500;700', tactical: 'Saira+Stencil+One&family=Teko:wght@500;600;700', ranked: 'Saira+Stencil+One&family=Teko:wght@500;600;700', zone: 'Saira+Stencil+One&family=Teko:wght@500;600;700' };
  const loadFont = st => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@500;700;800' + (fonts[st] ? '&family=' + fonts[st] : '') + '&display=swap'; document.head.append(l); };
  const look = (st, hn) => {
    style = st; root.dataset.style = st; hol = HOL[hn]; holName = hn || '';
    if (hol) { root.dataset.holiday = hn; root.style.setProperty('--acc', hol.a); root.style.setProperty('--acc2', hol.b); }
    else { delete root.dataset.holiday; root.style.removeProperty('--acc'); root.style.removeProperty('--acc2'); }
  };
  look(style, holName); loadFont(style);
  const col = (Q.get('color') || '').replace(/[^#0-9a-fA-F]/g, '');
  // Basic (free) or Advanced. Advanced = a theme key bought for this theme (?key=&theme=), or a preview (?preview / ?demo, tagged "Preview").
  const tag = txt => { const d = document.createElement('div'); d.className = 'hq-wm'; d.textContent = txt; document.body ? document.body.append(d) : addEventListener('DOMContentLoaded', () => document.body.append(d)); };
  const ready = (async () => {
    const key = Q.get('key');
    if (key) {
      try {
        const j = await (await fetch('/api/overlays/key?k=' + encodeURIComponent(key) + '&theme=' + encodeURIComponent(Q.get('theme') || ''), { cache: 'no-store' })).json();
        if (j.ok) { if (j.style !== style) loadFont(j.style); look(j.style, j.holiday); return 'key'; }
      } catch { /* offline: fall back to Basic */ }
    }
    return Q.has('basic') ? '' : Q.has('preview') || Q.has('demo') ? 'preview' : '';
  })().then(mode => {
    if (mode) { root.classList.add('pro'); if (/^#?[0-9a-fA-F]{6}$/.test(col)) root.style.setProperty('--acc', col[0] === '#' ? col : '#' + col); }
    if (mode !== 'key') tag(mode === 'preview' ? 'Preview' : 'HQ Live');
    if (window.HQ) HQ.glyph = mode && hol ? hol.glyph : '';
    document.querySelectorAll('[data-glyph]').forEach(el => { el.dataset.glyph = mode && hol ? hol.glyph : ''; });
    return !!mode;
  });
  if (Q.has('preview')) root.classList.add('preview');
  // Scale with the canvas: about 1x in a small window, about 1.8x on a 1080 x 1920 or 1920 x 1080 source. ?zoom=1.2 overrides.
  const zoom = () => root.style.setProperty('--z', parseFloat(Q.get('zoom')) > 0 ? Math.min(parseFloat(Q.get('zoom')), 5) : Math.max(1, Math.min(innerWidth, innerHeight) / 600));
  zoom(); addEventListener('resize', zoom);

  const HQ_SECS = () => { const v = parseFloat(Q.get('seconds')); return v > 0 ? v : 4; };
  // Demo crowd
  const NAMES = ['Lerato', 'Sipho', 'Ama', 'Thabo', 'Zanele', 'Kai', 'Mia', 'Neo', 'Jaden', 'Naledi', 'Luca', 'Aisha', 'Pieter', 'Zoe', 'Bongani', 'Chloe', 'Musa', 'Lina', 'Tumi', 'Ethan'];
  const SAYS = ['hello from Joburg!', 'lets goooo', 'first time here', 'this is so fun', 'W stream', 'love the vibes', 'who else is from Durban?', 'tap tap tap', 'GG', 'hi everyone', 'how long are you live?', 'sending love'];
  const GIFTS = [['Rose', 1], ['Rose', 1], ['Finger Heart', 5], ['Perfume', 20], ['Doughnut', 30], ['Confetti', 100], ['Hand Hearts', 100], ['Galaxy', 1000]];
  const pick = a => a[Math.random() * a.length | 0];
  const demoUser = () => { const n = pick(NAMES) + (Math.random() < .4 ? '_' + (Math.random() * 99 | 0) : ''); return { id: n, name: n, handle: n.toLowerCase(), avatar: '' }; };
  function demo(on) {
    on({ type: 'status', connected: true, demo: true });
    // ?test=follow|gift|share|sub|raid|comment: repeat just that event every few seconds (alert previews)
    const test = Q.get('test');
    if (test) {
      const fire = () => { const user = demoUser(); on(test === 'gift' ? { type: 'gift', user, gift: pick(GIFTS.slice(2))[0], count: 1, diamonds: 30 } : test === 'sub' ? { type: 'sub', user, months: 3 } : test === 'raid' ? { type: 'raid', user, count: 42 } : test === 'comment' ? { type: 'comment', user, text: pick(SAYS) } : { type: test, user }); };
      setTimeout(fire, 300); setInterval(fire, Math.max(2500, (HQ_SECS() + 1.2) * 1000)); return;
    }
    const tick = () => {
      const r = Math.random(), user = demoUser();
      if (r < .5) on({ type: 'like', user, count: 1 + (Math.random() * 15 | 0) });
      else if (r < .75) on({ type: 'comment', user, text: pick(SAYS) });
      else if (r < .84) on({ type: 'follow', user });
      else if (r < .9) on({ type: 'share', user });
      else { const [gift, d] = pick(GIFTS), count = d < 10 && Math.random() < .5 ? 1 + (Math.random() * 9 | 0) : 1; on({ type: 'gift', user, gift, count, diamonds: d * count }); }
      setTimeout(tick, 250 + Math.random() * 900);
    };
    // open with a little activity so every overlay has something to show straight away
    [['gift', 'Rose', 1, 5], ['follow'], ['gift', 'Doughnut', 30, 1], ['comment'], ['gift', 'Finger Heart', 5, 3], ['follow'], ['comment'], ['like']].forEach(([type, gift, d, count], i) => setTimeout(() => {
      const user = demoUser();
      if (type === 'gift') on({ type, user, gift, count, diamonds: d * count }); else if (type === 'comment') on({ type, user, text: pick(SAYS) }); else if (type === 'like') on({ type, user, count: 12 }); else on({ type, user });
    }, 150 + i * 180));
    setTimeout(tick, 1800);
    setInterval(() => on({ type: 'viewers', count: 80 + (Math.random() * 60 | 0) }), 5000);
  }

  // Twitch public chat (anonymous, read-only)
  function twitch(channel, on) {
    channel = channel.replace(/^#/, '').toLowerCase().replace(/[^a-z0-9_]/g, '');
    let ws, wait = 2;
    const tags = s => Object.fromEntries(s.slice(1).split(';').map(p => { const i = p.indexOf('='); return [p.slice(0, i), p.slice(i + 1).replace(/\\s/g, ' ')]; }));
    const connect = () => {
      on({ type: 'status', connected: false, note: 'connecting…' });
      ws = new WebSocket('wss://irc-ws.chat.twitch.tv:443');
      ws.onopen = () => { ws.send('CAP REQ :twitch.tv/tags twitch.tv/commands'); ws.send('PASS SCHMOOPIIE'); ws.send('NICK justinfan' + (10000 + Math.random() * 80000 | 0)); ws.send('JOIN #' + channel); };
      ws.onmessage = e => {
        for (const line of String(e.data).split('\r\n')) {
          if (!line) continue;
          if (line.startsWith('PING')) { ws.send('PONG :tmi.twitch.tv'); continue; }
          const m = line.match(/^(@\S+ )?:(\S+) (\S+)(?: #\S+)?(?: :(.*))?$/); if (!m) continue;
          const tg = m[1] ? tags(m[1].trim()) : {}, cmd = m[3], text = m[4] || '';
          const login = (m[2].split('!')[0] || '').toLowerCase();
          const user = { id: tg['user-id'] || login, name: tg['display-name'] || tg.login || login, handle: tg.login || login, avatar: '', color: tg.color || '' };
          if (cmd === 'JOIN' || cmd === 'ROOMSTATE') { wait = 2; on({ type: 'status', connected: true, username: channel }); }
          else if (cmd === 'PRIVMSG') {
            if (+tg.bits) on({ type: 'gift', user, gift: 'Bits', count: +tg.bits, diamonds: +tg.bits });
            on({ type: 'comment', user, text });
          } else if (cmd === 'USERNOTICE') {
            const id = tg['msg-id'] || '';
            if (/sub|resub|subgift|submysterygift/.test(id)) on({ type: 'sub', user, months: +tg['msg-param-cumulative-months'] || 1, count: +tg['msg-param-mass-gift-count'] || 1 });
            else if (id === 'raid') on({ type: 'raid', user, count: +tg['msg-param-viewerCount'] || 0 });
          }
        }
      };
      ws.onclose = () => { on({ type: 'status', connected: false, note: 'reconnecting…' }); setTimeout(connect, (wait = Math.min(wait * 2, 60)) * 1000); };
    };
    connect();
  }

  // Small status pill: only shows while a real LIVE is not connected (never in demo)
  let pill;
  function status(ev) {
    if (ev.demo) return;
    if (!pill) { pill = document.createElement('div'); pill.className = 'hq-status'; document.body.append(pill); }
    pill.textContent = ev.connected ? '' : (ev.note || t('waiting'));
    pill.hidden = !!ev.connected;
  }

  function start(on) {
    const wrap = ev => { if (ev.type === 'status') status(ev); try { on(ev); } catch (err) { console.warn('overlay', err); } };
    const tk = Q.get('tiktok'), tw = Q.get('twitch');
    if (tk && !Q.has('demo') && window.TikTokCloud) return TikTokCloud.start(tk, wrap);
    if (tw && !Q.has('demo')) return twitch(tw, wrap);
    return demo(wrap);
  }

  const fmt = n => Math.round(n).toLocaleString('en-US');
  const initial = u => esc((u?.name || '?').trim().slice(0, 1).toUpperCase());
  const avatar = u => u?.avatar && /^https:\/\//.test(u.avatar) ? `<img class="av" src="${esc(u.avatar)}" alt="" referrerpolicy="no-referrer">` : `<span class="av">${initial(u)}</span>`;
  window.HQ = { Q, t, esc, start, fmt, avatar, num: (k, d) => { const v = parseFloat(Q.get(k)); return isFinite(v) && v > 0 ? v : d; }, str: (k, d) => (Q.get(k) || d).slice(0, 80), glyph: '', ready, pro: () => root.classList.contains('pro') };
})();
