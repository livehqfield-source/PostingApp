import { cfg } from "./config.js";

// Web Crypto only, so the same code runs in Node and on Cloudflare Workers.
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = (b: ArrayBuffer | Uint8Array) => {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = "";
  for (const x of u) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const unb64 = (s: string) => {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
};
export const randomBytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));
export const newToken = () => b64(randomBytes(32));
export const randomId = (n = 9) => b64(randomBytes(n));
export async function sha256(s: string) {
  return b64(await crypto.subtle.digest("SHA-256", enc.encode(s)));
}

/* Encryption of stored platform credentials (AES-256-GCM, key from APP_SECRET). */
let keyCache: { secret: string; key: Promise<CryptoKey> } | null = null;
function key(): Promise<CryptoKey> {
  const secret = cfg("APP_SECRET");
  if (!secret) throw new Error("APP_SECRET is not set. Add it as a secret (a long random string) before using LiveHQ.");
  if (keyCache?.secret !== secret) {
    keyCache = { secret, key: crypto.subtle.digest("SHA-256", enc.encode("livehq-credentials:" + secret))
      .then((raw) => crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"])) };
  }
  return keyCache.key;
}
export async function encrypt(plain: string): Promise<string> {
  const iv = randomBytes(12);
  const body = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(), enc.encode(plain));
  return "v2." + b64(iv) + "." + b64(body);
}
export async function decrypt(blob: string): Promise<string> {
  const [v, iv, body] = blob.split(".");
  if (v !== "v2") throw new Error("Saved credentials use an old format. Reconnect this account.");
  return dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, await key(), unb64(body)));
}

/* Passwords: PBKDF2-SHA256. Cloudflare's free plan allows ~10 ms of CPU per request, so the
   default is 40,000 rounds. On a paid plan set PASSWORD_ITERATIONS higher (e.g. 600000);
   older hashes are upgraded automatically at the next login. */
export const passwordIterations = () => Math.max(10_000, Number(cfg("PASSWORD_ITERATIONS") ?? 40_000) || 40_000);
async function pbkdf2(pw: string, salt: Uint8Array, iterations: number) {
  const k = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, k, 256));
}
export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16), it = passwordIterations();
  return `pbkdf2$${it}$${b64(salt)}$${b64(await pbkdf2(pw, salt, it))}`;
}
/** Returns whether the password matches, and whether the stored hash should be upgraded. */
export async function verifyPassword(pw: string, stored: string): Promise<{ ok: boolean; rehash: boolean }> {
  const [kind, it, salt, hash] = stored.split("$");
  if (kind !== "pbkdf2" || !salt || !hash) return { ok: false, rehash: false };
  const want = unb64(hash), got = await pbkdf2(pw, unb64(salt), Number(it));
  let diff = want.length ^ got.length;
  for (let i = 0; i < want.length; i++) diff |= want[i] ^ (got[i] ?? 0);
  return { ok: diff === 0, rehash: diff === 0 && Number(it) < passwordIterations() };
}
