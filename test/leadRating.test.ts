import { test } from "node:test";
import assert from "node:assert/strict";
import { findLinks, fixes, clientEmail } from "../src/leadRating.ts";

test("findLinks sorts links by platform", () => {
  const l = findLinks("Hi, our page https://www.facebook.com/GenMedHealth and insta instagram.com/genmed, site www.genmed.co.za. Email me at a@b.com, WhatsApp wa.me/2782");
  assert.equal(l.facebook, "https://www.facebook.com/GenMedHealth");
  assert.equal(l.instagram, "https://instagram.com/genmed");
  assert.equal(l.website, "https://www.genmed.co.za");
  assert.equal(l.tiktok, undefined);
});
test("findLinks ignores emails and our own site", () => {
  assert.deepEqual(findLinks("me@shop.co.za and livehq-j0ak.onrender.com"), {});
});
test("fixes and client email", () => {
  const r = { overall: 2, verdict: "Weak", website: null, socials: [{ platform: "instagram", label: "Instagram", found: false, score: 1, verified: false, details: [] }] };
  assert.equal(fixes(r).length, 2);
  const m = clientEmail("Sam <b>", "Sam & Co", {}, r);
  assert.match(m.subject, /2\/5/);
  assert.ok(!m.html.includes("<b>,") && m.html.includes("Sam &amp; Co"));
  assert.ok(!/price|call/i.test(m.text.replace(/automatic|called/gi, "")));
});
