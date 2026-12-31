import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_PATH = ":memory:";
process.env.LIVEHQ_NO_LISTEN = "1";
delete process.env.ANTHROPIC_API_KEY;
const { app } = await import("../src/server.ts");
const { run } = await import("../src/db.ts");
const { deps, twilioSignature } = await import("../src/ringza.ts");
const { szDeps } = await import("../src/slotza.ts");
const { DEFAULT_PROFILE } = await import("../src/ringzaEngine.ts");

// Monday 4 January 2027, 07:00 in South Africa
const MON_7AM = Date.parse("2027-01-04T05:00:00Z");
deps.now = () => MON_7AM;
szDeps.now = () => MON_7AM;
const sent: { to: string; from: string; body: string }[] = [];
deps.send = async (to, from, body) => { sent.push({ to, from, body }); return true; };
deps.aiAnswer = async () => null;

function client(base: string, ip: string) {
  let cookie = "";
  return async (method: string, path: string, body?: unknown) => {
    const res = await app.fetch(new Request("http://localhost" + base + path, { method, headers: { "content-type": "application/json", "x-forwarded-for": ip, cookie }, body: body === undefined ? undefined : JSON.stringify(body) }));
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: res.status, json: (await res.json().catch(() => null)) as any };
  };
}
const HOURS = DEFAULT_PROFILE.hours;
const SZ = { kind: "salon", address: "4 Oak St, Bellville", hours: HOURS, services: [{ name: "Haircut", minutes: 45, price: "R150" }, { name: "Nails", minutes: 60, price: "R200" }], slot_minutes: 60, notice_hours: 2, days_ahead: 14 };

test("Slotza on its own: settings, the public booking page, no double bookings, the customer's cancel link", async () => {
  const mia = client("/api/slotza", "10.8.0.1"), pub = client("/api/slotza/public", "10.8.0.2");
  assert.equal((await mia("GET", "/state")).status, 401);
  assert.equal((await mia("POST", "/signup", { name: "Mia", business: "Mia's Nails & Hair", email: "mia@nails.example", password: "goodpassword" })).status, 200);
  let st = (await mia("GET", "/state")).json;
  assert.equal(st.business.slug, "mia-s-nails-hair");
  assert.equal(st.ringza.linked, false);
  assert.equal((await mia("PUT", "/settings", { name: "Mia's Nails & Hair", phone: "082 111 2222", slug: "mias-nails", profile: SZ })).status, 200);
  assert.equal((await mia("PUT", "/settings", { name: "x", phone: "", slug: "a b", profile: SZ })).status, 400, "bad link name");

  const page = await pub("GET", "/b/mias-nails");
  assert.equal(page.status, 200);
  assert.equal(page.json.services[1].name, "Nails");
  assert.equal((await pub("GET", "/b/nobody-here")).status, 404);
  const slots = (await pub("GET", "/b/mias-nails/slots?service=1&day=2027-01-04")).json;
  assert.equal(slots.slots[0], "2027-01-04T09:00", "2 hours' notice");
  assert.ok(!slots.days.includes("2027-01-10"), "closed on Sunday");

  // Time off removes times
  assert.equal((await mia("POST", "/blocks", { start: "2027-01-04T09:00", end: "2027-01-04T11:00", reason: "Dentist" })).status, 200);
  assert.equal((await pub("GET", "/b/mias-nails/slots?service=1&day=2027-01-04")).json.slots[0], "2027-01-04T11:00");

  const book = await pub("POST", "/b/mias-nails/book", { service: 1, start: "2027-01-04T11:00", name: "Lerato", phone: "083 444 5555", email: "", note: "" });
  assert.equal(book.status, 200, JSON.stringify(book.json));
  assert.equal(book.json.booking.when, "Mon 4 Jan, 11:00");
  assert.equal((await pub("POST", "/b/mias-nails/book", { service: 0, start: "2027-01-04T11:00", name: "Sam", phone: "083 444 6666" })).status, 409, "taken");
  assert.equal((await pub("POST", "/b/mias-nails/book", { service: 0, start: "2027-01-04T07:30", name: "Sam", phone: "083 444 6666" })).status, 400, "too soon / not offered");
  assert.equal((await pub("POST", "/b/mias-nails/book", { service: 0, start: "2027-01-10T09:00", name: "Sam", phone: "083 444 6666" })).status, 400, "closed");
  assert.equal(sent.length, 0, "not linked to Ringza: nothing is texted");

  // The owner adds a phoned-in booking; clashes need "save anyway"
  assert.equal((await mia("POST", "/bookings", { name: "Walk-in", service: "Haircut", start: "2027-01-04T11:30", minutes: 45 })).status, 409);
  assert.equal((await mia("POST", "/bookings", { name: "Walk-in", service: "Haircut", start: "2027-01-04T11:30", minutes: 45, force: true })).status, 200);
  st = (await mia("GET", "/state")).json;
  assert.deepEqual(st.bookings.map((b: any) => `${b.start} ${b.name} ${b.source}`), ["2027-01-04T11:00 Lerato online", "2027-01-04T11:30 Walk-in manual"]);

  // The customer's own link
  const man = await pub("GET", "/manage/" + book.json.manage);
  assert.equal(man.json.status, "booked");
  assert.equal((await pub("GET", "/manage/wrong")).status, 404);
  assert.equal((await pub("POST", `/manage/${book.json.manage}/cancel`, {})).status, 200);
  assert.equal((await pub("GET", "/manage/" + book.json.manage)).json.status, "cancelled");
});

test("Ringza + Slotza: one calendar, Ringza books into Slotza, online bookings get a text from the Ringza number", async () => {
  process.env.TWILIO_ACCOUNT_SID = "ACtest";
  process.env.TWILIO_AUTH_TOKEN = "test-token";
  sent.length = 0;
  const rz = client("/api/ringza", "10.8.1.1"), pub = client("/api/slotza/public", "10.8.1.2");
  await rz("POST", "/signup", { name: "Ben", business: "Ben's Barber", email: "ben@barber.example", password: "goodpassword" });
  const profile = { ...DEFAULT_PROFILE, kind: "salon", owner_name: "Ben", services: [{ name: "Fade", minutes: 30, price: "R120" }], slot_minutes: 30 };
  await rz("PUT", "/profile", { name: "Ben's Barber", owner_phone: "082 777 0000", profile });
  await run("UPDATE rz_businesses SET number='+27215550199' WHERE name=?", "Ben's Barber");

  // A booking made in Ringza before linking moves to Slotza
  await rz("POST", "/sim/call", { phone: "084 000 0001" }); // test chats don't move
  const hook = (path: string, params: Record<string, string>) => {
    const url = "http://localhost/hooks/ringza/" + path;
    return app.fetch(new Request(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": twilioSignature(url, params, "test-token") }, body: new URLSearchParams(params).toString() }));
  };
  const text = (from: string, Body: string) => hook("sms", { From: from, To: "+27215550199", Body });
  for (const t of ["book", "1", "Kabelo"]) await text("+27831110001", t);
  assert.match(sent.at(-1)!.body, /You're booked, Kabelo! Fade on Mon 4 Jan, 09:00/);

  // Create Slotza from Ringza: same login, same hours and services
  const made = await rz("POST", "/slotza/create", {});
  assert.equal(made.status, 200, JSON.stringify(made.json));
  assert.equal(made.json.moved, 1);
  assert.equal((await rz("POST", "/slotza/create", {})).status, 409);
  let st = (await rz("GET", "/state")).json;
  assert.equal(st.slotza.linked, true);
  const slug = st.slotza.slug;
  const sz = client("/api/slotza", "10.8.1.3");
  assert.equal((await sz("POST", "/login", { email: "ben@barber.example", password: "goodpassword" })).status, 200, "same password works in Slotza");
  let s2 = (await sz("GET", "/state")).json;
  assert.equal(s2.ringza.linked, true);
  assert.equal(s2.business.profile.services[0].name, "Fade");
  assert.deepEqual(s2.bookings.map((b: any) => `${b.start} ${b.name} ${b.source}`), ["2027-01-04T09:00 Kabelo ringza"]);
  assert.deepEqual(st.bookings.filter((b: any) => !b.sim).map((b: any) => b.id.slice(0, 3)), ["szb"], "Ringza shows Slotza's bookings");

  // Online booking: the customer and Ben get texts from the Ringza number
  sent.length = 0;
  const ob = await pub("POST", `/b/${slug}/book`, { service: 0, start: "2027-01-04T09:30", name: "Zanele", phone: "083 222 0002" });
  assert.equal(ob.status, 200, JSON.stringify(ob.json));
  assert.deepEqual(sent.map((m) => [m.to, m.from]), [["+27832220002", "+27215550199"], ["+27827770000", "+27215550199"]]);
  assert.match(sent[0].body, /You're booked: Fade on Mon 4 Jan, 09:30 with Ben's Barber/);
  assert.match(sent[1].body, /New online booking: Zanele/);
  assert.ok((await rz("GET", "/state")).json.convos.some((c: any) => c.phone === "+27832220002"), "the text shows in Ringza's inbox");

  // Ringza won't offer Slotza's taken times; time off set in Slotza counts too
  await sz("POST", "/blocks", { start: "2027-01-04T10:00", end: "2027-01-04T12:00", reason: "Supplier" });
  sent.length = 0;
  await text("+27831110003", "book");
  assert.match(sent.at(-1)!.body, /1\) Mon 4 Jan, 12:00\n2\) Mon 4 Jan, 12:30\n3\) Mon 4 Jan, 13:00/);
  await text("+27831110003", "1");
  await text("+27831110003", "Thabo");
  s2 = (await sz("GET", "/state")).json;
  assert.ok(s2.bookings.some((b: any) => b.name === "Thabo" && b.start === "2027-01-04T12:00" && b.source === "ringza"), "Ringza booked into Slotza");

  // The online customer texts CANCEL to the Ringza number: it cancels the Slotza booking
  await text("+27832220002", "cancel");
  s2 = (await sz("GET", "/state")).json;
  assert.equal(s2.bookings.find((b: any) => b.name === "Zanele").status, "cancelled");

  // Changing hours in Ringza changes them in Slotza (one set of details)
  await rz("PUT", "/profile", { name: "Ben's Barber", owner_phone: "082 777 0000", profile: { ...profile, slot_minutes: 60, hours: { ...profile.hours, sat: null } } });
  s2 = (await sz("GET", "/state")).json;
  assert.equal(s2.business.profile.hours.sat, null);
  assert.equal(s2.business.profile.slot_minutes, 60);

  // Ringza cancels a Slotza booking and tells the customer
  const thabo = (await rz("GET", "/state")).json.bookings.find((b: any) => b.name === "Thabo");
  sent.length = 0;
  assert.equal((await rz("POST", `/bookings/${thabo.id}/cancel`, { tell: true })).status, 200);
  assert.match(sent[0].body, /had to cancel your Fade/);

  // Linking someone else's Slotza needs its password; unlinking keeps bookings in Slotza
  assert.equal((await rz("POST", "/slotza/link", { email: "mia@nails.example", password: "wrong" })).status, 401);
  assert.equal((await rz("POST", "/slotza/unlink", {})).status, 200);
  assert.equal((await rz("GET", "/state")).json.slotza.linked, false);
  assert.equal((await sz("GET", "/state")).json.bookings.length, 3);
  assert.equal((await rz("POST", "/slotza/link", { email: "ben@barber.example", password: "goodpassword" })).status, 200, "link again");
  delete process.env.TWILIO_ACCOUNT_SID; delete process.env.TWILIO_AUTH_TOKEN;
});
