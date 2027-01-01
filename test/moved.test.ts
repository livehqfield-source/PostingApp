import { test } from "node:test";
import assert from "node:assert/strict";
process.env.DATABASE_PATH = ":memory:";
process.env.LIVEHQ_NO_LISTEN = "1";
process.env.YTDLP_PATH = "true"; // no yt-dlp download in tests
const { movedFrom, NEW_SITE } = await import("../src/server.ts");

test("the old Render address only sends visitors on to the new one", async () => {
  const to = (p: string, method = "GET") => movedFrom(new Request("https://old.example" + p, { method }));
  assert.equal((await to("/review/abc?x=1")).headers.get("location"), NEW_SITE + "/review/abc?x=1");
  assert.equal((await to("/api/posts", "POST")).status, 308);
  assert.equal((await to("/api/health")).status, 200);
  assert.equal((await to("/link/ping")).status, 200); // except Capture's link fetcher, which runs there
});
