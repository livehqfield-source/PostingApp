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
      case 'WebcastChatMessage': return emit({ type: 'comment', user: who(d.user), text: d.comment || '' });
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
        return emit({ type: 'gift', user: who(d.user), count, diamonds: (g.diamondCount || 1) * count, gift: g.giftName || 'Gift' });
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
    start(user, onEvent) {
      user = String(user).trim().replace(/^@/, '').toLowerCase();
      const status = (connected, note) => onEvent({ type: 'status', connected, username: user, note });
      let ws = null, timer = 0, live = false;
      const again = secs => { clearTimeout(timer); timer = setTimeout(connect, secs * 1000); };
      async function connect() {
        status(false, 'connecting…');
        let tok;
        try {
          const r = await fetch('/api/tiktok/token?user=' + encodeURIComponent(user), { cache: 'no-store' });
          tok = await r.json().catch(() => ({}));
          if (!r.ok || !tok.token) { status(false, tok.error || 'no token (' + r.status + ')'); return again(r.status === 429 ? 60 : 30); }
        } catch { status(false, 'offline, retrying'); return again(15); }
        try { ws = new WebSocket(`${WS}?uniqueId=${encodeURIComponent(user)}&jwtKey=${encodeURIComponent(tok.token)}`); } catch { return again(15); }
        ws.onopen = () => { live = false; status(false, 'joining LIVE…'); };
        ws.onmessage = e => {
          if (typeof e.data !== 'string') return; // binary frames are only sent in raw mode
          let j; try { j = JSON.parse(e.data); } catch { return; }
          const list = Array.isArray(j.messages) ? j.messages : j.type ? [j] : [];
          if (!live && list.length) { live = true; status(true); }
          for (const m of list) { try { normalize(m, onEvent); } catch (err) { console.warn('TikTok event', m && m.type, err); } }
        };
        ws.onclose = e => {
          ws = null;
          const [note, wait] = CLOSE[e.code] || ['reconnecting…', 5];
          status(false, note); again(wait);
        };
      }
      connect();
      return { stop() { clearTimeout(timer); if (ws) { ws.onclose = null; ws.close(); } } };
    },
    normalize, // for tests
  };
})();
