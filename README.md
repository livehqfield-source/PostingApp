# LiveHQ

Plan, approve and publish social posts for every brand you manage, at one flat price.

## What works today

- **Accounts and workspaces:** sign up with email and password. Each workspace has its own brands, posts and data.
- **Unlimited brands:** each business or client you post for is a brand with its own accounts.
- **Calendar:** a month view (default) and a week view of every post. **Sync all channels** pulls in every channel's videos and jumps to the next scheduled one. Drag a post to another day to move it, with undo. Open slots show your best posting times, worked out from your own results.
- **Post editor:** choose platforms, see character limits for each one, then save a draft, schedule, publish now, duplicate or delete.
- **Client approvals:** **Send for approval** creates a private link. Your client approves or asks for changes with a comment, and needs no account. Every decision goes into the activity log.
- **Real publishing to Bluesky:** connect an account with an app password. The scheduler publishes due posts every 30 seconds and records the result for each platform, including a link to the live post or the reason it failed.
- **Real analytics:** likes, reposts, replies, quotes and follower counts are collected every 15 minutes. You get trends, the best platform, top posts and plain-language findings.
- **Optional AI:**
  - Turn AI on or off for each workspace in Settings. With it off, everything else works the same.
  - With an `ANTHROPIC_API_KEY`, Claude writes a draft for each platform from one piece of content and explains your analytics in plain language.
  - Without a key, a basic built-in writer is used.
- **Sample data:** one click loads two sample brands with a month of history, and one click removes them.

## Games

The **Games** page in the sidebar breaks down any game from its link, with no API credits.

1. Paste a link to the game (App Store, Google Play, Steam, itch.io, Epic, or its own site) and click **Add to Claude's queue**. Optionally say what you want to know most.
2. Once a day (around 19:17 UTC), a scheduled Claude task (on the owner's Claude subscription) reads the queue with an API key from **Settings → Claude access**, researches each game on the web and posts back a breakdown: quick facts, genre, core loop, mechanics, progression, art and audio, business model, indie profile, reception, why it works, sources, and a build prompt for an original game in the same genre.
3. Open it on the Games page: copy the build prompt or the breakdown, or download it as Markdown.

**Push to Roblox Studio:** each breakdown also has a Roblox build prompt. Push starts the game's project in Roblox Studio, then opens the Claude desktop app (through a `claude://` link) with the prompt filled in; with Roblox Studio's MCP server connected to Claude Desktop, Claude builds the game in that project. If the game has a linked Roblox place (`PUT /api/games/:id/roblox {link}`; the experience ID is looked up with Roblox's public API), Push opens it in Studio with a `roblox-studio:` EditPlace link. If not, Push downloads a starter place file (`GET /api/games/:id/starter.rbxlx`: baseplate, spawn, and the design saved as `ReplicatedStorage.GameDesign`) that opens in Studio as a new project.

The API the task uses: `GET /api/games/guide` (how to write a breakdown), `GET /api/games/queue`, `POST /api/games/:id/claim`, `POST /api/games/:id/result` with `{ report }` or `{ error }`. The code is in `src/games.ts`.

A Claude Code plugin that writes a spec from a game's source code is in `plugins/games` (`/plugin marketplace add ./plugins/games`, then `/plugin install games@livehq-games`).

## Platforms

### YouTube setup
1. In [Google Cloud](https://console.cloud.google.com), create a project and enable **YouTube Data API v3**.
2. Set up the OAuth consent screen (External), then **Publish** the app. In testing mode Google signs you out every 7 days.
3. Create an **OAuth client ID** of type **Web application**, with the authorized redirect URI `https://<your address>/api/oauth/youtube/callback`.
4. Add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` to the app's environment.
5. In LiveHQ, go to **Connections** and click **Sign in with Google** under each brand, once per channel.

**Comments:** each channel card has a **Comments** button with a count of new comments (also shown next to Connections in the sidebar). The 30 newest comments across the channel are refreshed every 5 minutes.

**Auto update:** open pages refresh themselves every 30 seconds, and when you return to the tab, without interrupting editing.

Videos you schedule or publish directly in YouTube Studio show up on the calendar too, marked **From YouTube**. LiveHQ syncs the 50 most recent uploads of each channel every 15 minutes, or straight away with **Sync videos** on the Connections page. They are read-only in LiveHQ: change them in YouTube Studio.

Videos upload as private when you save a post, and go public when the post publishes, so approvals still apply. Google keeps videos from new API projects private until the project passes the [YouTube API audit](https://support.google.com/youtube/contact/yt_api_form). Until then, make each video public in YouTube Studio.

| Platform | Status |
|---|---|
| Bluesky | Built in but hidden (set `hidden: false` in `src/platforms/index.ts` to show it) |
| Instagram, Facebook, Threads | Needs Meta business verification and app review |
| TikTok | Needs the Content Posting API audit |
| LinkedIn | Needs LinkedIn developer app approval |
| YouTube | Live once Google keys are added: sign in with Google, upload videos, publish on schedule |
| X | Needs a paid X API plan |
| Pinterest | Needs Pinterest API access approval |

You can already plan and approve posts for every platform. Platforms that aren't connected are skipped at publish time, with a clear reason shown.

To add a platform once approved, write an adapter in `src/platforms/`. Use `bluesky.ts` as the model: it has `connect`, `publish`, `metrics` and `followers`. Then attach it in `src/platforms/index.ts`.

## Run it

You need Node 20 or newer.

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
| `PUBLIC_URL` | Your public address, used in client review links. On Render it's detected automatically. |
| `APP_SECRET` | Long random string that encrypts stored platform passwords. **Required in production**, and must never change once set. |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Your Turso database. Without them, data is stored in a local file at `DATABASE_PATH` (default `data/livehq.db`). |
| `NODE_ENV` | Set to `production` to mark login cookies Secure. This requires HTTPS. |
| `ANTHROPIC_API_KEY` | Optional. Turns on Claude for drafts and analytics explanations. |
| `KEEP_ALIVE` | Set to `off` to stop the app from pinging itself. |

## Deploy on cPanel hosting (e.g. Afrihost)

Hosting with cPanel's **Application Manager** can run LiveHQ. The start file is `app.js`.

1. **Database:** create a free database on [turso.tech](https://turso.tech). Keep its URL and an auth token for step 4.
2. **Address:** in cPanel, go to **Domains** and create a subdomain, for example `app.yourdomain.co.za`.
3. **Code:** in cPanel, open **Git Version Control**, click **Create**, paste this repository's clone URL, and set the path to `livehq`.
4. **App:** in **Application Manager**, click **Register Application** and fill in:
   - Name: `LiveHQ`
   - Domain: the subdomain from step 2
   - Base URL: `/`
   - Path: `livehq`
   - Environment: `Production`
   - Environment variables: `APP_SECRET` (a long random string), `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `PUBLIC_URL` (e.g. `https://app.yourdomain.co.za`) and `NODE_ENV=production`. `ANTHROPIC_API_KEY` is optional.
5. Click **Ensure dependencies** to install packages, then open your subdomain.

**Staying awake:** Application Manager stops an app after about 5 minutes without visitors. LiveHQ visits its own `PUBLIC_URL` every 4 minutes, so it stays running. To restart it if the server reboots, also turn on the GitHub backup described below.

**Updating:** in **Git Version Control**, click **Manage**, then **Update from Remote**. Then restart the app in Application Manager.

## Deploy for free on Render (alternative)

**1. Create the database on Turso (free, no card needed)**
1. Sign up at [turso.tech](https://turso.tech) and create a database, for example `livehq`.
2. Copy its **database URL** (starts with `libsql://`) and create an **auth token** for it. Keep both for step 2.

**2. Deploy the app on Render (free plan)**
1. Sign up at [render.com](https://render.com) with your GitHub account.
2. Click **New**, then **Blueprint**, and pick this repository. Render reads `render.yaml`. It sets up the free web service and generates `APP_SECRET` for you.
3. When asked, paste `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` from step 1. You can leave `ANTHROPIC_API_KEY` empty, since AI is optional.
4. Click **Apply**. After the build finishes, your app is live at an address like `https://livehq.onrender.com`.

**3. Keep it awake**

Render's free plan puts an app to sleep after about 15 minutes with no visitors, which would stop scheduled posts. LiveHQ handles this in two ways:
- **Built in:** while it's running, the app visits its own address (`/api/ping`) every 10 minutes, so it never goes idle. There's nothing to set up; it uses the address Render provides.
- **Backup:** the GitHub workflow in `.github/workflows/keep-alive.yml` visits the app every 10 minutes too, and wakes it if it ever falls asleep. To turn it on:
  1. In this GitHub repository, go to **Settings**, then **Secrets and variables**, then **Actions**, then **Variables**, then **New repository variable**.
  2. Set the name to `LIVEHQ_URL` and the value to your Render address.

  GitHub pauses scheduled workflows in repositories with no activity for 60 days. If that happens, re-enable it from the **Actions** tab.

Each ping also publishes any post that came due, so nothing is missed.

**Limits to know**
- Render's free plan includes 750 hours a month, which is enough for one app running all month.
- Render describes the free plan as being for trying things out. Once you have paying customers, move to a paid plan (about $7 a month) and switch the keep-alive off with `KEEP_ALIVE=off`.

**Other hosts:** the `Dockerfile` works on any Docker host. Set `APP_SECRET`, plus either the Turso variables or a persistent volume at `/app/data`.

## How it's built

- **Server:** Node with TypeScript ([Hono](https://hono.dev)).
- **Database:** SQLite through the official `@libsql/client`: Turso in production, a local file in development.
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
app.js             start file for cPanel / Passenger hosting
src/server.ts      API routes, auth, page serving
src/db.ts          schema and query helpers
src/scheduler.ts   publishing and metrics jobs
src/keepalive.ts   pings the app every 10 minutes on free hosting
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
