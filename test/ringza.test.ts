import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_PATH = ":memory:";
process.env.LIVEHQ_NO_LISTEN = "1";
delete process.env.ANTHROPIC_API_KEY;
const { app } = await import("../src/server.ts");
const { run } = await import("../src/db.ts");
const { deps, twilioSignature, e164 } = await import("../src/ringza.ts");
const { freeSlots, readPref, matchFaq, DEFAULT_PROFILE, saNow } = await import("../src/ringzaEngine.ts");

// Monday 4 January 2027, 07:00 in South Africa (05:00 UTC)
const MON_7AM = Date.parse("2027-01-04T05:00:00Z");
deps.now = () => MON_7AM;
const sent: { to: string; from: string; body: string }[] = [];
deps.send = async (to, from, body) => { sent.push({ to, from, body }); return true; };
let aiReply: string | null = null;
deps.aiAnswer = async () => aiReply;

function owner(ip: string) {
  let cookie = "";
  return async (method: string, path: string, body?: unknown) => {
    const res = await app.fetch(new Request("http://localhost/api/ringza" + path, { method, headers: { "content-type": "application/json", "x-forwarded-for": ip, cookie }, body: body === undefined ? undefined : JSON.stringify(body) }));
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: res.status, json: (await res.json().catch(() => null)) as any };
  };
}
const PROFILE = {
  ...DEFAULT_PROFILE, kind: "salon", owner_name: "Sandy", address: "12 Main Rd, Durbanville",
  services: [{ name: "Haircut", minutes: 45, price: "R150" }, { name: "Colour", minutes: 120, price: "from R650" }],
  faq: [{ q: "Is there parking?", a: "Yes, free parking right outside." }],
};
async function lastOut(o: ReturnType<typeof owner>, convo: string) {
  const msgs = (await o("GET", "/convo/" + convo)).json.msgs as { dir: string; body: string }[];
  return msgs.filter((m) => m.dir === "out").map((m) => m.body);
}

test("phone numbers, preferences, free times and FAQ matching", () => {
  assert.equal(e164("082 123 4567"), "+27821234567");
  assert.equal(e164("+27 21 555 0100"), "+27215550100");
  assert.equal(e164("27821234567"), "+27821234567");
  assert.equal(e164("12345"), undefined);
  const nowL = saNow(MON_7AM);
  assert.deepEqual(readPref("tomorrow afternoon", nowL), { day: "2027-01-05", part: "afternoon" });
  assert.deepEqual(readPref("friday at 3", nowL), { day: "2027-01-08", hour: 15 });
  assert.equal(readPref("can i come 10am", nowL).hour, 10);
  const p = { ...DEFAULT_PROFILE };
  assert.deepEqual(freeSlots(p, [], nowL, 60), ["2027-01-04T09:00", "2027-01-04T10:00", "2027-01-04T11:00"], "2 hours' notice from 07:00");
  assert.deepEqual(freeSlots(p, [{ start: "2027-01-04T09:30", minutes: 60 }], nowL, 60), ["2027-01-04T11:00", "2027-01-04T12:00", "2027-01-04T13:00"], "no clashes");
  assert.deepEqual(freeSlots(p, [], nowL, 60, { day: "2027-01-09" }), ["2027-01-09T08:00", "2027-01-09T09:00", "2027-01-09T10:00"], "Saturday until 12:00");
  assert.deepEqual(freeSlots(p, [], nowL, 60, { day: "2027-01-10" }), [], "closed on Sunday");
  assert.equal(matchFaq(PROFILE.faq, "hi do you have parking there?")?.a, "Yes, free parking right outside.");
  assert.equal(matchFaq(PROFILE.faq, "what's your wifi password"), undefined);
});

test("a missed call is texted back, questions are answered and the customer books by text", async () => {
  const sandy = owner("10.7.0.1");
  assert.equal((await sandy("GET", "/state")).status, 401);
  assert.equal((await sandy("POST", "/signup", { name: "Sandy Mare", business: "Sandy's Salon", email: "sandy@salon.example", password: "goodpassword" })).status, 200);
  assert.equal((await sandy("PUT", "/profile", { name: "Sandy's Salon", owner_phone: "082 000 1111", profile: { ...PROFILE, hours: { ...PROFILE.hours, mon: ["17:00", "08:00"] } } })).status, 400, "closing before opening");
  assert.equal((await sandy("PUT", "/profile", { name: "Sandy's Salon", owner_phone: "082 000 1111", profile: PROFILE })).status, 200);

  // Try it: a missed call from Thandi
  const call = await sandy("POST", "/sim/call", { phone: "083 555 0101" });
  assert.equal(call.status, 200);
  const cid = call.json.convo;
  assert.match((await lastOut(sandy, cid))[0], /Sandy's Salon\. Sorry we missed your call/);
  await sandy("POST", "/sim/call", { phone: "083 555 0101" });
  assert.equal((await lastOut(sandy, cid)).length, 1, "a second missed call within 10 minutes isn't texted again");

  const say = async (text: string, phone = "083 555 0101") => { const r = await sandy("POST", "/sim/text", { phone, text }); assert.equal(r.status, 200, JSON.stringify(r.json)); return (await lastOut(sandy, r.json.convo)).at(-1)!; };
  assert.match(await say("Hi how much is a haircut?"), /1\) Haircut \(R150\)\n2\) Colour \(from R650\)/);
  assert.equal(await say("Is there parking?"), "Yes, free parking right outside.");
  assert.match(await say("what are your hours"), /Mon-Fri 08:00-17:00, Sat 08:00-12:00, Sun closed/);
  assert.match(await say("Can I book please"), /What would you like to book\?/);
  const slots = await say("1");
  assert.match(slots, /Haircut: here are the next open times:\n1\) Mon 4 Jan, 09:00\n2\) Mon 4 Jan, 10:00\n3\) Mon 4 Jan, 11:00/);
  assert.match(await say("tomorrow afternoon"), /1\) Tue 5 Jan, 12:00/);
  assert.match(await say("2"), /Great, Tue 5 Jan, 13:00\. What name/);
  assert.match(await say("it's thandi mokoena"), /You're booked, Thandi! Haircut on Tue 5 Jan, 13:00 with Sandy's Salon, 12 Main Rd, Durbanville/);

  let st = (await sandy("GET", "/state")).json;
  assert.equal(st.bookings.length, 1);
  assert.equal(st.bookings[0].name, "Thandi Mokoena");
  assert.equal(st.convos.find((c: any) => c.id === cid).status, "booked");
  assert.equal(sent.length, 0, "simulated conversations text nobody");

  // Another customer can't get Thandi's time
  await say("book a haircut tomorrow at 1pm", "084 111 2222");
  const other = await say("book a haircut tomorrow at 1pm", "084 111 2222");
  assert.doesNotMatch(other, /13:00/);

  // Thandi cancels; an emergency goes to Sandy; STOP is respected
  assert.match(await say("sorry I need to cancel"), /your Haircut on Tue 5 Jan, 13:00 is cancelled/);
  st = (await sandy("GET", "/state")).json;
  assert.equal(st.bookings.find((b: any) => b.name === "Thandi Mokoena").status, "cancelled");
  assert.match(await say("please call me, it's urgent"), /asked Sandy to call you back/);
  st = (await sandy("GET", "/state")).json;
  assert.equal(st.convos.find((c: any) => c.id === cid).status, "needs_you");
  assert.match(await say("STOP"), /won't get more messages/);
  const before = (await lastOut(sandy, cid)).length;
  await say("hello?");
  assert.equal((await lastOut(sandy, cid)).length, before, "no replies after STOP");

  // Something it doesn't know: the AI answers when it's switched on, otherwise it's passed to the owner
  aiReply = "We use only vegan products.";
  assert.equal(await say("do you use vegan products", "085 333 4444"), "We use only vegan products.");
  aiReply = null;
  assert.match(await say("do you sell gift vouchers", "085 333 4444"), /passed that on to Sandy/);

  // Sandy takes over a conversation: Ringza stops answering it
  const third = (await sandy("GET", "/state")).json.convos.find((c: any) => c.phone === "+27853334444");
  assert.equal((await sandy("POST", `/convo/${third.id}/reply`, { text: "Yes we do, R200 or R500!" })).status, 200);
  const n = (await lastOut(sandy, third.id)).length;
  await say("great thanks", "085 333 4444");
  assert.equal((await lastOut(sandy, third.id)).length, n, "taken over: no automatic reply");

  // Two texts sent at the same moment are handled one after the other
  const [r1, r2] = await Promise.all([sandy("POST", "/sim/text", { phone: "086 777 8888", text: "book a colour" }), new Promise((ok) => setTimeout(ok, 5)).then(() => sandy("POST", "/sim/text", { phone: "086 777 8888", text: "1" }))]);
  const outs = await lastOut(sandy, (r1 as any).json.convo);
  assert.match(outs[0], /Colour: here are the next open times/);
  assert.match(outs[1], /What name should I put the booking under/);

  assert.equal((await sandy("POST", "/sim/clear", {})).status, 200);
  st = (await sandy("GET", "/state")).json;
  assert.equal(st.convos.length, 0);
  assert.equal(st.bookings.length, 0);
});

test("Twilio: signed webhooks only; a real missed call texts the caller and bookings text the owner", async () => {
  process.env.TWILIO_ACCOUNT_SID = "ACtest";
  process.env.TWILIO_AUTH_TOKEN = "test-token";
  const joe = owner("10.7.0.2");
  await joe("POST", "/signup", { name: "Joe", business: "Joe's Plumbing", email: "joe@plumb.example", password: "goodpassword" });
  await joe("PUT", "/profile", { name: "Joe's Plumbing", owner_phone: "082 999 8888", profile: { ...DEFAULT_PROFILE, kind: "trade", owner_name: "Joe" } });
  const bid = (await joe("GET", "/state")).json;
  assert.equal(bid.business.number, null);
  await run("UPDATE rz_businesses SET number='+27215550100' WHERE name=?", "Joe's Plumbing");

  const hook = async (path: string, params: Record<string, string>, sign = true) => {
    const url = "http://localhost/hooks/ringza/" + path;
    return app.fetch(new Request(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...(sign ? { "x-twilio-signature": twilioSignature(url, params, "test-token") } : {}) }, body: new URLSearchParams(params).toString() }));
  };
  assert.equal((await hook("voice", { From: "+27831234567", To: "+27215550100" }, false)).status, 403, "unsigned");
  const bad = await app.fetch(new Request("http://localhost/hooks/ringza/voice", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": "nope" }, body: "From=%2B27831234567&To=%2B27215550100" }));
  assert.equal(bad.status, 403, "wrong signature");

  const v = await hook("voice", { From: "+27831234567", To: "+27215550100", CallSid: "CA1" });
  assert.equal(v.status, 200);
  assert.match(await v.text(), /<Say[^>]*>Sorry, Joe&apos;s Plumbing can't take your call right now\. We're sending you a text/);
  assert.deepEqual(sent.at(-1), { to: "+27831234567", from: "+27215550100", body: "Hi, this is Joe's Plumbing. Sorry we missed your call! How can we help? You can ask a question or reply BOOK to book a visit." });

  await hook("sms", { From: "+27831234567", To: "+27215550100", Body: "Can you come out tomorrow morning?" });
  assert.match(sent.at(-1)!.body, /Here are the next open times:\n1\) Tue 5 Jan, 08:00/);
  await hook("sms", { From: "+27831234567", To: "+27215550100", Body: "1" });
  await hook("sms", { From: "+27831234567", To: "+27215550100", Body: "Pieter" });
  const owners = sent.filter((m) => m.to === "+27829998888");
  assert.match(owners.at(-1)!.body, /^Ringza: New booking: Pieter \(\+27831234567\), Visit, Tue 5 Jan, 08:00\.$/);
  assert.match(sent.at(-1)!.body, /You're booked, Pieter! Visit on Tue 5 Jan, 08:00/);
  const st = (await joe("GET", "/state")).json;
  assert.equal(st.stats.calls, 1);
  assert.equal(st.stats.booked, 1);

  // Hidden caller ID: nothing to text
  const n = sent.length;
  const hidden = await hook("voice", { From: "anonymous", To: "+27215550100" });
  assert.match(await hidden.text(), /Please call again later/);
  assert.equal(sent.length, n);
  // A number that isn't anyone's
  assert.match(await (await hook("voice", { From: "+27831234567", To: "+27219999999" })).text(), /not in use/);
  delete process.env.TWILIO_ACCOUNT_SID; delete process.env.TWILIO_AUTH_TOKEN;
});

test("only HQ Live (the main login) can give out Ringza numbers", async () => {
  const r = await app.fetch(new Request("http://localhost/api/ringza-admin/businesses"));
  assert.equal(r.status, 401);
});

test("the AI answers only from the business's facts, and everything else goes to the owner", async () => {
  const { runtime } = await import("../src/runtime.ts"), { aiAnswer } = await import("../src/ringza.ts");
  let says = ""; runtime.textAi = async () => says;
  const biz = { name: "Sandy's Salon", profile: PROFILE } as Parameters<typeof aiAnswer>[0], ask = async (reply: string) => { says = reply; return aiAnswer(biz, [], "hello?"); };
  assert.equal(await ask("You: Yes, a haircut is R150."), "Yes, a haircut is R150.");
  assert.equal(await ask("A haircut is R99 today!"), null, "a price it made up");
  assert.equal(await ask("You're booked for a haircut."), null, "it can't book");
  assert.equal(await ask("PASS"), null);
  assert.equal(await aiAnswer({ ...biz, profile: { ...PROFILE, ai_on: false } } as typeof biz, [], "hi"), null, "switched off by the owner");
  runtime.textAi = null;
});

test("two questions in one message go to the AI, with the usual answer as a back-up", async () => {
  const o = owner("10.8.8.8"); await o("POST", "/signup", { name: "Two", business: "Two Q", email: "twoq@example.com", password: "goodpassword" });
  await o("PUT", "/profile", { name: "Two Q", owner_phone: "", profile: PROFILE });
  const q = "My daughter is 5, can she come to you and can I leave my car nearby?";
  aiReply = "Yes, and there's free parking right outside.";
  assert.deepEqual(await lastOut(o, (await o("POST", "/sim/text", { phone: "082 555 0191", text: q })).json.convo), [aiReply]);
  aiReply = null;
  assert.match((await lastOut(o, (await o("POST", "/sim/text", { phone: "082 555 0193", text: "What time do you close on Saturday?" })).json.convo))[0], /Sat 08:00-12:00/);
  assert.match((await lastOut(o, (await o("POST", "/sim/text", { phone: "082 555 0194", text: "Saturday morning please" })).json.convo))[0], /What would you like to book/);
  assert.match((await lastOut(o, (await o("POST", "/sim/text", { phone: "082 555 0192", text: q })).json.convo))[0], /12 Main Rd/);
});

test("giving a business a number points it at Ringza, and only a number that can do calls and texts", async () => {
  process.env.TWILIO_ACCOUNT_SID = "AC1"; process.env.TWILIO_AUTH_TOKEN = "tok";
  const pointed: string[] = [];
  deps.numbers = async () => [{ sid: "PN1", number: "+27600000001", sms: true, voice: true }, { sid: "PN2", number: "+27210000002", sms: false, voice: true }];
  deps.point = async (sid, base) => { pointed.push(sid + " " + base); };
  let cookie = "";
  const hq = async (method: string, path: string, body?: unknown) => { const r = await app.fetch(new Request("http://localhost" + path, { method, headers: { "content-type": "application/json", cookie }, body: body ? JSON.stringify(body) : undefined })); for (const c of r.headers.getSetCookie()) if (c.startsWith("lhq=")) cookie = c.split(";")[0]; return { status: r.status, json: (await r.json()) as any }; };
  assert.equal((await hq("GET", "/api/ringza-admin/businesses")).status, 401);
  if ((await hq("POST", "/api/auth/signup", { name: "HQ", email: "hq@example.com", password: "correct horse" })).status !== 200) await hq("POST", "/api/auth/login", { email: "hq@example.com", password: "correct horse" });
  const o = owner("10.9.9.9"); await o("POST", "/signup", { name: "Num", business: "Number Co", email: "num@example.com", password: "goodpassword" });
  const id = (await hq("GET", "/api/ringza-admin/businesses")).json.businesses.find((b: any) => b.name === "Number Co").id;
  const give = (number: string) => hq("POST", "/api/ringza-admin/assign", { id, number });
  assert.match((await give("+27210000002")).json.error, /can't send texts/);
  assert.match((await give("+27600000009")).json.error, /isn't in your Twilio/);
  assert.equal((await give("060 000 0001")).status, 200);
  assert.equal(pointed.length, 1);
  assert.match(pointed[0], /^PN1 http/);
  sent.length = 0;
  assert.equal((await hq("POST", "/api/ringza-admin/test", { id, to: "082 123 4567" })).status, 200);
  assert.equal(sent[0].from, "+27600000001");
  delete process.env.TWILIO_ACCOUNT_SID; delete process.env.TWILIO_AUTH_TOKEN;
});
