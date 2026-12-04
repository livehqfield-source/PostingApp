# LiveHQ

Plan, approve and publish social posts for every brand you manage, at one flat price.

## What works today

- **Accounts and workspaces:** sign up with email and password. Each workspace has its own brands, posts and data.
- **Unlimited brands:** each business or client you post for is a brand with its own accounts.
- **Calendar:** a week view of every post. Drag a post to another day to move it, with undo. Open slots show your best posting times, worked out from your own results.
- **Post editor:** choose platforms, see character limits for each one, then save a draft, schedule, publish now, duplicate or delete.
- **Client approvals:** **Send for approval** creates a private link. Your client approves or asks for changes with a comment, and needs no account. Every decision goes into the activity log.
- **Real publishing to Bluesky:** connect an account with an app password. The scheduler publishes due posts every 30 seconds and records the result for each platform, including a link to the live post or the reason it failed.
- **Real analytics:** likes, reposts, replies, quotes and follower counts are collected every 15 minutes. You get trends, the best platform, top posts and plain-language findings.
- **Optional AI:**
  - Turn AI on or off for each workspace in Settings. With it off, everything else works the same.
  - With an `ANTHROPIC_API_KEY`, Claude writes a draft for each platform from one piece of content and explains your analytics in plain language.
  - Without a key, a basic built-in writer is used.
- **Sample data:** one click loads two sample brands with a month of history, and one click removes them.

## Platforms

| Platform | Status |
|---|---|
| Bluesky | Live: connect and publish |
| Instagram, Facebook, Threads | Needs Meta business verification and app review |
| TikTok | Needs the Content Posting API audit |
| LinkedIn | Needs LinkedIn developer app approval |
| YouTube | Needs a Google Cloud project and OAuth verification |
| X | Needs a paid X API plan |
| Pinterest | Needs Pinterest API access approval |

You can already plan and approve posts for every platform. Platforms that aren't connected are skipped at publish time, with a clear reason shown.

To add a platform once approved, write an adapter in `src/platforms/`. Use `bluesky.ts` as the model: it has `connect`, `publish`, `metrics` and `followers`. Then attach it in `src/platforms/index.ts`.

## Run it

You need Node 22.13 or newer.

```bash
npm install
```

```bash
npm start
```

Open http://localhost:3000, create an account, and either add a brand or load sample data.

The other scripts:

```bash
npm test
```

```bash
npm run typecheck
```

```bash
npm run dev
```

`npm run dev` restarts the server whenever you save a file.

## Configuration

Copy `.env.example` and set the values as environment variables:

| Variable | Purpose |
|---|---|
| `PORT` | Port to listen on (default 3000) |
| `PUBLIC_URL` | Your public address, used in client review links, e.g. `https://app.livehq.app` |
| `APP_SECRET` | Long random string that encrypts stored platform passwords. If you don't set one, the app generates `data/secret.key`. **Back it up.** |
| `DATABASE_PATH` | SQLite file (default `data/livehq.db`) |
| `NODE_ENV` | Set to `production` to mark login cookies Secure. This requires HTTPS. |
| `ANTHROPIC_API_KEY` | Optional. Turns on Claude for drafts and analytics explanations. |
| `LIVEHQ_MODEL` | Optional Claude model ID (default `claude-opus-5-5`) |

## Deploy

The included `Dockerfile` runs on any host that supports Docker, such as Render, Railway, Fly.io or a VPS. Mount a persistent volume at `/app/data`, because that's where the database and secret key live. Set `PUBLIC_URL`, `APP_SECRET` and `NODE_ENV=production`, and serve it over HTTPS.

Run a single instance: the scheduler runs inside the web process.

## How it's built

- **Server:** Node with TypeScript ([Hono](https://hono.dev)).
- **Database:** SQLite through Node's built-in `node:sqlite`.
- **Front end:** plain HTML, CSS and JavaScript in `public/`.
- **Libraries:**
  - Bluesky uses the official `@atproto/api`.
  - Claude uses the official `@anthropic-ai/sdk`, with structured outputs.

- **Security:**
  - Passwords are hashed with scrypt.
  - Sessions and review links are random tokens, and only their hashes are stored.
  - Platform passwords are encrypted with AES-256-GCM.
  - Write requests must be JSON, which blocks cross-site form attacks.
  - Repeated login attempts are rate-limited.

```
src/server.ts      API routes, auth, page serving
src/db.ts          schema and query helpers
src/scheduler.ts   publishing and metrics jobs
src/analytics.ts   metrics, best times, plain-language findings
src/ai.ts          optional Claude drafts and insights, plus the built-in writer
src/platforms/     platform adapters (Bluesky live)
public/            app, client review page, styles
test/              API tests
```

## Next steps

1. Apply for Meta, TikTok and LinkedIn API access now, because approval takes weeks.
2. Add image and video uploads (Bluesky supports images).
3. Add team members to a workspace, with roles.
4. Add billing for the flat $29/month plan through Stripe.
5. Add email notifications when a client approves or asks for changes.
