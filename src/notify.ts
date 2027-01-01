// Emails the owner when someone fills in the website's enquiry form.
// Uses Resend (resend.com). Switched on by RESEND_API_KEY; LEADS_EMAIL says where alerts go.
// Without a verified domain, Resend only delivers to the email address the Resend account was made with.

export interface LeadMail { name: string; business: string; email: string; phone: string; services: string[]; message: string }

export const alertsOn = () => Boolean(process.env.RESEND_API_KEY);
export const alertsTo = (fallback?: string) => (process.env.LEADS_EMAIL || fallback || "").trim();

export const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
const waNumber = (phone: string) => { const d = phone.replace(/\D/g, ""); return d.startsWith("0") ? "27" + d.slice(1) : d; };

export async function sendMail(to: string, subject: string, html: string, text: string, replyTo?: string) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error("Email alerts aren't switched on: RESEND_API_KEY is missing in Cloudflare.");
  if (!to) throw new Error("No email address to send alerts to. Add LEADS_EMAIL in Cloudflare.");
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ from: process.env.LEADS_FROM || "HQ Live website <onboarding@resend.dev>", to: [to], subject, html, text, ...(replyTo ? { reply_to: replyTo } : {}) }),
  });
  if (!r.ok) {
    const j = (await r.json().catch(() => ({}))) as { message?: string };
    throw new Error(`Resend didn't send the email (${r.status}): ${j.message ?? "unknown error"}`);
  }
}

/** Emails a client from the owner's own Gmail, through a Google Apps Script web app (GMAIL_SCRIPT_URL + GMAIL_SCRIPT_KEY).
 *  Without it, falls back to Resend, which only reaches other people once a domain is verified there. */
export const gmailOn = () => Boolean(process.env.GMAIL_SCRIPT_URL && process.env.GMAIL_SCRIPT_KEY);
export async function sendClientMail(to: string, subject: string, html: string, text: string, replyTo?: string) {
  if (!gmailOn()) return sendMail(to, subject, html, text, replyTo);
  const r = await fetch(process.env.GMAIL_SCRIPT_URL!, {
    method: "POST", headers: { "content-type": "text/plain" }, redirect: "follow",
    body: JSON.stringify({ key: process.env.GMAIL_SCRIPT_KEY, to, subject, html, text, replyTo: replyTo || "" }),
  });
  const body = await r.text();
  let j: { ok?: boolean; error?: string } = {};
  try { j = JSON.parse(body); } catch { /* not JSON: a Google error page */ }
  if (!r.ok || !j.ok) throw new Error(`Gmail script didn't send the email: ${j.error ?? (r.status + " " + body.slice(0, 120))}`);
}

export function leadEmail(l: LeadMail, appUrl: string, extra?: { html: string; text: string; score?: number }) {
  const rows: [string, string][] = [["Name", l.name], ["Business", l.business], ["Email", l.email], ["Phone", l.phone], ["Needs help with", l.services.join(", ")]];
  const wa = l.phone ? `https://wa.me/${waNumber(l.phone)}` : "";
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#0E0B14;max-width:560px">
<h2 style="margin:0 0 12px">New enquiry from ${esc(l.name)}</h2>
<table style="border-collapse:collapse">${rows.filter(([, v]) => v).map(([k, v]) => `<tr><td style="padding:4px 14px 4px 0;color:#575166">${k}</td><td style="padding:4px 0"><b>${esc(v)}</b></td></tr>`).join("")}</table>
${extra ? extra.html : ""}
${l.message ? `<p style="white-space:pre-wrap;background:#F7F5FB;border-radius:10px;padding:12px 14px">${esc(l.message)}</p>` : ""}
<p>${wa ? `<a href="${wa}" style="background:#25D366;color:#0E0B14;padding:10px 16px;border-radius:999px;text-decoration:none;font-weight:bold">WhatsApp ${esc(l.name)}</a> &nbsp; ` : ""}<a href="mailto:${esc(l.email)}" style="color:#15803D">Reply by email</a> &nbsp; <a href="${appUrl}/app#leads" style="color:#15803D">Open Leads</a></p>
</div>`;
  const text = `New enquiry from ${l.name}\n\n${rows.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n${extra ? extra.text + "\n\n" : ""}${l.message}\n\n${wa ? "WhatsApp: " + wa + "\n" : ""}Leads: ${appUrl}/app#leads`;
  return { subject: `New enquiry: ${l.name}${l.business ? " (" + l.business + ")" : ""}${extra?.score ? ` - scored ${extra.score}/5` : ""}`, html, text };
}
