// Settings come from environment variables in Node and from bindings/secrets on Cloudflare Workers.
const vars: Record<string, string | undefined> = {};
export function setConfig(values: Record<string, unknown>) {
  for (const [k, v] of Object.entries(values)) if (typeof v === "string") vars[k] = v;
}
export function cfg(key: string): string | undefined {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return vars[key] ?? proc?.env?.[key];
}
