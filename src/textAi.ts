// Short pieces of writing for Ringza's answers and the research briefs. Uses Claude when ANTHROPIC_API_KEY is set,
// otherwise Cloudflare's own AI (free up to 10,000 units a day, no key; worker/index.ts connects it). Null when neither answers.
import { claude, claudeConfigured, MODEL } from "./ai.js";
import { runtime } from "./runtime.js";

export interface Ask { system: string; user: string; maxTokens: number }
export const textAiReady = () => claudeConfigured() || Boolean(runtime.textAi);

export async function askAi(q: Ask): Promise<string | null> {
  if (claudeConfigured()) {
    try {
      const r = await claude().messages.create({ model: MODEL, max_tokens: q.maxTokens, system: q.system, messages: [{ role: "user", content: q.user }] });
      const t = r.stop_reason === "refusal" ? "" : r.content.map((x) => (x.type === "text" ? x.text : "")).join("").trim();
      if (t) return t;
    } catch (e) { console.error("Claude failed", e instanceof Error ? e.message : e); }
  }
  if (runtime.textAi) {
    try { return (await runtime.textAi(q))?.trim() || null; } catch (e) { console.error("Cloudflare AI failed", e instanceof Error ? e.message : e); }
  }
  return null;
}

/** The JSON object in an answer, also when the AI put words or ``` around it. */
export function jsonIn(text: string | null): Record<string, unknown> | null {
  if (!text) return null;
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { const v = JSON.parse(text.slice(a, b + 1)); return v && typeof v === "object" && !Array.isArray(v) ? v : null; } catch { return null; }
}

const numbersIn = (s: string) => {
  const out = new Set<string>();
  for (const m of s.matchAll(/(\d{1,2}):(\d{2})|\d+(?:[ ,]\d{3})*(?:\.\d+)?/g)) {
    if (m[1]) { const h = Number(m[1]); out.add(String(h)); if (h > 12) out.add(String(h - 12)); if (Number(m[2])) out.add(m[2]); }
    else out.add(String(Number(m[0].replace(/[ ,]/g, ""))));
  }
  return out;
};
/** False when a reply has a price, time, phone number or link that isn't in the facts: an AI can make those up. */
export function onlyKnownFacts(reply: string, facts: string): boolean {
  const known = numbersIn(facts);
  for (const n of numbersIn(reply)) if (!known.has(n)) return false;
  return (reply.match(/(?:https?:\/\/|www\.)[^\s]+/gi) ?? []).every((u) => facts.includes(u.replace(/[.,)]+$/, "")));
}
