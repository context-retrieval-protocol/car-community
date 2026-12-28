import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import express from "express";
import type { Container } from "../../src/container.js";
import { addressUnder } from "../../src/lib/public-address.js";
import { runSmokeChecks, type SmokeTarget, smokeTarget } from "../../src/smoke/smoke-checks.js";
import { testDb } from "../support/database.js";
import { resetRegistry, seedExamples, testApp, testContainer } from "../support/test-app.js";

const db = testDb();

/** A built portal as Vite lays it out: the page names one script and one stylesheet under ./assets, relative to its base. */
const portalDir = mkdtempSync(join(tmpdir(), "car-smoke-portal-"));
mkdirSync(join(portalDir, "assets"));
const PORTAL_PAGE =
  '<!doctype html><html><head><script type="module" crossorigin src="./assets/index-a1.js"></script>' +
  '<link rel="stylesheet" crossorigin href="./assets/index-b2.css"></head><body><div id="root"></div></body></html>';
writeFileSync(join(portalDir, "index.html"), PORTAL_PAGE);
writeFileSync(join(portalDir, "assets", "index-a1.js"), "export {};");
writeFileSync(join(portalDir, "assets", "index-b2.css"), "body{}");

let container: Container;
let registry: Server;
let base: URL;
const aliases: Server[] = [];

/** Starts a server on a free port of the loopback address and returns its address. */
async function listen(server: Server): Promise<URL> {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
}

/** An alias host that answers every request with the given status and Location. */
function alias(status: number, location: (path: string) => string): Promise<URL> {
  const server = createServer((req, res) => res.writeHead(status, { Location: location(req.url ?? "/") }).end());
  aliases.push(server);
  return listen(server);
}

function target(overrides: Partial<SmokeTarget> = {}): SmokeTarget {
  return { registryUrl: base, mcpUrl: new URL("/mcp", base), aliasUrls: [], fetch: globalThis.fetch, ...overrides };
}

/** A fetch that answers one path itself and sends every other request to the registry. */
function answering(path: string, answer: () => Response): typeof fetch {
  return (input, init) => (new URL(input instanceof Request ? input.url : String(input)).pathname === path ? Promise.resolve(answer()) : fetch(input, init));
}

/** A fetch that sends every MCP message to the registry and changes the result of one method on its way back. */
function changingMcp(method: string, change: (result: Record<string, unknown>) => void): typeof fetch {
  return async (input, init) => {
    const res = await fetch(input, init);
    const sent = typeof init?.body === "string" ? (JSON.parse(init.body) as { method?: string }) : {};
    if (sent.method !== method) return res;
    const text = await res.text();
    const message = JSON.parse(text.startsWith("{") ? text : text.split("data: ")[1]!) as { result: Record<string, unknown> };
    change(message.result);
    return new Response(JSON.stringify(message), { headers: { "content-type": "application/json" } });
  };
}

const failures = (results: { name: string; ok: boolean; detail?: string }[]) => results.filter((r) => !r.ok);

beforeAll(async () => {
  // localhost is the MCP host: the same registry answers MCP at its root there, as on mcp.<domain>.
  container = testContainer(db, { env: { PORTAL_DIST: portalDir, MCP_HOST: "localhost" } });
  await resetRegistry(db, { anonymousDiscovery: true });
  await seedExamples(container);
  registry = createServer(testApp(container));
  base = await listen(registry);
});

beforeEach(() => db.settings.update({ where: { id: 1 }, data: { anonymousDiscovery: true } }));

afterAll(async () => {
  registry.close();
  for (const server of aliases) server.close();
  await container.close();
  rmSync(portalDir, { recursive: true, force: true });
});

describe("Smoke checks against a running registry", () => {
  it("pass for a working deployment: ready, portal, REST discovery, MCP at the MCP host's root, and a redirecting alias", async () => {
    const mcpHost = new URL(`http://localhost:${base.port}/`);
    const goodAlias = await alias(301, (path) => new URL(path, base).href);
    const results = await runSmokeChecks(target({ mcpUrl: mcpHost, aliasUrls: [goodAlias] }));
    expect(failures(results)).toEqual([]);
    expect(results.map((r) => r.name)).toEqual([
      "The registry is ready",
      "The portal loads",
      "REST discovery answers",
      `An MCP client calls ca_discover at ${mcpHost.href}`,
      `${goodAlias.host} redirects to the registry`,
    ]);
  });

  it("pass for a registry mounted under a path, deep pages included, and find nothing at the host's root", async () => {
    const mounted = createServer(express().use("/teams/a", testApp(container)));
    aliases.push(mounted);
    const host = await listen(mounted);
    const registryUrl = addressUnder(host, "teams/a");
    // As the command builds it from the address alone: MCP is found under the path.
    const results = await runSmokeChecks(smokeTarget(registryUrl.href));
    expect(failures(results)).toEqual([]);
    expect(results).toHaveLength(4);

    // A deep page gets the same shell, whose base keeps its relative files under the path.
    const deep = await fetch(addressUnder(registryUrl, "authorities/urn:car:x"), { headers: { Accept: "text/html" } });
    expect(await deep.text()).toContain('<base href="/teams/a/" />');
    expect((await fetch(new URL("/teams/a/assets/index-a1.js", host))).headers.get("content-type")).toContain("javascript");
    expect((await fetch(new URL("/readyz", host))).status).toBe(404);
    // Without a provider, sign-in sends the browser back to the portal under the path, not to the host's root.
    const signIn = await fetch(addressUnder(registryUrl, "auth/sign-in"), { redirect: "manual" });
    expect(signIn.headers.get("location")).toBe("/teams/a/");
  });

  it("fail discovery and MCP when the registry needs sign-in, and still run every check", async () => {
    await db.settings.update({ where: { id: 1 }, data: { anonymousDiscovery: false } });
    // A registry started now reads the setting fresh (a running one would take up to five seconds).
    const closed = testContainer(db, { env: { PORTAL_DIST: portalDir } });
    const server = createServer(testApp(closed));
    const url = await listen(server);
    try {
      const results = await runSmokeChecks(target({ registryUrl: url, mcpUrl: new URL("/mcp", url) }));
      expect(results).toHaveLength(4);
      expect(failures(results).map((r) => r.name)).toEqual(["REST discovery answers", `An MCP client calls ca_discover at ${new URL("/mcp", url).href}`]);
      expect(failures(results)[0]!.detail).toContain("answered 401");
    } finally {
      server.close();
      await closed.mcp.close(); // not closed.close(): that would disconnect the database the tests share
    }
  });

  it("fail the portal check when the page names an asset that is not served", async () => {
    writeFileSync(join(portalDir, "index.html"), '<!doctype html><script type="module" src="/assets/gone.js"></script><div id="root"></div>');
    try {
      const [, portal] = await runSmokeChecks(target());
      expect(portal).toMatchObject({ name: "The portal loads", ok: false });
      expect(portal!.detail).toContain("/assets/gone.js came back as text/html; charset=utf-8, expected javascript");
    } finally {
      writeFileSync(
        join(portalDir, "index.html"),
        PORTAL_PAGE,
      );
    }
  });

  it("fail an alias that redirects temporarily, or to another address", async () => {
    const temporary = await alias(302, (path) => new URL(path, base).href);
    const elsewhere = await alias(301, () => "https://example.org/");
    const results = await runSmokeChecks(target({ aliasUrls: [temporary, elsewhere] }));
    expect(failures(results).map((r) => r.detail)).toEqual([
      `${new URL("/authorities?q=smoke", temporary).href} answered 302, expected a permanent redirect`,
      `${new URL("/authorities?q=smoke", elsewhere).href} redirects to https://example.org/, expected ${new URL("/authorities?q=smoke", base).href}`,
    ]);
  });

  it("fail readiness when /readyz does not answer 200, even though the process is alive", async () => {
    const notReady = answering("/readyz", () => new Response('{"status":"unavailable"}', { status: 503 }));
    const [ready] = await runSmokeChecks(target({ fetch: notReady }));
    expect(ready).toEqual({
      name: "The registry is ready",
      ok: false,
      detail: `${new URL("/readyz", base).href} answered 503, expected 200: {"status":"unavailable"}`,
    });
  });

  it("fail the MCP check when the server does not offer every tool of the contract", async () => {
    const noTools = changingMcp("tools/list", (result) => (result.tools = []));
    const results = await runSmokeChecks(target({ fetch: noTools }));
    expect(results[3]).toMatchObject({ ok: false, detail: "the MCP server does not offer ca_discover, ca_describe, ca_endpoints, ca_list_domains" });
  });

  it("fail the MCP check when ca_discover answers with an error", async () => {
    const failing = changingMcp("tools/call", (result) => {
      result.isError = true;
      result.content = [{ type: "text", text: "discovery_failed" }];
    });
    const results = await runSmokeChecks(target({ fetch: failing }));
    expect(results[3]).toMatchObject({ ok: false, detail: 'ca_discover failed: [{"type":"text","text":"discovery_failed"}]' });
  });

  it("fail the portal check when the address serves some other page", async () => {
    const other = answering("/", () => new Response("<!doctype html><title>Parked domain</title>", { headers: { "content-type": "text/html" } }));
    const [, portal] = await runSmokeChecks(target({ fetch: other }));
    expect(portal).toMatchObject({ ok: false, detail: `${base.href} is not the portal's page` });
  });

  it("fail discovery when the listing does not match the contract", async () => {
    const wrong = answering("/v1/authorities", () => Response.json({ items: "none" }));
    const [, , discovery] = await runSmokeChecks(target({ fetch: wrong }));
    expect(discovery).toMatchObject({ name: "REST discovery answers", ok: false });
    expect(discovery!.detail).toMatch(/^the listing does not match the contract: .*items/);
  });

  it("fail when nothing answers at the address", async () => {
    const closed = createServer();
    const gone = await listen(closed);
    closed.close();
    const results = await runSmokeChecks(target({ registryUrl: gone, mcpUrl: new URL("/mcp", gone) }));
    expect(results.every((r) => !r.ok)).toBe(true);
    expect(results[0]!.detail).toContain("did not answer");
  });
});

describe("smokeTarget with a bearer token (a registry whose discovery needs one)", () => {
  it("sends the token to the registry's and the MCP endpoint's origins, and to no other", async () => {
    const seen: { host: string; authorization?: string }[] = [];
    const recorder = () => createServer((req, res) => {
      seen.push({ host: req.headers.host ?? "", ...(req.headers.authorization ? { authorization: req.headers.authorization } : {}) });
      res.writeHead(200).end("{}");
    });
    const [registryServer, mcpServer, otherServer] = [recorder(), recorder(), recorder()];
    aliases.push(registryServer, mcpServer, otherServer);
    const [registryUrl, mcpUrl, otherUrl] = await Promise.all([listen(registryServer), listen(mcpServer), listen(otherServer)]);
    const t = smokeTarget(registryUrl.href, { mcp: new URL("/mcp", mcpUrl).href, aliases: [otherUrl.href], bearer: "token-1" });
    await t.fetch(new URL("/v1/authorities", registryUrl), { headers: { accept: "application/json" } });
    await t.fetch(new Request(new URL("/mcp", mcpUrl)));
    await t.fetch(new URL("/authorities", otherUrl));
    expect(seen).toEqual([
      { host: registryUrl.host, authorization: "Bearer token-1" },
      { host: mcpUrl.host, authorization: "Bearer token-1" },
      { host: otherUrl.host },
    ]);
    // Without one, nothing is added.
    seen.length = 0;
    await smokeTarget(registryUrl.href).fetch(new URL("/readyz", registryUrl));
    expect(seen).toEqual([{ host: registryUrl.host }]);
  });
});
