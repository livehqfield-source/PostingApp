// Free hosting plans (like Render's) put an app to sleep after ~15 minutes without visitors,
// which would stop scheduled posts. While the app is running, it visits its own public
// address every 10 minutes so it never goes idle. The GitHub workflow in
// .github/workflows/keep-alive.yml is a backup that wakes it if it ever does sleep.
// cPanel's Application Manager (Phusion Passenger) stops an idle app after about 5 minutes,
// so ping every 4 minutes there.
const DEFAULT_MINUTES = process.env.PASSENGER_APP_ENV ? 4 : 10;
const EVERY_MS = Number(process.env.KEEP_ALIVE_MINUTES ?? DEFAULT_MINUTES) * 60_000;

export function keepAliveUrl(): string | null {
  const base = process.env.KEEP_ALIVE_URL ?? process.env.RENDER_EXTERNAL_URL ?? process.env.PUBLIC_URL ?? (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : undefined);
  if (!base || process.env.KEEP_ALIVE === "off") return null;
  const url = base.replace(/\/$/, "");
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(url)) return null; // nothing to keep awake locally
  return url + "/api/ping";
}

export function startKeepAlive() {
  const url = keepAliveUrl();
  if (!url) return;
  const ping = async () => {
    try {
      const res = await fetch(url, { headers: { "user-agent": "LiveHQ keep-alive" }, signal: AbortSignal.timeout(30_000) });
      if (!res.ok) console.warn(`keep-alive: ${url} answered ${res.status}`);
    } catch (e) {
      console.warn("keep-alive: ping failed", e instanceof Error ? e.message : e);
    }
  };
  setInterval(ping, EVERY_MS);
  setTimeout(ping, Math.min(60_000, EVERY_MS));
  console.log(`keep-alive: pinging ${url} every ${EVERY_MS / 60_000} minutes`);
}
