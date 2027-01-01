// Cloud connection to a TikTok LIVE, with no bridge on your computer. A game page opened with
// ?tiktok=yourname asks the HQ app (same site) for a short-lived Euler Stream token for that
// username, connects to Euler Stream's WebSocket and turns its messages into the same events
// the bridge sends: comment, like, follow, share, join, gift, viewers, status.
(() => {
  const WS = 'wss://ws.eulerstream.com';
  const who = u => ({
    id: String(u?.idStr || u?.userId || u?.uniqueId || Math.random()),
    name: u?.nickname || u?.uniqueId || 'viewer',
    handle: u?.uniqueId || '',
    avatar: u?.profilePicture?.url?.[0] || u?.profilePicture?.urls?.[0] || '',
  });
  // Euler Stream close codes worth explaining on screen, and how long to wait before trying again
  const CLOSE = {
    4404: ['waiting for LIVE', 15], 4005: ['LIVE ended', 20], 4006: ['reconnecting…', 3], 4500: ['reconnecting…', 5],
    4429: ['too many connections, retrying', 30], 4401: ['key not accepted', 60], 4403: ['username not allowed', 60],
    4400: ['bad username', 60], 4555: ['reconnecting…', 2], 4556: ['TikTok busy, retrying', 15], 4557: ['TikTok busy, retrying', 15],
  };

  function normalize(m, emit) {
    const d = m && m.data; if (!d) return;
    switch (m.type) {
      case 'WebcastChatMessage': return emit({ type: 'comment', user: who(d.user), text: d.comment || '', id: String(d.common?.msgId || d.msgId || '') });
      case 'WebcastLikeMessage': return emit({ type: 'like', user: who(d.user), count: d.likeCount || 1 });
      case 'WebcastSocialMessage': {
        const key = String(d.common?.displayText?.key || d.action || '');
        if (key.includes('follow')) return emit({ type: 'follow', user: who(d.user) });
        if (key.includes('share')) return emit({ type: 'share', user: who(d.user) });
        return;
      }
      case 'WebcastMemberMessage': return emit({ type: 'join', user: who(d.user) });
      case 'WebcastRoomUserSeqMessage': return emit({ type: 'viewers', count: Number(d.viewerCount || d.totalUser || 0) });
      case 'WebcastGiftMessage': {
        const g = d.giftDetails || {};
        // Streakable gifts (type 1) send many updates while the combo runs; only count the final one.
        if (g.giftType === 1 && !d.repeatEnd) return;
        const count = d.repeatCount || 1;
        return emit({ type: 'gift', user: who(d.user), count, diamonds: (g.diamondCount || 1) * count, gift: g.giftName || 'Gift', image: g.giftImage?.giftPictureUrl || d.gift?.image?.url?.[0] || '' });
      }
      case 'WebcastControlMessage': {
        const a = d.action;
        if (a === 3 || a === 4 || /END|SUSPEND/i.test(String(a))) emit({ type: 'status', connected: false, note: 'LIVE ended' });
        return;
      }
      case 'roomInfo': return emit({ type: 'status', connected: true });
      case 'room.status': {
        const s = d.state;
        if (s === 'connected') emit({ type: 'status', connected: true });
        else if (s === 'offline' || s === 'ended') emit({ type: 'status', connected: false, note: s === 'ended' ? 'LIVE ended' : 'waiting for LIVE' });
        return;
      }
    }
  }

  window.TikTokCloud = {
    /** Connects to @user's LIVE and calls onEvent(ev) for every event; reconnects by itself. */
    start(user, onEvent, opts = {}) {
      user = String(user).trim().replace(/^@/, '').toLowerCase();
      // LIVE stats for HQ's Creators page: running totals for this session, sent about once a minute while live.
      const sid = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
      const ov = (location.pathname.match(/\/overlays\/([a-z0-9-]+)/) || [])[1];
      const game = opts.game || (ov ? 'overlay-' + ov : (location.pathname.match(/\/tiktok\/([a-z0-9-]+)/) || [])[1] || 'game');
      const tot = { viewers: 0, likes: 0, comments: 0, gifts: 0, diamonds: 0, follows: 0, shares: 0 }, seen = new Set();
      const inner = onEvent;
      onEvent = ev => {
        try {
          if (ev.user && ev.user.id && seen.size < 100000) seen.add(ev.user.id);
          if (ev.type === 'like') tot.likes += ev.count || 1;
          else if (ev.type === 'comment') tot.comments++;
          else if (ev.type === 'gift') { tot.gifts += ev.count || 1; tot.diamonds += ev.diamonds || 0; }
          else if (ev.type === 'follow') tot.follows++;
          else if (ev.type === 'share') tot.shares++;
          else if (ev.type === 'viewers') tot.viewers = Math.max(tot.viewers, ev.count || 0);
        } catch { /* stats never break the game */ }
        inner(ev);
      };
      const beat = () => { if (!live) return; try { fetch('/api/tiktok/beat', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ user, game, sid, ...tot, players: seen.size }) }).catch(() => {}); } catch { } };
      const beatTimer = setInterval(beat, 60000);
      const status = (connected, note) => onEvent({ type: 'status', connected, username: user, note });
      let ws = null, timer = 0, live = false;
      const again = secs => { clearTimeout(timer); timer = setTimeout(connect, secs * 1000); };
      async function connect() {
        status(false, 'connecting…');
        let tok;
        try {
          const k = new URLSearchParams(location.search).get('key');
          const r = await fetch('/api/tiktok/token?user=' + encodeURIComponent(user) + '&game=' + encodeURIComponent(game) + (k ? '&key=' + encodeURIComponent(k) : '') + (opts.code ? '&code=' + encodeURIComponent(opts.code) : ''), { cache: 'no-store' });
          tok = await r.json().catch(() => ({}));
          if (!r.ok || !tok.token) { status(false, tok.error || 'no token (' + r.status + ')'); return again(r.status === 429 ? 60 : 30); }
        } catch { status(false, 'offline, retrying'); return again(15); }
        try { ws = new WebSocket(`${WS}?uniqueId=${encodeURIComponent(user)}&jwtKey=${encodeURIComponent(tok.token)}`); } catch { return again(15); }
        ws.onopen = () => { live = false; status(false, 'joining LIVE…'); };
        ws.onmessage = e => {
          if (typeof e.data !== 'string') return; // binary frames are only sent in raw mode
          let j; try { j = JSON.parse(e.data); } catch { return; }
          const list = Array.isArray(j.messages) ? j.messages : j.type ? [j] : [];
          if (!live && list.length) { live = true; status(true); setTimeout(beat, 5000); }
          for (const m of list) { try { normalize(m, onEvent); } catch (err) { console.warn('TikTok event', m && m.type, err); } }
        };
        ws.onclose = e => {
          ws = null;
          const [note, wait] = CLOSE[e.code] || ['reconnecting…', 5];
          status(false, note); again(wait);
        };
      }
      connect();
      return { stop() { beat(); clearInterval(beatTimer); clearTimeout(timer); if (ws) { ws.onclose = null; ws.close(); } } };
    },
    normalize, // for tests
  };
})();
