import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { Contracts } from "../../src/lib/contracts.js";
import { UNTRUSTED_NOTICE } from "../../src/mcp/base-tool.js";
import { MCP_PROTOCOL_VERSIONS } from "../../src/mcp/registry-mcp-server.js";
import { testDb } from "../support/database.js";
import { AS, as, resetRegistry, seedExamples, testApp, testContainer } from "../support/test-app.js";

const db = testDb();
const container = testContainer(db);
const app = testApp(container);
const contracts = Contracts.instance();
let server: Server;
let url: URL;

/** An MCP client of the official SDK, connected to the running registry, optionally signed in as someone. */
async function connect(caller?: Parameters<typeof as>[0], era: "modern" | "legacy" = "modern"): Promise<Client> {
  // Modern clients pin the current revision; legacy ones use the 2025 handshake (the client's default).
  const client = new Client(
    { name: "car-test", version: "1.0.0" },
    era === "modern" ? { versionNegotiation: { mode: { pin: MCP_PROTOCOL_VERSIONS[0]! } } } : {},
  );
  const headers: Record<string, string> = caller ? { [AS]: as(caller) } : {};
  await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers } }));
  return client;
}

function errorOf(result: { isError?: boolean; content: unknown[] }) {
  expect(result.isError).toBe(true);
  return JSON.parse((result.content[0] as { text: string }).text) as { code: string; status: number };
}

beforeAll(async () => {
  await resetRegistry(db, { anonymousDiscovery: true });
  await seedExamples(container);
  server = app.listen(0);
  url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`);
});
afterAll(async () => {
  server.close();
  await container.close();
});

describe("MCP server: protocol", () => {
  it("speaks MCP 2026-07-28 with the official client, and answers server/discover", async () => {
    const client = await connect();
    expect(client.getNegotiatedProtocolVersion()).toBe("2026-07-28");
    const discovered = await client.discover();
    expect(discovered.supportedVersions).toContain("2026-07-28");
    expect(discovered.capabilities.tools).toBeDefined();
    expect(client.getServerVersion()).toMatchObject({ name: "car-community", title: "Context Authority Registry" });
    expect(client.getInstructions()).toBe(UNTRUSTED_NOTICE);
    await client.close();
  });

  it("serves a 2025-11-25 client of the official SDK (N14)", async () => {
    const client = await connect(undefined, "legacy");
    expect(client.getNegotiatedProtocolVersion()).toBe("2025-11-25");
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(4);
    const result = await client.callTool({ name: "ca_list_domains", arguments: {} });
    expect(result.isError).toBeFalsy();
    await client.close();
  });

  it("offers 2025-11-25 to clients of older revisions: only the current revision and the one before are served", async () => {
    const res = await request(app)
      .post("/mcp")
      .set("Accept", "application/json, text/event-stream")
      .send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "older", version: "1" } } });
    const body = res.headers["content-type"]?.startsWith("text/event-stream") ? JSON.parse(res.text.split("data: ")[1]!) : res.body;
    expect(body.result.protocolVersion).toBe("2025-11-25");
  });

  it("answers the 2025 handshake without creating a session", async () => {
    const init = await request(app)
      .post("/mcp")
      .set("Accept", "application/json, text/event-stream")
      .send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "old", version: "1" } } });
    expect(init.status).toBe(200);
    const body = init.headers["content-type"]?.startsWith("text/event-stream") ? JSON.parse(init.text.split("data: ")[1]!) : init.body;
    expect(body.result.protocolVersion).toBe("2025-11-25");
    expect(init.headers["mcp-session-id"]).toBeUndefined();
  });
});

describe("MCP server: tools", () => {
  it("lists the four tools in the contract's order, exactly as the contract describes them", async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(["ca_discover", "ca_describe", "ca_endpoints", "ca_list_domains"]);
    for (const tool of tools) {
      const declared = contracts.tool(tool.name);
      expect(tool).toMatchObject({ title: declared.title, description: declared.description, inputSchema: declared.inputSchema, outputSchema: declared.outputSchema, annotations: declared.annotations });
    }
    await client.close();
  });

  it.each([
    ["ca_discover", {}, "/v1/authorities"],
    ["ca_discover", { query: "decision", registration: ["active"] }, "/v1/authorities?q=decision&registration=active"],
    ["ca_describe", { authorityId: "urn:car:acme.example:architecture" }, "/v1/authorities/urn%3Acar%3Aacme.example%3Aarchitecture"],
    ["ca_describe", { authorityId: "urn:car:acme.example:architecture", version: "1" }, "/v1/authorities/urn%3Acar%3Aacme.example%3Aarchitecture?version=1"],
    ["ca_endpoints", { authorityId: "urn:car:globex.example:data-governance" }, "/v1/authorities/urn%3Acar%3Aglobex.example%3Adata-governance/endpoints"],
    ["ca_list_domains", { limit: 2 }, "/v1/domains?limit=2"],
  ])("%s %j answers exactly as REST does (F8)", async (name, args, rest) => {
    const client = await connect();
    const result = await client.callTool({ name, arguments: args });
    expect(result.isError).toBeFalsy();
    expect(contracts.toolValidator(name, "output")(result.structuredContent).ok).toBe(true);
    const viaRest = await request(app).get(rest);
    expect(result.structuredContent).toEqual(viaRest.body);
    expect((result.content[0] as { text: string }).text.startsWith(UNTRUSTED_NOTICE)).toBe(true);
    await client.close();
  });

  it("applies the same visibility as REST: what a caller cannot see is not found (F17)", async () => {
    const anonymous = await connect();
    const hidden = await anonymous.callTool({ name: "ca_describe", arguments: { authorityId: "urn:car:acme.example:platform-security" } });
    expect(errorOf(hidden)).toMatchObject({ code: "authority_not_found", status: 404 });
    await anonymous.close();
    const reader = await connect({ role: "reader" });
    const seen = await reader.callTool({ name: "ca_describe", arguments: { authorityId: "urn:car:acme.example:platform-security" } });
    expect(seen.isError).toBeFalsy();
    const found = await reader.callTool({ name: "ca_discover", arguments: { domain: "security" } });
    expect((found.structuredContent as { items: unknown[] }).items).toHaveLength(2);
    await reader.close();
  });

  it("answers an unknown identifier with authority_not_found", async () => {
    const client = await connect();
    const result = await client.callTool({ name: "ca_endpoints", arguments: { authorityId: "urn:car:acme.example:nothing" } });
    expect(errorOf(result).code).toBe("authority_not_found");
    await client.close();
  });

  it("answers arguments outside the input schema with a tool error naming them", async () => {
    const client = await connect();
    const result = await client.callTool({ name: "ca_discover", arguments: { limit: 500, rank: true } });
    expect(errorOf(result)).toMatchObject({ code: "invalid_request", status: 400 });
    await client.close();
  });

  it("refuses an unknown tool", async () => {
    const client = await connect();
    await expect(client.callTool({ name: "ca_rank", arguments: {} })).rejects.toThrow();
    await client.close();
  });

  it("pages ca_discover with the cursor it returns", async () => {
    const client = await connect({ role: "reviewer" });
    const first = await client.callTool({ name: "ca_discover", arguments: { limit: 2 } });
    const page = first.structuredContent as { completeness: string; nextCursor: string };
    expect(page.completeness).toBe("partial");
    const second = await client.callTool({ name: "ca_discover", arguments: { limit: 2, cursor: page.nextCursor } });
    expect(second.isError).toBeFalsy();
    await client.close();
  });
});

describe("MCP server: HTTP", () => {
  it("counts MCP requests against the caller's rate limit (N8)", async () => {
    const res = await request(app).post("/mcp").set("Accept", "application/json, text/event-stream").send({ jsonrpc: "2.0", id: 1, method: "ping" });
    expect(res.headers["ratelimit-limit"]).toBeDefined();
  });

  it("answers GET on the endpoint with 405: there are no sessions to stream", async () => {
    const res = await request(app).get("/mcp").set("Accept", "text/event-stream");
    expect(res.status).toBe(405);
  });

  it("asks anonymous callers to sign in while anonymous discovery is off", async () => {
    await db.settings.update({ where: { id: 1 }, data: { anonymousDiscovery: false } });
    const closed = testContainer(db);
    try {
      const res = await request(testApp(closed)).post("/mcp").set("Accept", "application/json, text/event-stream").send({ jsonrpc: "2.0", id: 1, method: "tools/list" });
      expect(res.status).toBe(401);
      expect(res.headers["www-authenticate"]).toBe("Bearer");
      const reader = await request(testApp(closed))
        .post("/mcp")
        .set(AS, as({ role: "reader" }))
        .set("Accept", "application/json, text/event-stream")
        .send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "t", version: "1" } } });
      expect(reader.status).toBe(200);
    } finally {
      await db.settings.update({ where: { id: 1 }, data: { anonymousDiscovery: true } });
      await closed.close();
    }
  });

  it("serves MCP at the root of the MCP host, and only there", async () => {
    const hosted = testContainer(db, { env: { MCP_HOST: "mcp.registry.test" } });
    const mcpHostApp = createApp(hosted);
    try {
      const init = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "t", version: "1" } } };
      const onHost = await request(mcpHostApp).post("/").set("Host", "mcp.registry.test").set("Accept", "application/json, text/event-stream").send(init);
      expect(onHost.status).toBe(200);
      const elsewhere = await request(mcpHostApp).post("/").set("Host", "registry.test").set("Accept", "application/json, text/event-stream").send(init);
      expect(elsewhere.status).toBe(404);
    } finally {
      await hosted.close();
    }
  });
});
