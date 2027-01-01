import { test } from "node:test";
import assert from "node:assert/strict";
import { clientIp } from "../src/security.js";

const req = (h: Record<string, string>) => ({ req: { header: (n: string) => h[n] } });

test("clientIp trusts Cloudflare's header over one a visitor can fake", () => {
  // A visitor sends their own x-forwarded-for; Cloudflare appends the real address and sets cf-connecting-ip
  assert.equal(clientIp(req({ "x-forwarded-for": "6.6.6.6, 41.1.2.3", "cf-connecting-ip": "41.1.2.3" })), "41.1.2.3");
  assert.equal(clientIp(req({ "x-forwarded-for": "10.0.0.1, 10.0.0.2" })), "10.0.0.1");
  assert.equal(clientIp(req({})), "local");
});
