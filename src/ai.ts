import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { PLATFORMS, platform } from "./platforms/index.js";

// AI is optional. Without ANTHROPIC_API_KEY the app still works: drafts come from
// a simple built-in writer, and every post can be written by hand.
export const claudeConfigured = () => Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
export const MODEL = process.env.LIVEHQ_MODEL ?? "claude-opus-5-5";
let client: Anthropic | null = null;
export const claude = () => (client ??= new Anthropic());

export type Tone = "Friendly" | "Professional" | "Playful";
export interface Draft { platform: string; text: string }
export interface DraftResult { drafts: Draft[]; engine: "claude" | "basic"; warning?: string }

const DraftsSchema = z.object({
  drafts: z.array(z.object({ platform: z.string(), text: z.string() })),
});

const DRAFT_SYSTEM = `You write social media posts for small businesses and agencies.
Given source content, write one post per requested platform. Each post must stand on its own, fit the platform's character limit, and sound like the brand, not like an ad.
Platform habits: Instagram uses short paragraphs and up to 5 relevant hashtags at the end. TikTok and YouTube get a short video script (hook in the first 3 seconds, what to show, on-screen text, closing line). LinkedIn is first-person, useful and ends with a question. X, Bluesky and Threads are one or two punchy sentences. Facebook is conversational. Pinterest gets a pin title and a keyword-rich description.
Never invent facts, prices, dates or claims that are not in the source. No emoji unless the source uses them.`;

export async function draftPosts(opts: { source: string; platforms: string[]; tone: Tone; brand: string }): Promise<DraftResult> {
  if (!claudeConfigured()) return { drafts: basicDrafts(opts), engine: "basic" };
  const spec = opts.platforms.map((id) => `- ${id} (${platform(id)?.name}, max ${platform(id)?.limit} characters)`).join("\n");
  try {
    const res = await claude().beta.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: betaZodOutputFormat(DraftsSchema) },
      system: DRAFT_SYSTEM,
      messages: [{
        role: "user",
        content: `Brand: ${opts.brand}\nTone: ${opts.tone}\nPlatforms (use these ids in the "platform" field):\n${spec}\n\nSource content:\n<source>\n${opts.source}\n</source>`,
      }],
    });
    if (res.stop_reason === "refusal" || !res.parsed_output) throw new Error("Claude did not return drafts");
    const byId = new Map(res.parsed_output.drafts.map((d) => [d.platform, d.text]));
    const fallback = basicDrafts(opts);
    return {
      engine: "claude",
      drafts: opts.platforms.map((id, i) => ({ platform: id, text: byId.get(id) ?? fallback[i].text })),
    };
  } catch (err) {
    return { drafts: basicDrafts(opts), engine: "basic", warning: "Claude was unavailable, so these are basic drafts. " + describe(err) };
  }
}

export interface Insight { title: string; detail: string; action: string }
const InsightsSchema = z.object({
  headline: z.string(),
  insights: z.array(z.object({ title: z.string(), detail: z.string(), action: z.string() })),
});

export async function explainAnalytics(summary: unknown): Promise<{ headline: string; insights: Insight[]; engine: "claude" | "basic" } | null> {
  if (!claudeConfigured()) return null;
  try {
    const res = await claude().beta.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: betaZodOutputFormat(InsightsSchema) },
      system: "You explain social media analytics to busy small-business owners in plain language. Use only the numbers given. Give a one-sentence headline stating the main finding, then up to 3 insights, each with a concrete next action. No jargon, no hype.",
      messages: [{ role: "user", content: "Analytics JSON:\n" + JSON.stringify(summary) }],
    });
    if (res.stop_reason === "refusal" || !res.parsed_output) return null;
    return { ...res.parsed_output, insights: res.parsed_output.insights.slice(0, 3), engine: "claude" };
  } catch {
    return null;
  }
}

function describe(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return "Check ANTHROPIC_API_KEY.";
  if (err instanceof Anthropic.RateLimitError) return "Rate limited, try again shortly.";
  if (err instanceof Anthropic.APIError) return `API error ${err.status}.`;
  return "";
}

/* ---------- Built-in writer (no AI) ---------- */
const STOP = new Set("about after again their there these those which while with without would could should every from have into made more most other only over such than that them then they this were what when where your ours available".split(" "));
function tags(src: string): string[] {
  const f: Record<string, number> = {};
  for (const w of src.toLowerCase().match(/[a-z]+/g) ?? []) if (w.length >= 5 && !STOP.has(w)) f[w] = (f[w] ?? 0) + 1;
  return Object.entries(f).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length).slice(0, 5).map(([w]) => w[0].toUpperCase() + w.slice(1));
}
function short(s: string, n: number): string {
  s = s.trim();
  if (s.length <= n) return s;
  const c = s.slice(0, n - 1);
  const sp = c.lastIndexOf(" ");
  return (sp > n * 0.6 ? c.slice(0, sp) : c).replace(/[,;:]$/, "") + "…";
}
export function basicDraft(src: string, p: string, tone: Tone, variant = 0): string {
  const ss = (src.replace(/\s+/g, " ").trim().match(/[^.!?]+[.!?]*/g) ?? []).map((s) => s.trim()).filter(Boolean);
  if (!ss.length) return "";
  const k = variant % ss.length, hook = ss[k], rest = ss.filter((_, i) => i !== k), tg = tags(src);
  const cta = { Friendly: "Come say hi this week.", Professional: "Details at the link in our profile.", Playful: "Tag the friend who needs this." }[tone];
  const ht = (n: number) => tg.slice(0, n).map((t) => "#" + t).join(" ");
  const limit = platform(p)?.limit ?? 2000;
  let out: string;
  switch (p) {
    case "x": out = short(hook, 250) + " " + ht(1); break;
    case "bs": out = short(hook + " " + (rest[0] ?? ""), 295); break;
    case "th": out = short(hook, 380) + "\n\n" + cta; break;
    case "li": out = hook + "\n\n" + rest.slice(0, 3).join(" ") + "\n\n" + (tone === "Playful" ? cta : "What would you add?"); break;
    case "ig": out = hook + "\n\n" + rest.slice(0, 2).join(" ") + "\n\n" + cta + "\n\n" + ht(5); break;
    case "tt": out = `Hook (0–3s): ${short(hook, 80)}\nShow: ${short(rest[0] ?? hook, 120)}\nOn screen: ${short(rest[1] ?? hook, 60)}\nEnd: ${cta}\n\n${ht(3)}`; break;
    case "yt": out = "Shorts title: " + short(hook, 70) + "\n\n" + rest.slice(0, 3).join(" ") + "\n\n" + ht(3); break;
    case "fb": out = hook + " " + rest.slice(0, 3).join(" ") + "\n\n" + cta; break;
    case "pi": out = "Pin title: " + short(hook, 95) + "\nDescription: " + short(rest.join(" "), 380); break;
    default: out = hook;
  }
  return short(out.trim(), limit);
}
function basicDrafts(o: { source: string; platforms: string[]; tone: Tone }): Draft[] {
  return o.platforms.map((p) => ({ platform: p, text: basicDraft(o.source, p, o.tone) }));
}
export const KNOWN_PLATFORMS = PLATFORMS.map((p) => p.id);

/* ---------------- Fridgee: read a fridge photo, suggest meals ---------------- */
const FridgeItemsSchema = z.object({
  items: z.array(z.object({
    name: z.string(),
    qty: z.string(),
    where: z.enum(["Fridge", "Freezer", "Cupboard"]),
    keepsDays: z.number().int(),
  })),
});
export type FridgeItem = z.infer<typeof FridgeItemsSchema>["items"][number];

export async function fridgeScan(image: { mediaType: "image/jpeg" | "image/png" | "image/webp"; data: string }): Promise<FridgeItem[]> {
  const res = await claude().beta.messages.parse({
    model: MODEL,
    max_tokens: 8000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: betaZodOutputFormat(FridgeItemsSchema) },
    system: "You list the food and drink you can see in a photo of a fridge, freezer or cupboard, for a stock-keeping app in South Africa. One entry per distinct item, with a short everyday name (\"Milk\", \"Cheddar cheese\", \"Boerewors\"). qty is a short amount you can see (\"2L\", \"6 eggs\", \"half a tub\"), or \"\" if unclear. where is where it is kept. keepsDays is a typical number of days it keeps from now if stored there (opened milk 4, raw chicken 2, hard cheese 21, frozen items 90, tins 365). Only list items you can actually see; don't guess at hidden ones. No people, brands or text other than the food name.",
    messages: [{ role: "user", content: [
      { type: "image", source: { type: "base64", media_type: image.mediaType, data: image.data } },
      { type: "text", text: "List the items in this photo." },
    ] }],
  });
  if (res.stop_reason === "refusal" || !res.parsed_output) throw new Error("Claude could not read this photo.");
  return res.parsed_output.items.slice(0, 60);
}

const MealsSchema = z.object({
  meals: z.array(z.object({
    title: z.string(),
    minutes: z.number().int(),
    uses: z.array(z.string()),
    missing: z.array(z.string()),
    steps: z.array(z.string()),
  })),
});
export type Meal = z.infer<typeof MealsSchema>["meals"][number];

export async function fridgeMeals(items: { name: string; days: number | null }[]): Promise<Meal[]> {
  const list = items.map((i) => `- ${i.name}${i.days === null ? "" : i.days <= 0 ? " (use today)" : ` (use within ${i.days} days)`}`).join("\n");
  const res = await claude().beta.messages.parse({
    model: MODEL,
    max_tokens: 8000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: betaZodOutputFormat(MealsSchema) },
    system: "You suggest home meals from what someone already has, in South Africa. Give 4 meals. Prefer meals that use the items that must be used soonest. Each meal: a short title, total minutes, uses (items from their list it uses, named exactly as listed), missing (at most 3 extra ingredients they would need; assume salt, pepper, oil, water and basic spices are in the house), and 3 to 6 short steps. Plain everyday cooking, nothing fancy.",
    messages: [{ role: "user", content: "What I have:\n" + list }],
  });
  if (res.stop_reason === "refusal" || !res.parsed_output) throw new Error("Claude could not suggest meals.");
  return res.parsed_output.meals.slice(0, 6);
}
