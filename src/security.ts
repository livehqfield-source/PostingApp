import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

// Key for encrypting stored platform credentials. Set APP_SECRET in production;
// otherwise a random one is generated once and kept in data/secret.key.
function loadSecret(): string {
  if (process.env.APP_SECRET) return process.env.APP_SECRET;
  // Hosts with temporary disks would lose a generated key on every restart, making saved
  // platform passwords unreadable, so production must set APP_SECRET explicitly.
  if (process.env.NODE_ENV === "production") throw new Error("Set the APP_SECRET environment variable (a long random string) before starting LiveHQ in production.");
  const path = "data/secret.key";
  if (existsSync(path)) return readFileSync(path, "utf8").trim();
  mkdirSync("data", { recursive: true });
  const s = randomBytes(32).toString("base64url");
  writeFileSync(path, s, { mode: 0o600 });
  return s;
}
const KEY = scryptSync(loadSecret(), "livehq-credentials", 32);

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", KEY, iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), body].map((b) => b.toString("base64url")).join(".");
}
export function decrypt(blob: string): string {
  const [iv, tag, body] = blob.split(".").map((p) => Buffer.from(p, "base64url"));
  const d = createDecipheriv("aes-256-gcm", KEY, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(body), d.final()]).toString("utf8");
}

export function hashPassword(pw: string): string {
  const salt = randomBytes(16);
  const h = scryptSync(pw, salt, 64);
  return "scrypt$" + salt.toString("base64url") + "$" + h.toString("base64url");
}
export function verifyPassword(pw: string, stored: string): boolean {
  const [, salt, hash] = stored.split("$");
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, "base64url");
  const actual = scryptSync(pw, Buffer.from(salt, "base64url"), expected.length);
  return timingSafeEqual(expected, actual);
}

export const newToken = () => randomBytes(32).toString("base64url");
export const sha256 = (s: string) => createHash("sha256").update(s).digest("base64url");

/** The visitor's IP. On Cloudflare, cf-connecting-ip is set by Cloudflare and can't be faked; the first
 *  x-forwarded-for entry can (a visitor sends their own), so it's only the fallback for local and Render. */
export const clientIp = (c: { req: { header(name: string): string | undefined } }) =>
  (c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for") ?? "local").split(",")[0].trim();
