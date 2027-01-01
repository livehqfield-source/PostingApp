// Ringza's reply engine: what to text back to a customer, given the business's details and the conversation so far.
// Pure (no database, no network), so every answer can be tested. Times are South African local time (UTC+2, no
// daylight saving), written "YYYY-MM-DDTHH:MM".

export const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
export type DayKey = (typeof DAY_KEYS)[number];
export type Hours = Record<DayKey, [string, string] | null>;
export interface Service { name: string; minutes: number; price: string }
export interface Faq { q: string; a: string }
export interface Profile {
  kind: "trade" | "clinic" | "salon" | "other";
  owner_name: string; address: string; hours: Hours; services: Service[]; faq: Faq[];
  missed_text: string; slot_minutes: number; notice_hours: number; days_ahead: number; ai_on: boolean;
}
export interface Biz { name: string; profile: Profile }
export interface Pref { day?: string; part?: "morning" | "afternoon" | "evening"; hour?: number }
export interface ConvoState {
  step?: "service" | "slot" | "name";
  service?: string; minutes?: number; offered?: string[]; skip?: number; pref?: Pref; chosen?: string;
  name?: string; optout?: boolean;
}
export interface Booked { start: string; minutes: number }
export interface MyBooking { id: string; start: string; service: string }
export interface Result {
  replies: string[]; state: ConvoState;
  book?: { service: string; start: string; minutes: number; name: string };
  cancel?: string; needsYou?: string; askAi?: boolean;
}

export const SA_OFFSET_MS = 2 * 3600_000;
/** Now, as a Date whose UTC fields read as South African local time. */
export const saNow = (ms = Date.now()) => new Date(ms + SA_OFFSET_MS);
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const toMin = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + (m || 0); };
const slotMs = (s: string) => Date.parse(s + ":00Z");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** "Tue 6 Jan, 10:00" */
export function fmtSlot(s: string) { const d = new Date(slotMs(s)); return `${DAY_NAMES[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${s.slice(11, 16)}`; }
const fmtHour = (hhmm: string) => hhmm;

export const DEFAULT_PROFILE: Profile = {
  kind: "other", owner_name: "", address: "",
  hours: { sun: null, mon: ["08:00", "17:00"], tue: ["08:00", "17:00"], wed: ["08:00", "17:00"], thu: ["08:00", "17:00"], fri: ["08:00", "17:00"], sat: ["08:00", "12:00"] },
  services: [], faq: [], missed_text: "", slot_minutes: 60, notice_hours: 2, days_ahead: 14, ai_on: true,
};
const visit = (p: Profile) => (p.kind === "trade" ? "visit" : "appointment");
const owner = (b: Biz) => b.profile.owner_name || "the team";
export const missedText = (b: Biz) => b.profile.missed_text.trim() ||
  `Hi, this is ${b.name}. Sorry we missed your call! How can we help? You can ask a question or reply BOOK to book ${b.profile.kind === "trade" ? "a visit" : "an appointment"}.`;

/** Open times, earliest first, that fit `minutes` and don't clash with a booking. */
export function freeSlots(p: Profile, booked: Booked[], nowL: Date, minutes: number, pref: Pref = {}, limit = 3, skip = 0): string[] {
  const out: string[] = [], step = Math.max(15, p.slot_minutes || 60), earliest = nowL.getTime() + p.notice_hours * 3600_000;
  const taken = booked.map((b) => [slotMs(b.start), slotMs(b.start) + b.minutes * 60_000]);
  const base = Date.UTC(nowL.getUTCFullYear(), nowL.getUTCMonth(), nowL.getUTCDate());
  let skipped = 0;
  for (let d = 0; d <= p.days_ahead; d++) {
    const day = new Date(base + d * 864e5), date = ymd(day), h = p.hours[DAY_KEYS[day.getUTCDay()]];
    if (!h || (pref.day && pref.day !== date)) continue;
    for (let t = toMin(h[0]); t + minutes <= toMin(h[1]); t += step) {
      const start = `${date}T${pad(Math.floor(t / 60))}:${pad(t % 60)}`, s = slotMs(start), e = s + minutes * 60_000;
      if (s < earliest) continue;
      if (pref.part === "morning" && t >= 12 * 60) continue;
      if (pref.part === "afternoon" && (t < 12 * 60 || t >= 17 * 60)) continue;
      if (pref.part === "evening" && t < 16 * 60) continue;
      if (pref.hour !== undefined && Math.floor(t / 60) !== pref.hour) continue;
      if (taken.some(([a, b]) => s < b && e > a)) continue;
      if (skipped++ < skip) continue;
      out.push(start);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/* ---------- reading what people write ---------- */
export const norm = (t: string) => t.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9':\s]/g, " ").replace(/\s+/g, " ").trim();
const has = (low: string, re: RegExp) => re.test(low);
const RE = {
  stop: /^(stop|stopall|unsubscribe|end|quit|opt out|optout)$/,
  start: /^(start|unstop|resume)$/,
  human: /\b(urgent|emergency|asap|burst|leak(ing)?|flood(ing)?|no power|sparks?|bleeding|severe|in pain|speak to|talk to|call me|phone me|ring me|real person|human|someone call|call back|callback)\b|^call$/,
  cancel: /\b(cancel|can't make|cannot make|cant make|won't make|reschedule|move my|change my booking)\b/,
  book: /\b(book|booking|appointment|appt|available|availability|slot|come in|come out|quote|when can|free (time|slot)|schedule|reserve|visit)\b|^(yes please|yes|yebo|ja)$/,
  hours: /\b(hours|open|opening|close|closing|closed|what time|trading)\b/,
  price: /\b(price|prices|pricing|cost|costs|how much|rate|rates|charge|fee|fees|call out|callout)\b/,
  services: /\b(services|service|do you do|do you offer|what do you|menu|treatments?)\b/,
  where: /\b(where|address|located|location|directions|area|areas|come to)\b/,
  thanks: /^(thanks|thank you|thx|ok thanks|great thanks|cool|perfect|awesome|shot|dankie|ok|okay)\b/,
  hello: /^(hi|hello|hey|howzit|good (morning|afternoon|evening)|hallo|sawubona|molo)\b/,
  more: /\b(more|later|other|others|none|different|another|neither|no)\b/,
};
const WEEKDAYS: Record<string, number> = { sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tue: 2, tues: 2, wednesday: 3, wed: 3, thursday: 4, thu: 4, thur: 4, thurs: 4, friday: 5, fri: 5, saturday: 6, sat: 6 };
/** "tomorrow afternoon", "friday at 3", "monday morning" → what the person would prefer. */
export function readPref(low: string, nowL: Date): Pref {
  const p: Pref = {}, base = Date.UTC(nowL.getUTCFullYear(), nowL.getUTCMonth(), nowL.getUTCDate());
  if (/\btoday\b/.test(low)) p.day = ymd(new Date(base));
  else if (/\b(tomorrow|tmrw|tomoz)\b/.test(low)) p.day = ymd(new Date(base + 864e5));
  else for (const w of low.split(" ")) if (w in WEEKDAYS) { const ahead = (WEEKDAYS[w] - nowL.getUTCDay() + 7) % 7; p.day = ymd(new Date(base + ahead * 864e5)); break; }
  if (/\bmorning\b/.test(low)) p.part = "morning"; else if (/\bafternoon\b/.test(low)) p.part = "afternoon"; else if (/\b(evening|after work)\b/.test(low)) p.part = "evening";
  const m = /\b(?:at|around|about|by)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b|\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b|\b(\d{1,2}):(\d{2})\b/.exec(low);
  if (m) {
    let h = Number(m[1] ?? m[4] ?? m[7]); const ap = m[3] ?? m[6];
    if (ap === "pm" && h < 12) h += 12; else if (ap === "am" && h === 12) h = 0; else if (!ap && h >= 1 && h <= 6) h += 12; // "at 3" means 15:00
    if (h >= 0 && h <= 23) p.hour = h;
  }
  return p;
}
const words = (s: string) => norm(s).split(" ").filter((w) => w.length > 2 && !STOPWORDS.has(w));
const STOPWORDS = new Set("the and you your for are can what how does with have has this that from will our was who when where which there them they its it's any please about would could should into just like get got need want".split(" "));
/** The FAQ answer whose question shares the most meaningful words with the message, if it's a clear match. */
export function matchFaq(faq: Faq[], text: string): Faq | undefined {
  const mine = new Set(words(text));
  let best: Faq | undefined, score = 0;
  for (const f of faq) {
    const qs = words(f.q), hit = qs.filter((w) => mine.has(w) || [...mine].some((m) => m.length > 4 && (m.startsWith(w) || w.startsWith(m)))).length;
    const s = hit / Math.max(2, qs.length);
    if (hit >= 1 && s > score) { score = s; best = f; }
  }
  return score >= 0.34 ? best : undefined;
}
export function matchService(services: Service[], text: string): Service | undefined {
  const low = norm(text), n = /^\s*(\d{1,2})\b/.exec(low);
  if (n && services[Number(n[1]) - 1]) return services[Number(n[1]) - 1];
  return services.find((s) => low.includes(norm(s.name))) ?? services.find((s) => words(s.name).some((w) => w.length > 3 && low.includes(w)));
}

/* ---------- what to say ---------- */
export function hoursText(p: Profile) {
  const order: DayKey[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], names: Record<DayKey, string> = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };
  const parts: string[] = [];
  for (let i = 0; i < order.length;) {
    const h = p.hours[order[i]], key = h ? h.join("-") : "closed";
    let j = i; while (j + 1 < order.length && (p.hours[order[j + 1]]?.join("-") ?? "closed") === key) j++;
    parts.push(`${names[order[i]]}${j > i ? "-" + names[order[j]] : ""} ${h ? `${fmtHour(h[0])}-${fmtHour(h[1])}` : "closed"}`);
    i = j + 1;
  }
  return parts.join(", ");
}
const servicesText = (p: Profile) => p.services.map((s, i) => `${i + 1}) ${s.name}${s.price ? ` (${s.price})` : ""}`).join("\n");
function offer(b: Biz, st: ConvoState, ctx: Ctx, intro: string): Result {
  const slots = freeSlots(b.profile, ctx.booked, ctx.now, st.minutes || b.profile.slot_minutes, st.pref, 3, st.skip || 0);
  if (!slots.length) {
    if (st.pref && (st.pref.day || st.pref.part || st.pref.hour !== undefined)) {
      const any = freeSlots(b.profile, ctx.booked, ctx.now, st.minutes || b.profile.slot_minutes, {}, 3, 0);
      if (any.length) { const s2 = { ...st, step: "slot" as const, offered: any, pref: {}, skip: 0 }; return { state: s2, replies: [`Sorry, nothing's open then. The next open times are:\n${any.map((s, i) => `${i + 1}) ${fmtSlot(s)}`).join("\n")}\nReply 1, 2 or 3.`] }; }
    }
    return { state: { name: st.name }, replies: [`Sorry, we're fully booked for the next ${b.profile.days_ahead} days. Reply CALL and ${owner(b)} will phone you to sort out a time.`], needsYou: "Wanted to book, but there were no open times" };
  }
  return { state: { ...st, step: "slot", offered: slots }, replies: [`${intro}${slots.map((s, i) => `${i + 1}) ${fmtSlot(s)}`).join("\n")}\nReply 1, 2 or 3, or tell me a day or time that suits you better.`] };
}
function startBooking(b: Biz, st: ConvoState, text: string, ctx: Ctx): Result {
  const p = b.profile, svc = matchService(p.services, text) ?? (p.services.length === 1 ? p.services[0] : undefined);
  const pref = readPref(norm(text), ctx.now), base: ConvoState = { name: st.name, optout: st.optout, pref };
  if (!svc && p.services.length > 1) return { state: { ...base, step: "service" }, replies: [`Sure! What would you like to book?\n${servicesText(p)}\nReply with the number.`] };
  return offer(b, { ...base, service: svc?.name || (p.kind === "trade" ? "Visit" : "Appointment"), minutes: svc?.minutes || p.slot_minutes, skip: 0 }, ctx,
    `${svc ? svc.name + ": h" : "H"}ere are the next open times:\n`);
}
function book(b: Biz, st: ConvoState, start: string, name: string): Result {
  return {
    state: { name, optout: st.optout },
    book: { service: st.service || "Appointment", start, minutes: st.minutes || b.profile.slot_minutes, name },
    replies: [`You're booked, ${name.split(" ")[0]}! ${st.service || "Appointment"} on ${fmtSlot(start)} with ${b.name}${b.profile.address ? `, ${b.profile.address}` : ""}. Reply CANCEL if you can't make it.`],
  };
}
/** An answer to a question, or undefined when it isn't one of the basics. */
function answer(b: Biz, low: string, text: string): string | undefined {
  const p = b.profile, faq = matchFaq(p.faq, text);
  if (faq) return faq.a;
  if (has(low, RE.price) || has(low, RE.services)) {
    if (!p.services.length) return undefined;
    return `${has(low, RE.price) ? "Our prices" : "What we do"}:\n${servicesText(p)}\nReply BOOK to book ${p.kind === "trade" ? "a visit" : "an appointment"}.`;
  }
  if (has(low, RE.hours)) return `We're open ${hoursText(p)}. Reply BOOK to book.`;
  if (has(low, RE.where)) return p.address ? `You'll find us at ${p.address}.` : undefined;
  return undefined;
}

interface Ctx { now: Date; booked: Booked[]; mine?: MyBooking }
export function respond(b: Biz, state: ConvoState, text: string, ctx: Ctx): Result {
  const low = norm(text), st: ConvoState = { ...state };
  if (has(low, RE.stop)) return { state: { ...st, optout: true, step: undefined }, replies: [`You won't get more messages from ${b.name}. Reply START to undo.`] };
  if (st.optout) return has(low, RE.start) ? { state: { name: st.name }, replies: [`Welcome back! How can ${b.name} help?`] } : { state: st, replies: [] };
  if (!low) return { state: st, replies: [] };
  if (has(low, RE.human)) return { state: { name: st.name }, replies: [`No problem, I've asked ${owner(b)} to call you back as soon as possible.`], needsYou: text.slice(0, 160) };
  if (has(low, RE.cancel)) {
    if (!ctx.mine) return { state: { name: st.name }, replies: [`You don't have a booking with us right now. Reply BOOK to make one.`] };
    const r: Result = { state: { name: st.name }, cancel: ctx.mine.id, replies: [`Done, your ${ctx.mine.service} on ${fmtSlot(ctx.mine.start)} is cancelled.`] };
    if (/reschedule|move|change/.test(low)) { const nb = startBooking(b, st, ctx.mine.service, { ...ctx, booked: ctx.booked.filter((x) => x.start !== ctx.mine!.start) }); return { ...nb, cancel: ctx.mine.id, replies: [r.replies[0] + " Let's find a new time.", ...nb.replies] }; }
    return { ...r, replies: [r.replies[0] + " Reply BOOK any time to pick a new one."] };
  }

  // In the middle of booking
  if (st.step === "service") {
    const svc = matchService(b.profile.services, text);
    if (svc) return offer(b, { ...st, service: svc.name, minutes: svc.minutes || b.profile.slot_minutes, skip: 0 }, ctx, `${svc.name}: here are the next open times:\n`);
    const a = answer(b, low, text);
    return { state: st, replies: [(a ? a + "\n\n" : "") + `Which would you like to book?\n${servicesText(b.profile)}\nReply with the number.`] };
  }
  if (st.step === "slot" && st.offered?.length) {
    const n = /^(?:option\s*)?([1-3])\b|^(first|second|third)\b/.exec(low);
    const idx = n ? (n[1] ? Number(n[1]) - 1 : ["first", "second", "third"].indexOf(n[2])) : -1;
    if (idx >= 0 && st.offered[idx]) {
      const start = st.offered[idx];
      if (st.name) return book(b, st, start, st.name);
      return { state: { ...st, step: "name", chosen: start }, replies: [`Great, ${fmtSlot(start)}. What name should I put the booking under?`] };
    }
    const pref = readPref(low, ctx.now);
    if (pref.day || pref.part || pref.hour !== undefined) return offer(b, { ...st, pref, skip: 0 }, ctx, "Here's what's open then:\n");
    if (has(low, RE.more)) return offer(b, { ...st, skip: (st.skip || 0) + 3 }, ctx, "Here are some later times:\n");
    const a = answer(b, low, text);
    return { state: st, replies: [(a ? a + "\n\n" : "") + `Reply 1, 2 or 3 to choose a time, or MORE for later times:\n${st.offered.map((s, i) => `${i + 1}) ${fmtSlot(s)}`).join("\n")}`] };
  }
  if (st.step === "name" && st.chosen) {
    const name = text.trim().replace(/^(it'?s|my name is|i'?m|name:?)\s+/i, "").replace(/[^\p{L}\s'-]/gu, "").trim().slice(0, 40);
    if (name && name.split(/\s+/).length <= 4 && !has(low, RE.book)) return book(b, st, st.chosen, name.replace(/\b\p{L}/gu, (c) => c.toUpperCase()));
    return { state: st, replies: ["Just your name please, e.g. Thandi Mokoena."] };
  }

  // A fresh message
  const a = answer(b, low, text);
  // "What time do you close on Saturday?" names a day but asks a question
  const asks = a && (has(low, RE.hours) || has(low, RE.price)) && /^(what|when|how|are|do|is|till|until)\b/.test(low);
  if (has(low, RE.book) || (readPref(low, ctx.now).day && !asks)) return startBooking(b, st, text, ctx);
  // A longer message often asks more than one thing: the AI answers it all when it can, otherwise this answer is sent
  if (a) return { state: st, replies: [a], askAi: low.split(" ").length > 8 };
  if (has(low, RE.thanks)) return { state: st, replies: ["You're welcome!"] };
  if (has(low, RE.hello) && low.split(" ").length <= 4) return { state: st, replies: [`Hi! This is ${b.name}. How can we help? Reply BOOK to book${b.profile.services.length ? ", PRICES for prices" : ""} or CALL and ${owner(b)} will phone you.`] };
  return { state: st, askAi: true, replies: [`Thanks! I've passed that on to ${owner(b)}, who'll get back to you. Meanwhile I can tell you our prices or hours, or book you in: reply BOOK.`], needsYou: text.slice(0, 160) };
}
