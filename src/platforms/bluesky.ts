import { AtpAgent, RichText, type AtpSessionData } from "@atproto/api";
import { cfg } from "../config.js";
import type { AccountCtx, Adapter, Metrics } from "./index.js";

const service = () => cfg("BLUESKY_SERVICE") ?? "https://bsky.social";

// Bluesky rate-limits logins, so reuse a stored session (refreshed automatically) and
// only log in with the app password when there is no valid session.
const agents = new Map<string, AtpAgent>();
async function agentFor(ctx: AccountCtx): Promise<AtpAgent> {
  const cached = agents.get(ctx.handle);
  if (cached?.session) return cached;
  const agent = new AtpAgent({
    service: service(),
    persistSession: (_evt, sess) => { void ctx.saveSession?.(sess ? JSON.stringify(sess) : null); },
  });
  let ok = false;
  if (ctx.session) {
    try { await agent.resumeSession(JSON.parse(ctx.session) as AtpSessionData); ok = !!agent.session; } catch { ok = false; }
  }
  if (!ok) await agent.login({ identifier: ctx.handle.replace(/^@/, ""), password: ctx.secret });
  agents.set(ctx.handle, agent);
  return agent;
}

export const bluesky: Adapter = {
  async connect(ctx) {
    const agent = new AtpAgent({ service: service() });
    await agent.login({ identifier: ctx.handle.replace(/^@/, ""), password: ctx.secret });
    return { handle: agent.session?.handle ?? ctx.handle, session: agent.session ? JSON.stringify(agent.session) : null };
  },
  async publish(ctx, text) {
    const agent = await agentFor(ctx);
    const rt = new RichText({ text });
    await rt.detectFacets(agent); // links, mentions and hashtags become clickable
    const res = await agent.post({ text: rt.text, facets: rt.facets, createdAt: new Date().toISOString() });
    const rkey = res.uri.split("/").pop();
    return { externalId: res.uri, url: `https://bsky.app/profile/${agent.session?.handle ?? ctx.handle}/post/${rkey}` };
  },
  async metrics(ctx, uris) {
    const agent = await agentFor(ctx);
    const out = new Map<string, Metrics>();
    for (let i = 0; i < uris.length; i += 25) {
      const res = await agent.getPosts({ uris: uris.slice(i, i + 25) });
      for (const p of res.data.posts) {
        out.set(p.uri, { likes: p.likeCount ?? 0, reposts: p.repostCount ?? 0, replies: p.replyCount ?? 0, quotes: p.quoteCount ?? 0 });
      }
    }
    return out;
  },
  async followers(ctx) {
    const agent = await agentFor(ctx);
    const res = await agent.getProfile({ actor: agent.session?.did ?? ctx.handle });
    return res.data.followersCount ?? 0;
  },
};
