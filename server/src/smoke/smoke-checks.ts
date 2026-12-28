import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { Contracts } from "../lib/contracts.js";
import { MCP_PROTOCOL_VERSIONS } from "../mcp/registry-mcp-server.js";
import { addressUnder } from "../lib/public-address.js";

/**
 * Checks that a deployed registry works from the outside, as its users reach it: the portal loads, REST discovery
 * answers within the contract, an MCP client calls ca_discover, and each alias hostname redirects to the registry.
 * Read-only: it changes nothing in the registry. Discovery must be open to anonymous callers on the target, or the
 * target carries a bearer token, which every request to the registry's and the MCP address's origins then sends.
 */
export interface SmokeTarget {
  /** Where the portal and the REST API are served, e.g. https://registry.example.org */
  registryUrl: URL;
  /** The MCP endpoint, e.g. https://mcp.example.org/ (default: the registry's /mcp). */
  mcpUrl: URL;
  /** Hostnames that must redirect permanently to the registry, path and query kept. */
  aliasUrls: URL[];
  fetch: typeof fetch;
}

/**
 * A target from the command's addresses: MCP under the registry's address (path kept) unless given. Throws on one that
 * is not http(s). With a bearer token, requests to the registry's and the MCP address's origins carry it, and no other.
 */
export function smokeTarget(registry: string, options: { mcp?: string; aliases?: string[]; bearer?: string } = {}): SmokeTarget {
  const registryUrl = httpAddress(registry, "The registry address");
  const mcpUrl = options.mcp ? httpAddress(options.mcp, "--mcp") : addressUnder(registryUrl, "mcp");
  return {
    registryUrl,
    mcpUrl,
    aliasUrls: (options.aliases ?? []).map((a) => httpAddress(a, "--alias")),
    fetch: options.bearer ? withBearer(options.bearer, [registryUrl.origin, mcpUrl.origin]) : globalThis.fetch,
  };
}

/** fetch that adds Authorization: Bearer <token> to requests to these origins only. */
function withBearer(token: string, origins: string[]): typeof fetch {
  return (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (!origins.includes(url.origin)) return globalThis.fetch(input, init);
    const headers = new Headers(input instanceof Request ? input.headers : undefined);
    for (const [name, value] of new Headers(init.headers)) headers.set(name, value);
    headers.set("authorization", `Bearer ${token}`);
    return globalThis.fetch(input, { ...init, headers });
  };
}

function httpAddress(value: string, what: string): URL {
  try {
    const parsed = new URL(value);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") return parsed;
  } catch {
    // reported below
  }
  throw new Error(`${what} is not an http(s) address: ${value}`);
}

export interface SmokeCheck {
  name(target: SmokeTarget): string;
  run(target: SmokeTarget): Promise<void>;
}

export interface SmokeResult {
  name: string;
  ok: boolean;
  detail?: string;
}

/** A check that did not hold: the message says what came back. */
export class SmokeFailure extends Error {}

function expect(condition: unknown, message: string): asserts condition {
  if (!condition) throw new SmokeFailure(message);
}

async function get(target: SmokeTarget, url: URL, init: RequestInit = {}): Promise<Response> {
  try {
    return await target.fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
  } catch (err) {
    throw new SmokeFailure(`${url.href} did not answer: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Fetches the address and fails unless it answers with the status. */
async function getExpecting(target: SmokeTarget, url: URL, status: number, init: RequestInit = {}): Promise<Response> {
  const res = await get(target, url, init);
  if (res.status === status) return res;
  const body = (await res.text().catch(() => "")).slice(0, 200);
  throw new SmokeFailure(`${url.href} answered ${res.status}, expected ${status}${body ? `: ${body}` : ""}`);
}

const ready: SmokeCheck = {
  name: () => "The registry is ready",
  async run(target) {
    await getExpecting(target, addressUnder(target.registryUrl, "readyz"), 200);
  },
};

/** The portal's page, and every script and stylesheet it names, load. */
const portal: SmokeCheck = {
  name: () => "The portal loads",
  async run(target) {
    const page = addressUnder(target.registryUrl, "");
    const res = await getExpecting(target, page, 200, { headers: { Accept: "text/html" } });
    expect(res.headers.get("content-type")?.startsWith("text/html"), `${page.href} is not an HTML page`);
    const html = await res.text();
    expect(html.includes('<div id="root"'), `${page.href} is not the portal's page`);
    const assets = [...html.matchAll(/<(?:script[^>]*\ssrc|link[^>]*\shref)="([^"]+)"/g)].map((m) => new URL(m[1]!, page));
    const own = assets.filter((a) => a.origin === target.registryUrl.origin && /\.(js|css)$/.test(a.pathname));
    expect(own.length > 0, `${page.href} names no scripts or stylesheets`);
    // A missing file must not pass as the portal's page, which the registry serves for addresses that accept HTML.
    for (const asset of own) {
      const file = await getExpecting(target, asset, 200);
      const type = file.headers.get("content-type") ?? "";
      const wanted = asset.pathname.endsWith(".css") ? "text/css" : "javascript";
      expect(type.includes(wanted), `${asset.href} came back as ${type || "no type"}, expected ${wanted}`);
    }
  },
};

/** A listing answers, and its body is what the contract says. */
const discovery: SmokeCheck = {
  name: () => "REST discovery answers",
  async run(target) {
    const res = await getExpecting(target, addressUnder(target.registryUrl, "v1/authorities?limit=1"), 200, { headers: { Accept: "application/json" } });
    const check = Contracts.instance().responseValidator("listAuthorities", 200)(await res.json());
    expect(check.ok, `the listing does not match the contract: ${check.ok ? "" : JSON.stringify(check.issues)}`);
  },
};

/** The official MCP client connects on the current revision, sees every contract tool and calls ca_discover. */
const mcp: SmokeCheck = {
  name: (target) => `An MCP client calls ca_discover at ${target.mcpUrl.href}`,
  async run(target) {
    const client = new Client(
      { name: "car-smoke-test", version: "1.0.0" },
      { versionNegotiation: { mode: { pin: MCP_PROTOCOL_VERSIONS[0]! } } },
    );
    try {
      await client.connect(new StreamableHTTPClientTransport(target.mcpUrl, { fetch: target.fetch }));
      const { tools } = await client.listTools();
      const offered = new Set(tools.map((t) => t.name));
      const missing = Contracts.instance().allTools().map((t) => t.name).filter((n) => !offered.has(n));
      expect(missing.length === 0, `the MCP server does not offer ${missing.join(", ")}`);
      // The specification requires at least one criterion; any text will do, an empty answer is still an answer.
      const result = await client.callTool({ name: "ca_discover", arguments: { textQuery: "authority" } });
      expect(!result.isError, `ca_discover failed: ${JSON.stringify(result.content)}`);
      const check = Contracts.instance().toolValidator("ca_discover", "output")(result.structuredContent);
      expect(check.ok, `ca_discover's answer does not match the specification: ${check.ok ? "" : JSON.stringify(check.issues)}`);
    } catch (err) {
      if (err instanceof SmokeFailure) throw err;
      throw new SmokeFailure(`MCP at ${target.mcpUrl.href}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      await client.close().catch(() => undefined);
    }
  },
};

/** An alias hostname answers with a permanent redirect to the same address on the registry. */
function redirects(alias: URL): SmokeCheck {
  return {
    name: () => `${alias.host} redirects to the registry`,
    async run(target) {
      const probe = new URL("/authorities?q=smoke", alias);
      const res = await get(target, probe, { redirect: "manual" });
      expect(res.status === 301 || res.status === 308, `${probe.href} answered ${res.status}, expected a permanent redirect`);
      const wanted = addressUnder(target.registryUrl, "authorities?q=smoke").href;
      expect(res.headers.get("location") === wanted, `${probe.href} redirects to ${res.headers.get("location")}, expected ${wanted}`);
    },
  };
}

/** The checks for a target, in the order they run. */
export function smokeChecks(target: SmokeTarget): SmokeCheck[] {
  return [ready, portal, discovery, mcp, ...target.aliasUrls.map(redirects)];
}

/** Runs every check, each even when an earlier one failed, and reports them all. */
export async function runSmokeChecks(target: SmokeTarget, checks = smokeChecks(target)): Promise<SmokeResult[]> {
  const results: SmokeResult[] = [];
  for (const check of checks) {
    const name = check.name(target);
    try {
      await check.run(target);
      results.push({ name, ok: true });
    } catch (err) {
      if (!(err instanceof SmokeFailure)) throw err;
      results.push({ name, ok: false, detail: err.message });
    }
  }
  return results;
}
