// Step-by-step guides for creating each network's developer app, shown in LiveHQ when you click a
// network that isn't switched on yet. {REDIRECT} and {SITE} are filled in with this site's addresses.

export interface Guide { title: string; console: string; env: string[]; minutes: number; steps: string[]; after?: string; noSignIn?: boolean }

const RENDER = (keys: string[]) =>
  `In Render, open the livehq service, then Environment, then "+ Add Environment Variable". Add ${keys.map((k) => k).join(" and ")} with the values you copied. Click "Save, rebuild, and deploy". After about 3 minutes, come back here: the network will say "Sign in".`;

export const GUIDES: Record<string, Guide> = {
  google: {
    title: "Switch on YouTube", console: "https://console.cloud.google.com/", env: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"], minutes: 10,
    steps: [
      "In Google Cloud Console, open your LiveHQ project, then APIs & Services, then Credentials.",
      "Open your OAuth client and make sure this is listed under Authorized redirect URIs: {REDIRECT}",
      RENDER(["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"]),
    ],
  },
  meta: {
    title: "Switch on Facebook Pages", console: "https://developers.facebook.com/apps/", env: ["META_APP_ID", "META_APP_SECRET"], minutes: 15,
    steps: [
      "Go to developers.facebook.com and log in with your Facebook account. Click My Apps, then Create App.",
      "App name: LiveHQ. When it asks for a use case, pick \"Manage everything on your Page\". If it asks for a business portfolio, pick yours (or \"I don't want to connect a business portfolio yet\"). Click Create app.",
      "In the left menu, click Use cases, then Customize next to \"Manage everything on your Page\". Click Add next to each of these permissions: pages_show_list, pages_read_engagement, pages_manage_posts, pages_read_user_content, pages_manage_engagement, business_management.",
      "In the left menu, open Facebook Login for Business (or Facebook Login), then Settings. Paste this into Valid OAuth Redirect URIs and click Save changes: {REDIRECT}",
      "In the left menu, open App settings, then Basic. Set Privacy Policy URL to {SITE}/privacy.html, pick a Category and click Save changes. Then copy the App ID and the App secret (click Show).",
      RENDER(["META_APP_ID", "META_APP_SECRET"]),
      "Then click Facebook in LiveHQ and sign in. Facebook lists the Pages you manage: tick the client's Page. You need to be an admin (or have full control) of each client's Page.",
    ],
    after: "If Facebook says \"Invalid Scopes\" when you sign in: in Facebook Login for Business, open Configurations, create one (User access token, with the permissions from step 3), and add its Configuration ID in Render as META_CONFIG_ID.",
  },
  instagram: {
    title: "Switch on Instagram", console: "https://developers.facebook.com/apps/", env: ["INSTAGRAM_APP_ID", "INSTAGRAM_APP_SECRET"], minutes: 15,
    steps: [
      "Each Instagram account must be a professional account. In the Instagram app: Settings, then Account type and tools, then Switch to professional account (Business or Creator).",
      "Go to developers.facebook.com, My Apps. Open your LiveHQ app (or Create App and name it LiveHQ). Click Add use case and pick \"Manage messages and content on Instagram\".",
      "Open Use cases, then Customize next to Instagram, then \"API setup with Instagram login\". Under \"Set up Instagram business login\", click Business login settings and paste this as the OAuth redirect URI, then Save: {REDIRECT}",
      "On the same page, copy the Instagram app ID and the Instagram app secret.",
      "Until Meta reviews the app, only testers can sign in. In the left menu: App roles, then Roles, then Add People, then Instagram Tester. Add each client's Instagram username. Each account then accepts on instagram.com: Settings, Apps and websites, Tester invites.",
      RENDER(["INSTAGRAM_APP_ID", "INSTAGRAM_APP_SECRET"]),
      "Then click Instagram in LiveHQ and sign in with the client's Instagram account.",
    ],
    after: "Instagram only accepts posts with a photo or video. Their posts, likes and comments come into LiveHQ, and you can reply to comments from the Comments page.",
  },
  threads: {
    title: "Switch on Threads", console: "https://developers.facebook.com/apps/", env: ["THREADS_APP_ID", "THREADS_APP_SECRET"], minutes: 15,
    steps: [
      "Go to developers.facebook.com, My Apps. Open your LiveHQ app (or Create App and name it LiveHQ). Click Add use case and pick \"Access the Threads API\".",
      "Open Use cases, then Customize next to Threads. Add these permissions: threads_basic, threads_content_publish, threads_read_replies, threads_manage_replies, threads_manage_insights.",
      "Open Settings for the Threads use case. Paste this into Redirect Callback URLs: {REDIRECT}. For the Uninstall and Delete callback URLs, paste {SITE}/privacy.html. Save.",
      "Copy the Threads app ID and the Threads app secret from the same Settings page.",
      "Until Meta reviews the app, only testers can sign in. App roles, Roles, Add People, Threads Tester: add each client's Threads username. They accept in the Threads app: Settings, Account, Website permissions, Invites.",
      RENDER(["THREADS_APP_ID", "THREADS_APP_SECRET"]),
    ],
  },
  tiktok: {
    title: "Switch on TikTok", console: "https://developers.tiktok.com/apps/", env: ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"], minutes: 20,
    steps: [
      "Go to developers.tiktok.com and log in. Open Manage apps, then Connect an app. Name it LiveHQ.",
      "Fill in the app details: an icon, a category, a short description. For the Terms of Service link use {SITE}/terms.html and for the Privacy Policy link {SITE}/privacy.html (no full stop at the end). Platforms: tick Web only. If TikTok asks you to verify the URLs, pick URL prefix, enter {SITE}/ and send Claude the name and text of the file TikTok gives you.",
      "Under Products, add Login Kit. In Login Kit, add this as the Web Redirect URI: {REDIRECT}",
      "Under Scopes, tick: user.info.basic, user.info.profile, user.info.stats, video.list.",
      "At the top, switch to Sandbox and add Target users: your TikTok account and each client's. Sandbox works straight away, before TikTok reviews the app. (Later you can Submit for review.)",
      "Copy the Client key and Client secret (the Sandbox ones while you're in Sandbox).",
      RENDER(["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"]),
    ],
    after: "TikTok videos, likes and followers come into LiveHQ. To send planned videos to your TikTok inbox, also add the Content Posting API product with the video.upload scope, set TIKTOK_UPLOAD=1 in Render, then click Reconnect on the TikTok account.",
  },
  linkedin: {
    title: "Switch on LinkedIn", console: "https://www.linkedin.com/developers/apps", env: ["LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET"], minutes: 10,
    steps: [
      "Go to linkedin.com/developers and click Create app. App name: LiveHQ. For LinkedIn Page, pick your company's page (LinkedIn requires one). Upload a logo, tick the agreement and click Create app.",
      "Open the Products tab. Click Request access for \"Sign In with LinkedIn using OpenID Connect\" and for \"Share on LinkedIn\". Both are approved straight away.",
      "Open the Auth tab. Under Authorized redirect URLs, click Add redirect URL, paste this and click Update: {REDIRECT}",
      "On the Auth tab, copy the Client ID and the Primary Client Secret.",
      RENDER(["LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET"]),
    ],
    after: "This posts to personal LinkedIn profiles. Posting to company pages needs LinkedIn's Community Management API approval, which LinkedIn gives to registered businesses.",
  },
  x: {
    title: "X (Twitter)", console: "https://developer.x.com/", env: [], minutes: 0, noSignIn: true,
    steps: [
      "X charges for posting through its API: the Basic plan costs about $200 a month.",
      "If you'd like X anyway, sign up for a plan at developer.x.com and tell Claude. LiveHQ's X sign-in gets built then.",
    ],
  },
  pinterest: {
    title: "Pinterest", console: "https://developers.pinterest.com/", env: [], minutes: 0, noSignIn: true,
    steps: [
      "Pinterest needs to approve an app before it can pin for other accounts.",
      "Go to developers.pinterest.com, connect your Pinterest business account and apply for access. Pinterest usually answers within a few days.",
      "When it's approved, tell Claude. LiveHQ's Pinterest sign-in gets built then.",
    ],
  },
};
