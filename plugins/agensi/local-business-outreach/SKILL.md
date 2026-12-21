---
name: local-business-outreach
description: Run an honest cold-email campaign to local businesses for a web or social media agency - find leads in public directories, check each business's real online presence, write short personalised emails with only verifiable claims, send without duplicates, follow up once, honour opt-outs and track the numbers. Use when asked to "find clients", "email local businesses", "do outreach for my agency" or "get leads for my web design business".
---

# Local business outreach

A repeatable loop for small agencies and freelancers selling websites or social media management.

## Rules that keep it working (and legal)

- Only public business contact details (a business email on its own listing or website). No personal
  addresses, no bought lists, no scraping that gets around a site's protection (encoded emails,
  CAPTCHAs, logins). If a site hides emails, skip it.
- Every claim in an email must be something you saw: "your listing shows no website", "your last
  Instagram post was in March". Never guess numbers, reviews or rankings.
- One business, one email thread. Search your sent mail for the address before every batch.
- Every email ends with an opt-out ("reply 'no thanks' and I won't email again"). Keep a list of
  opt-outs and bounces and never contact them again.
- Small batches (20-40 a day) from a real mailbox, plain text, no tracking pixels.
- Check the rules for your recipients' country (for example GDPR in the EU, POPIA in South Africa,
  CAN-SPAM in the US): business-to-business email with a clear sender and opt-out is the baseline.

## 1. Pick a niche and a place

One trade in one area per batch (for example "barbers in Porto"). Trades that live on bookings work
best: barbers, salons, nail studios, gyms, Pilates, restaurants, guesthouses.

## 2. Find leads

Use public directories (Yellow Pages-style sites, tourism boards, chamber of commerce lists) and
the businesses' own websites. For each lead record: name, town, email, phone, website (or none),
social links, source URL. Save to `leads.csv`.

## 3. Check each one

Look at what a customer sees: is there a website, does it work on a phone, are hours and a booking
or WhatsApp button there, when was the last social post. Note one or two specific gaps.

## 4. Write the email

Under 120 words, in the business's language:
1. Hello, and the one specific thing you noticed.
2. Why it costs them customers, in one sentence.
3. Your offer with a fixed price (fixed prices get replies; "get a quote" doesn't).
4. One easy way to say yes.
5. Your name, business, one contact line.
6. The opt-out P.S.

## 5. Send, then follow up once

Send the batch, then check for bounces an hour later and mark them. After 4-7 days with no reply,
send one follow-up in the same thread, ideally with something new: a free mini-audit, or a finished
preview of their site (see the local-business-preview-site skill). Then stop.

## 6. Track the numbers

Keep `outreach.csv` with one row per batch: date, batch, market, sent, bounced, delivered, replies,
interested, clients, revenue. Review it weekly: a reply rate under 2% means change the niche, the
offer or the first line.

## 7. Replies

Answer within hours. "Yes" gets the next step and an invoice the same day. "No thanks" gets a polite
one-line acknowledgement and goes on the opt-out list.
