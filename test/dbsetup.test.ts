import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// On Cloudflare a request may make at most 50 network calls, and every database statement is one.
// The first request after a deploy also runs the whole setup (migrate in src/db.ts), so the setup must
// stay well under that, or every request fails. Put new tables in one executeMultiple call instead.
test("the database setup stays well under Cloudflare's 50-calls-per-request limit", () => {
  const src = readFileSync(new URL("../src/db.ts", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("async function migrate()"), src.indexOf("const SCHEMA_KEY"));
  const calls = (body.match(/db\.execute(Multiple)?\(/g) ?? []).length + (body.match(/migrateHome\(/g) ?? []).length;
  assert.ok(calls <= 40, `migrate() makes ${calls} database calls; keep it at 40 or fewer`);
});
