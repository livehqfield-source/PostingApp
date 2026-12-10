import { test } from "node:test";
import assert from "node:assert/strict";
import { isPrivateAddress, assertPublicUrl } from "../src/rate.ts";

test("rating tool: private and internal addresses are refused", async () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1"])
    assert.equal(isPrivateAddress(ip), true, ip);
  for (const ip of ["8.8.8.8", "1.1.1.1", "2606:4700::1111"]) assert.equal(isPrivateAddress(ip), false, ip);
  for (const u of ["http://127.0.0.1/", "http://169.254.169.254/latest/", "http://[::1]/", "https://example.com:8443/", "ftp://example.com/", "http://user:pw@example.com/", "http://localhost/"])
    await assert.rejects(assertPublicUrl(u), u);
});
