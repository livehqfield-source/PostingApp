// Copy of presence-rater/analyzer.js (the HQ Live Chrome extension's checker), used by the website's free rating tool.
// Loaded by src/rate.ts in a sandbox that only allows fetches to public addresses.
// Core rating logic. Pure JS (no DOM) so it runs in the service worker, content script and Node tests.
(function (root) {
  const PLATFORMS = {
    facebook: { label: 'Facebook', core: true, hosts: ['facebook.com', 'fb.com'] },
    instagram: { label: 'Instagram', core: true, hosts: ['instagram.com'] },
    tiktok: { label: 'TikTok', core: true, hosts: ['tiktok.com'] },
    youtube: { label: 'YouTube', core: false, hosts: ['youtube.com'] },
    x: { label: 'X (Twitter)', core: false, hosts: ['twitter.com', 'x.com'] },
    linkedin: { label: 'LinkedIn', core: false, hosts: ['linkedin.com'] },
  };

  const JUNK_FIRST_SEGMENT = {
    facebook: ['sharer', 'sharer.php', 'share', 'share.php', 'dialog', 'plugins', 'tr', 'login', 'login.php', 'policies', 'help', 'privacy', 'legal', 'watch', 'events', 'groups', 'hashtag', 'photo.php', 'story.php', 'permalink.php'],
    instagram: ['p', 'reel', 'reels', 'explore', 'accounts', 'about', 'legal', 'developer', 'stories'],
    x: ['intent', 'share', 'home', 'search', 'hashtag', 'i', 'privacy', 'tos', 'login'],
  };

  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

  function unwrapGoogle(href) {
    try {
      const u = new URL(href);
      if (/(^|\.)google\./.test(u.hostname) && u.pathname === '/url') {
        return u.searchParams.get('q') || u.searchParams.get('url') || href;
      }
    } catch (e) { /* ignore */ }
    return href;
  }

  // Returns { platform, url } with a clean profile URL, or null if not a social profile link.
  function platformOf(href) {
    let u;
    try { u = new URL(unwrapGoogle(href)); } catch (e) { return null; }
    const host = u.hostname.toLowerCase();
    const platform = Object.keys(PLATFORMS).find((p) =>
      PLATFORMS[p].hosts.some((h) => host === h || host.endsWith('.' + h)));
    if (!platform) return null;
    const segs = u.pathname.split('/').filter(Boolean);
    if (!segs.length) return null;
    const first = segs[0].toLowerCase();
    if ((JUNK_FIRST_SEGMENT[platform] || []).includes(first)) return null;
    let path;
    switch (platform) {
      case 'facebook':
        if (first === 'profile.php') {
          const id = u.searchParams.get('id');
          if (!id) return null;
          return { platform, url: 'https://www.facebook.com/profile.php?id=' + id };
        }
        if (first === 'pages' && segs.length >= 2) path = segs.slice(0, 3).join('/');
        else path = segs[0];
        return { platform, url: 'https://www.facebook.com/' + path };
      case 'instagram':
        return { platform, url: 'https://www.instagram.com/' + segs[0] + '/' };
      case 'tiktok':
        if (!segs[0].startsWith('@')) return null;
        return { platform, url: 'https://www.tiktok.com/' + segs[0] };
      case 'youtube':
        if (segs[0].startsWith('@')) path = segs[0];
        else if (['channel', 'c', 'user'].includes(first) && segs[1]) path = segs[0] + '/' + segs[1];
        else return null;
        return { platform, url: 'https://www.youtube.com/' + path };
      case 'x':
        return { platform, url: 'https://x.com/' + segs[0] };
      case 'linkedin':
        if (!['company', 'in', 'school'].includes(first) || !segs[1]) return null;
        return { platform, url: 'https://www.linkedin.com/' + segs[0] + '/' + segs[1] };
    }
    return null;
  }

  function decodeEntities(s) {
    return s.replace(/&amp;/g, '&').replace(/&#x2F;/gi, '/').replace(/&#47;/g, '/').replace(/\\\//g, '/');
  }

  // Finds the most-linked profile per platform in a page's HTML.
  function extractSocialLinks(html, baseUrl) {
    const counts = {};
    const re = /href\s*=\s*["']([^"']+)["']/gi;
    let m;
    while ((m = re.exec(html))) {
      let href = decodeEntities(m[1]);
      try { href = new URL(href, baseUrl).href; } catch (e) { continue; }
      const hit = platformOf(href);
      if (!hit) continue;
      counts[hit.platform] = counts[hit.platform] || {};
      counts[hit.platform][hit.url] = (counts[hit.platform][hit.url] || 0) + 1;
    }
    const out = {};
    for (const p of Object.keys(counts)) {
      out[p] = Object.entries(counts[p]).sort((a, b) => b[1] - a[1])[0][0];
    }
    return out;
  }

  function parseCount(str) {
    if (str == null) return null;
    const s = String(str).trim().replace(/\s/g, '');
    const m = s.match(/^([\d.,]+)([KMB])?$/i);
    if (!m) return null;
    let numStr = m[1];
    const suffix = (m[2] || '').toUpperCase();
    if (suffix) numStr = numStr.replace(',', '.');
    else numStr = numStr.replace(/[.,](?=\d{3}(\D|$))/g, '');
    const n = parseFloat(numStr.replace(/,/g, ''));
    if (isNaN(n)) return null;
    const mult = { K: 1e3, M: 1e6, B: 1e9 }[suffix] || 1;
    return Math.round(n * mult);
  }

  function formatCount(n) {
    if (n == null) return '?';
    if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M';
    if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'K';
    return String(n);
  }

  function relativeToDays(text) {
    const m = String(text || '').match(/(\d+)\s+(second|minute|hour|day|week|month|year)s?\s+ago/i);
    if (!m) return null;
    const n = +m[1];
    const per = { second: 0, minute: 0, hour: 0, day: 1, week: 7, month: 30, year: 365 }[m[2].toLowerCase()];
    return n * per;
  }

  function metaContent(html, name) {
    const esc = name.replace(/[.*+?^${}()|[\]\\:]/g, '\\$&');
    const a = new RegExp('<meta[^>]+(?:name|property)\\s*=\\s*["\']' + esc + '["\'][^>]*content\\s*=\\s*["\']([^"\']*)["\']', 'i');
    const b = new RegExp('<meta[^>]+content\\s*=\\s*["\']([^"\']*)["\'][^>]*(?:name|property)\\s*=\\s*["\']' + esc + '["\']', 'i');
    const m = html.match(a) || html.match(b);
    return m ? decodeEntities(m[1]) : null;
  }

  function daysAgoText(d) {
    if (d == null) return null;
    if (d < 1) return 'today';
    if (d < 14) return d + ' day' + (d === 1 ? '' : 's') + ' ago';
    if (d < 60) return Math.round(d / 7) + ' weeks ago';
    if (d < 365) return Math.round(d / 30) + ' months ago';
    return Math.round(d / 365) + '+ year(s) ago';
  }

  // Pulls followers / posts / last-post age out of a profile page.
  function parseSocialPage(platform, html, nowMs) {
    const now = nowMs || Date.now();
    const data = { followers: null, posts: null, daysSinceLast: null, missing: false };
    const og = metaContent(html, 'og:description') || metaContent(html, 'description') || '';
    const num = '([\\d.,]+\\s?[KMB]?)';
    switch (platform) {
      case 'instagram': {
        if (/Sorry, this page isn(?:'|&#x27;|&#39;)t available/i.test(html)) data.missing = true;
        const m = og.match(new RegExp(num + '\\s+Followers?,\\s*' + num + '\\s+Following,\\s*' + num + '\\s+Posts', 'i'));
        if (m) { data.followers = parseCount(m[1]); data.posts = parseCount(m[3]); }
        break;
      }
      case 'facebook': {
        if (/This (content|page) isn(?:'|&#039;|&#x27;)t available/i.test(html) && !og) data.missing = true;
        const f = og.match(new RegExp(num + '\\s+(?:followers|likes)', 'i')) ||
          html.match(new RegExp(num + '\\s+followers', 'i'));
        if (f) data.followers = parseCount(f[1]);
        break;
      }
      case 'tiktok': {
        if (/Couldn(?:'|&#39;)t find this account/i.test(html)) data.missing = true;
        const f = html.match(/"followerCount"\s*:\s*(\d+)/);
        const v = html.match(/"videoCount"\s*:\s*(\d+)/);
        if (f) data.followers = +f[1];
        if (v) data.posts = +v[1];
        if (data.followers == null) {
          const m = og.match(new RegExp(num + '\\s+Followers', 'i'));
          if (m) data.followers = parseCount(m[1]);
        }
        let latest = 0, t;
        const tr = /"createTime"\s*:\s*"?(\d{10})"?/g;
        while ((t = tr.exec(html))) latest = Math.max(latest, +t[1]);
        if (latest) data.daysSinceLast = Math.max(0, Math.floor((now / 1000 - latest) / 86400));
        break;
      }
      case 'youtube': {
        const s = html.match(/"subscriberCountText"\s*:\s*\{[^}]*?"simpleText"\s*:\s*"([^"]+)"/) ||
          html.match(/([\d.,]+\s?[KMB]?)\s+subscribers/i);
        if (s) data.followers = parseCount(String(s[1]).replace(/\s*subscribers?/i, ''));
        const v = html.match(/([\d,]+)\s+videos/i);
        if (v) data.posts = parseCount(v[1]);
        const p = html.match(/"publishedTimeText"\s*:\s*\{\s*"simpleText"\s*:\s*"([^"]+)"/);
        if (p) data.daysSinceLast = relativeToDays(p[1]);
        break;
      }
      default: {
        const m = og.match(new RegExp(num + '\\s+(?:followers|Followers)', 'i'));
        if (m) data.followers = parseCount(m[1]);
      }
    }
    return data;
  }

  // 1 = bad, 5 = good.
  function scoreSocial(d) {
    if (d.missing) return 1;
    if (d.followers == null && d.posts == null && d.daysSinceLast == null) return 3; // found but details hidden
    let s;
    if (d.followers == null) s = 3;
    else if (d.followers < 100) s = 2;
    else if (d.followers < 1000) s = 3;
    else if (d.followers < 10000) s = 4;
    else s = 5;
    if (d.posts != null && d.posts < 10) s -= 1;
    if (d.daysSinceLast != null) {
      if (d.daysSinceLast > 365) s -= 2;
      else if (d.daysSinceLast > 90) s -= 1;
      else if (d.daysSinceLast <= 14) s += 1;
    }
    return clamp(s, 1, 5);
  }

  async function fetchText(url, timeoutMs) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs || 12000);
    const t0 = Date.now();
    try {
      const r = await fetch(url, { signal: ctrl.signal, credentials: 'omit', redirect: 'follow' });
      const text = await r.text();
      return { ok: r.ok, status: r.status, text, finalUrl: r.url || url, ms: Date.now() - t0 };
    } catch (e) {
      return { ok: false, status: 0, text: '', finalUrl: url, ms: Date.now() - t0, error: String(e && e.message || e) };
    } finally {
      clearTimeout(timer);
    }
  }

  async function analyzeSocial(platform, url) {
    const info = PLATFORMS[platform];
    const res = { platform, label: info.label, core: info.core, url, found: true, score: 3, verified: false, details: [] };
    const r = await fetchText(url, 12000);
    if (!r.ok) {
      if (r.status === 404 || r.status === 410) {
        res.score = 1;
        res.details.push('Profile page not found (deleted or wrong link)');
      } else {
        res.details.push('Account found, but ' + info.label + ' hides the details from automated checks');
      }
      return res;
    }
    const d = parseSocialPage(platform, r.text);
    res.score = scoreSocial(d);
    if (d.missing) { res.details.push('Profile no longer exists'); return res; }
    if (d.followers != null) res.details.push(formatCount(d.followers) + ' followers');
    if (d.posts != null) res.details.push(formatCount(d.posts) + (platform === 'tiktok' || platform === 'youtube' ? ' videos' : ' posts'));
    if (d.daysSinceLast != null) res.details.push('Last post ' + daysAgoText(d.daysSinceLast));
    res.verified = d.followers != null || d.posts != null || d.daysSinceLast != null;
    if (!res.verified) res.details.push('Account found, but details are hidden');
    return res;
  }

  function websiteChecks(html, finalUrl, ms, socialCount, nowYear) {
    const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ');
    const checks = [];
    const add = (label, ok, tip) => checks.push({ label, ok: !!ok, tip });
    const placeholder = /(coming soon|under construction|domain (is )?for sale|this domain is parked|buy this domain)/i.test(text) && text.length < 6000;
    add('Real website (not a placeholder page)', !placeholder, 'Website is just a "coming soon" or placeholder page');
    add('Secure (HTTPS)', /^https:/i.test(finalUrl), 'Website is not secure (browsers show a "Not secure" warning)');
    add('Mobile friendly', /<meta[^>]+name\s*=\s*["']viewport["']/i.test(html), 'Website may not display properly on phones');
    const title = (html.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1];
    add('Has a page title', title && title.trim().length > 2, 'Website has no proper title in Google results');
    const desc = metaContent(html, 'description');
    add('Has a Google description', desc && desc.trim().length >= 30, 'Missing the short description Google shows under your name in search results');
    const contact = /href\s*=\s*["'](tel:|mailto:)/i.test(html) || /(\+?\d[\d\s().-]{8,}\d)/.test(text) || /[\w.+-]+@[\w-]+\.[\w.]+/.test(text);
    add('Shows contact details', contact, 'No phone number or email on the homepage');
    add('Loads quickly (' + (ms / 1000).toFixed(1) + 's)', ms < 3000, 'Website is slow to load');
    add('Links to social media', socialCount > 0, 'Website doesn\'t link to your social media pages');
    add('Share preview set up', metaContent(html, 'og:title') || metaContent(html, 'og:image'), 'Links to your website look plain when shared on WhatsApp or Facebook');
    let year = 0, y;
    const yr = /(?:©|&copy;|&#169;|copyright)[^<]{0,60}?((?:19|20)\d{2})(?:\s*[-–]\s*((?:19|20)\d{2}))?/gi;
    while ((y = yr.exec(html))) year = Math.max(year, +y[1], +(y[2] || 0));
    if (year) add('Recently updated (© ' + year + ')', year >= nowYear - 1, 'Website looks like it hasn\'t been updated in a while');
    return { checks, placeholder };
  }

  const JUNK_EMAIL = /(example\.(com|org)|domain\.com|email\.com|yourdomain|sentry|wixpress|wix\.com|godaddy|cloudflare|\.(png|jpe?g|gif|webp|svg)$|^(no-?reply|donotreply))/i;

  // Emails on a page: mailto links first, then plain text.
  function extractEmails(html) {
    const found = [];
    const add = (e) => {
      e = decodeURIComponent(e).trim().replace(/^mailto:/i, '').split('?')[0].toLowerCase();
      if (/^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(e) && !JUNK_EMAIL.test(e) && !found.includes(e)) found.push(e);
    };
    let m;
    const mt = /href\s*=\s*["']mailto:([^"']+)["']/gi;
    while ((m = mt.exec(html))) { try { add(decodeEntities(m[1])); } catch (e) { /* bad encoding */ } }
    const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ');
    const tx = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
    while ((m = tx.exec(decodeEntities(text)))) add(m[0]);
    return found.slice(0, 3);
  }

  function findContactPage(html, baseUrl) {
    const re = /href\s*=\s*["']([^"'#]*(contact|kontak)[^"'#]*)["']/gi;
    let m;
    while ((m = re.exec(html))) {
      try {
        const u = new URL(decodeEntities(m[1]), baseUrl);
        if (u.hostname === new URL(baseUrl).hostname && /^https?:$/.test(u.protocol)) return u.href;
      } catch (e) { /* ignore */ }
    }
    return null;
  }

  async function analyzeWebsite(url, opts) {
    opts = opts || {};
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    let r = await fetchText(url, 15000);
    if (!r.ok && /^https:/i.test(url)) {
      const alt = await fetchText(url.replace(/^https:/i, 'http:'), 15000);
      if (alt.ok) r = alt;
    }
    const res = { url, finalUrl: r.finalUrl, score: 1, checks: [], links: {} };
    if (!r.ok) {
      res.checks.push({ label: 'Website loads', ok: false, tip: 'Website not loading (' + (r.status || 'no response') + ')' });
      return res;
    }
    res.links = extractSocialLinks(r.text, r.finalUrl);
    res.emails = extractEmails(r.text);
    if (!res.emails.length) {
      const contactUrl = findContactPage(r.text, r.finalUrl);
      if (contactUrl) {
        const c = await fetchText(contactUrl, 12000);
        if (c.ok) {
          res.emails = extractEmails(c.text);
          const more = extractSocialLinks(c.text, c.finalUrl);
          for (const [p, u] of Object.entries(more)) if (!res.links[p]) res.links[p] = u;
        }
      }
    }
    const { checks, placeholder } = websiteChecks(r.text, r.finalUrl, r.ms, Object.keys(res.links).length, new Date().getFullYear());
    res.checks = checks;
    const passed = checks.filter((c) => c.ok).length;
    res.score = placeholder ? 1 : clamp(Math.round(1 + 4 * (passed / checks.length)), 1, 5);

    if (opts.pagespeed) {
      const api = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed?strategy=mobile' +
        '&category=performance&category=seo&category=accessibility&category=best-practices' +
        '&url=' + encodeURIComponent(r.finalUrl) + (opts.psKey ? '&key=' + encodeURIComponent(opts.psKey) : '');
      const ps = await fetchText(api, 60000);
      if (ps.ok) {
        try {
          const cats = JSON.parse(ps.text).lighthouseResult.categories;
          const vals = Object.values(cats).map((c) => c.score).filter((v) => typeof v === 'number');
          const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
          const psScore = 1 + 4 * avg;
          res.pagespeed = Object.fromEntries(Object.entries(cats).map(([k, c]) => [c.title || k, Math.round(c.score * 100)]));
          res.score = placeholder ? 1 : clamp(Math.round((res.score + psScore) / 2), 1, 5);
        } catch (e) { res.pagespeedError = 'Could not read Google PageSpeed result'; }
      } else {
        res.pagespeedError = 'Google PageSpeed check failed' + (ps.status === 429 ? ' (daily limit, add an API key)' : '');
      }
    }
    return res;
  }

  function verdict(score) {
    if (score >= 4.2) return 'Strong online presence';
    if (score >= 3.2) return 'Decent, with room to improve';
    if (score >= 2.2) return 'Weak online presence';
    return 'Very weak, almost invisible online';
  }

  // website: string or null. knownSocials: list of URLs (e.g. from Google's business panel).
  async function analyzeBusiness(input, opts) {
    const { website, knownSocials = [], name, emails = [], phones = [], address = null, source = null } = input;
    const socials = {};
    for (const href of knownSocials) {
      const hit = platformOf(href);
      if (hit && !socials[hit.platform]) socials[hit.platform] = hit.url;
    }
    let site = null;
    if (website) {
      site = await analyzeWebsite(website, opts);
      for (const [p, u] of Object.entries(site.links)) if (!socials[p]) socials[p] = u;
    }
    const rows = await Promise.all(Object.keys(PLATFORMS).map((p) => {
      if (socials[p]) return analyzeSocial(p, socials[p]);
      if (PLATFORMS[p].core) return { platform: p, label: PLATFORMS[p].label, core: true, found: false, score: 1, details: ['No account found'] };
      return null;
    }));
    const socialRows = rows.filter(Boolean);
    const core = socialRows.filter((r) => r.core);
    const coreAvg = core.reduce((a, r) => a + r.score, 0) / core.length;
    const webScore = site ? site.score : 1;
    const overall = Math.round((webScore * 0.4 + coreAvg * 0.6) * 10) / 10;
    let domain = null;
    try { domain = website ? new URL(/^https?:/i.test(website) ? website : 'https://' + website).hostname.replace(/^www\./, '') : null; } catch (e) { /* ignore */ }
    if (site) delete site.links;
    return {
      name: name || domain || 'Business',
      domain,
      overall,
      verdict: verdict(overall),
      website: site,
      socials: socialRows,
      emails: [...new Set([...emails, ...((site && site.emails) || [])])].slice(0, 5),
      phones,
      address,
      source,
      checkedAt: Date.now(),
    };
  }

  root.PRESENCE = {
    PLATFORMS, platformOf, unwrapGoogle, extractSocialLinks, parseCount, formatCount, relativeToDays,
    parseSocialPage, scoreSocial, websiteChecks, extractEmails, findContactPage, analyzeWebsite, analyzeSocial, analyzeBusiness, verdict, metaContent,
  };
  if (typeof module !== 'undefined') module.exports = root.PRESENCE;
})(typeof globalThis !== 'undefined' ? globalThis : self);
