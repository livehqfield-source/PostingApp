// What the website's visit counter records, without anything personal. Shared by the server and the Cloudflare worker.
import { createHash } from "node:crypto";

export const SITE_EVENTS = ["view", "whatsapp", "email", "facebook"] as const;
export type SiteEvent = (typeof SITE_EVENTS)[number];

const BOT = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|facebookexternalhit|whatsapp\/|embedly|curl|wget|python|node-fetch|axios|monitor|uptime/i;
export const isBot = (ua: string) => !ua || BOT.test(ua);

export const deviceOf = (ua: string) => (/iPad|Tablet/i.test(ua) ? "Tablet" : /Mobi|Android|iPhone|iPod/i.test(ua) ? "Phone" : "Computer");

/** Where a visit came from: a campaign tag (?utm_source=) wins, then the site that linked here. */
export function sourceOf(referrer: string, utm: string, ownHost: string): string {
  const tag = utm.trim().toLowerCase();
  const named: [RegExp, string][] = [[/facebook|fb\b|^fb$|meta/, "Facebook"], [/instagram|^ig$/, "Instagram"], [/tiktok/, "TikTok"], [/google/, "Google"], [/whatsapp|^wa$/, "WhatsApp"], [/youtube/, "YouTube"], [/linkedin/, "LinkedIn"], [/bing/, "Bing"], [/(^|\.)t\.co$|twitter|^x$/, "X (Twitter)"]];
  if (tag) return named.find(([r]) => r.test(tag))?.[1] ?? tag.slice(0, 40);
  let host = "";
  try { host = new URL(referrer).hostname.replace(/^www\./, ""); } catch { return "Direct"; }
  if (!host || host === ownHost.replace(/^www\./, "")) return "Direct";
  return named.find(([r]) => r.test(host))?.[1] ?? host.slice(0, 60);
}

/** A per-day visitor id: the same person on the same day gives the same id, and nothing links days. */
export function visitorOf(ip: string, ua: string, day: string) {
  return createHash("sha256").update(`${process.env.APP_SECRET ?? "livehq"}|${day}|${ip}|${ua}`).digest("base64url").slice(0, 16);
}

