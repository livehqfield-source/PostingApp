import { AtpAgent, RichText } from "@atproto/api";
import type { Adapter, Metrics } from "./index.js";

const SERVICE = process.env.BLUESKY_SERVICE ?? "https://bsky.social";

// Logging in creates a session, which Bluesky rate-limits, so keep one agent per account in memory.
const agents = new Map<string, { agent: AtpAgent; at: number }>();
async function agentFor(handle: string, password: string): Promise<AtpAgent> {
  const key = handle + "\u0000" + password;
  const cached = agents.get(key);
  if (cached && Date.now() - cached.at < 60 * 60 * 1000) return cached.agent;
  const agent = new AtpAgent({ service: SERVICE });
  await agent.login({ identifier: handle, password });
  agents.set(key, { agent, at: Date.now() });
  return agent;
}

export const bluesky: Adapter = {
  async connect(handle, secret) {
    const agent = await agentFor(handle.replace(/^@/, ""), secret);
    return { handle: agent.session?.handle ?? handle };
  },
  async publish(handle, secret, text) {
    const agent = await agentFor(handle, secret);
    const rt = new RichText({ text });
    await rt.detectFacets(agent); // links, mentions and hashtags become clickable
    const res = await agent.post({ text: rt.text, facets: rt.facets, createdAt: new Date().toISOString() });
    const rkey = res.uri.split("/").pop();
    return { externalId: res.uri, url: `https://bsky.app/profile/${agent.session?.handle ?? handle}/post/${rkey}` };
  },
  async metrics(handle, secret, uris) {
    const agent = await agentFor(handle, secret);
    const out = new Map<string, Metrics>();
    for (let i = 0; i < uris.length; i += 25) {
      const res = await agent.getPosts({ uris: uris.slice(i, i + 25) });
      for (const p of res.data.posts) {
        out.set(p.uri, { likes: p.likeCount ?? 0, reposts: p.repostCount ?? 0, replies: p.replyCount ?? 0, quotes: p.quoteCount ?? 0 });
      }
    }
    return out;
  },
  async followers(handle, secret) {
    const agent = await agentFor(handle, secret);
    const res = await agent.getProfile({ actor: agent.session?.did ?? handle });
    return res.data.followersCount ?? 0;
  },
  textLength(text) {
    return new RichText({ text }).graphemeLength;
  },
};
