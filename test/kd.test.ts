import { test } from "node:test";
import assert from "node:assert/strict";
process.env.DATABASE_PATH = ":memory:";
process.env.LIVEHQ_NO_LISTEN = "1";
const { app } = await import("../src/server.ts");

test("K/D counter: create, update with secret, read publicly", async () => {
  const mk = await app.request("/api/kd", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  assert.equal(mk.status, 200);
  const { id, secret } = await mk.json() as { id: string; secret: string };
  assert.ok(id && secret);
  const op = (o: string, s = secret) => app.request("/api/kd/" + id, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ secret: s, op: o }) });
  for (const o of ["kill", "kill", "kill", "death", "kill"]) assert.equal((await op(o)).status, 200);
  const r = await (await app.request("/api/kd/" + id)).json() as Record<string, number>;
  assert.deepEqual(r, { kills: 4, deaths: 1, streak: 1, best: 3 });
  assert.equal((await op("kill", "wrong")).status, 403);
  await op("reset");
  assert.deepEqual(await (await app.request("/api/kd/" + id)).json(), { kills: 0, deaths: 0, streak: 0, best: 0 });
  assert.equal((await app.request("/api/kd/nope123")).status, 404);
  assert.equal((await app.request(`/api/kd/${id}/kill?s=${secret}`)).status, 200);
  assert.equal((await app.request(`/api/kd/${id}/kill?s=bad`)).status, 403);
  assert.deepEqual(await (await app.request("/api/kd/" + id)).json(), { kills: 1, deaths: 0, streak: 1, best: 1 });
});
