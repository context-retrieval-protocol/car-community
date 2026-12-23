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
  return JSON.parse((result.content[0] as { text: string }).text) as { code: string; message: string; retryable: boolean; details?: string[] };
}

const GRAPH = "urn:crp:capability:context-graph";
const RESOLUTION = "urn:crp:capability:context-resolution";
type Body = Record<string, unknown> & { items?: unknown[]; completeness?: string; nextCursor?: string };

/** Retrieval times differ between any two calls; nothing else may. */
function withoutRetrievalTimes(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutRetrievalTimes);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).filter(([k]) => k !== "retrievedAt").map(([k, v]) => [k, withoutRetrievalTimes(v)]));
  }
  return value;
}

/** A REST answer reduced to what the tool returns: REST adds a few registry-only fields to the specification's. */
const asTool: Record<string, (body: Body, limit?: number) => unknown> = {
  ca_discover: ({ total: _total, ...rest }) => rest,
  ca_describe: ({ cad, sourceRegistry, verification }) => ({ cad, sourceRegistry, verification }),
  ca_endpoints: ({ authorityId, endpoints }) => ({ authorityId, endpoints }),
  ca_list_domains: (body, limit = 25) => ({
    domains: body.items,
    page: { pageSize: limit, hasMore: body.completeness === "partial", ...(body.nextCursor ? { nextCursor: body.nextCursor } : {}) },
  }),
};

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
  it("lists the four tools in the contract's order, each naming its CAR operation, with self-contained schemas", async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(["ca_discover", "ca_describe", "ca_endpoints", "ca_list_domains"]);
    for (const tool of tools) {
      const declared = contracts.publishedTool(tool.name);
      expect(tool).toMatchObject({ title: declared.title, description: declared.description, inputSchema: declared.inputSchema, outputSchema: declared.outputSchema, annotations: declared.annotations });
      expect(tool._meta?.["com.contextauthorityregistry/operation"]).toBe(tool.name.replace("ca_", "ca."));
      // No reference points outside the schema: every specification schema it uses travels with it.
      for (const schema of [tool.inputSchema, tool.outputSchema]) {
        const embedded = new Set(Object.values((schema as { $defs?: Record<string, { $id?: string }> }).$defs ?? {}).map((d) => d.$id));
        const refs = JSON.stringify(schema).match(/"\$ref":"[^"#]+/g) ?? [];
        for (const ref of refs) expect(embedded).toContain(ref.slice(8));
      }
    }
    await client.close();
  });

  it("refuses ca_discover without a criterion, as the specification requires (CAR 13.9.1)", async () => {
    const client = await connect();
    const result = await client.callTool({ name: "ca_discover", arguments: { registrationStatuses: ["active"] } });
    expect(errorOf(result)).toMatchObject({ code: "invalid-request", retryable: false });
    await client.close();
  });

  it.each([
    ["ca_discover", { textQuery: "decision", registrationStatuses: ["active"] }, "/v1/authorities?q=decision&registration=active"],
    ["ca_discover", { domains: ["urn:car:domain:security"] }, "/v1/authorities?domain=urn%3Acar%3Adomain%3Asecurity"],
    ["ca_discover", { capabilityIds: [GRAPH], protocolRequirements: { crp: ["0.1"] } }, `/v1/authorities?capability=${encodeURIComponent(GRAPH)}&crpVersion=0.1`],
    ["ca_discover", { authorityIds: ["urn:car:acme.example:architecture"], verificationStates: ["not-verified"] }, "/v1/authorities?authorityId=urn%3Acar%3Aacme.example%3Aarchitecture&verification=not-verified"],
    ["ca_describe", { authorityId: "urn:car:acme.example:architecture" }, "/v1/authorities/urn%3Acar%3Aacme.example%3Aarchitecture"],
    ["ca_describe", { authorityId: "urn:car:acme.example:architecture", version: "1" }, "/v1/authorities/urn%3Acar%3Aacme.example%3Aarchitecture?version=1"],
    ["ca_endpoints", { authorityId: "urn:car:globex.example:data-governance" }, "/v1/authorities/urn%3Acar%3Aglobex.example%3Adata-governance/endpoints"],
    ["ca_endpoints", { authorityId: "urn:car:globex.example:data-governance", endpointIds: ["shared"] }, "/v1/authorities/urn%3Acar%3Aglobex.example%3Adata-governance/endpoints?endpointId=shared"],
    ["ca_list_domains", { page: { pageSize: 2 } }, "/v1/domains?limit=2"],
  ] as const)("%s %j answers as REST does, in the specification's form (F8)", async (name, args, rest) => {
    const client = await connect();
    const result = await client.callTool({ name, arguments: args as Record<string, unknown> });
    expect(result.isError).toBeFalsy();
    const checked = contracts.toolValidator(name, "output")(result.structuredContent);
    expect(checked.ok ? [] : checked.issues).toEqual([]);
    const viaRest = await request(app).get(rest);
    expect(viaRest.status).toBe(200);
    const limit = "page" in args ? args.page.pageSize : undefined;
    expect(withoutRetrievalTimes(result.structuredContent)).toEqual(withoutRetrievalTimes(asTool[name]!(viaRest.body, limit)));
    expect((result.content[0] as { text: string }).text.startsWith(UNTRUSTED_NOTICE)).toBe(true);
    await client.close();
  });

  it("applies the same visibility as REST: what a caller cannot see is not found (F17)", async () => {
    const anonymous = await connect();
    const hidden = await anonymous.callTool({ name: "ca_describe", arguments: { authorityId: "urn:car:acme.example:platform-security" } });
    expect(errorOf(hidden)).toMatchObject({ code: "authority-not-found", retryable: false });
    await anonymous.close();
    const reader = await connect({ role: "reader" });
    const seen = await reader.callTool({ name: "ca_describe", arguments: { authorityId: "urn:car:acme.example:platform-security" } });
    expect(seen.isError).toBeFalsy();
    const found = await reader.callTool({ name: "ca_discover", arguments: { domains: ["urn:car:domain:security"] } });
    expect((found.structuredContent as { results: unknown[] }).results).toHaveLength(2);
    await reader.close();
  });

  it("answers an unknown identifier with the CAR error authority-not-found (CAR 13.9.6)", async () => {
    const client = await connect();
    const result = await client.callTool({ name: "ca_endpoints", arguments: { authorityId: "urn:car:acme.example:nothing" } });
    const error = errorOf(result);
    expect(error.code).toBe("authority-not-found");
    expect(contracts.specValidator("https://contextauthorityregistry.org/schemas/car/0.10/error.schema.json")(error).ok).toBe(true);
    await client.close();
  });

  it("answers arguments outside the input schema with a tool error naming them", async () => {
    const client = await connect();
    const result = await client.callTool({ name: "ca_discover", arguments: { textQuery: "x", page: { pageSize: 500 }, rank: true } });
    const error = errorOf(result);
    expect(error).toMatchObject({ code: "invalid-request", retryable: false });
    expect(error.details).toEqual(expect.arrayContaining(["/page/pageSize: must be <= 200", "/rank: must NOT have additional properties"]));
    await client.close();
  });

  it("refuses an unknown tool", async () => {
    const client = await connect();
    await expect(client.callTool({ name: "ca_rank", arguments: {} })).rejects.toThrow();
    await client.close();
  });

  it("pages ca_discover with the cursor it returns", async () => {
    const client = await connect({ role: "reviewer" });
    const criteria = { capabilityIds: [RESOLUTION], registrationStatuses: ["active", "deprecated", "withdrawn"] };
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let call = 0; call < 5; call++) {
      const result = await client.callTool({ name: "ca_discover", arguments: { ...criteria, page: { pageSize: 2, ...(cursor ? { cursor } : {}) } } });
      const body = result.structuredContent as { results: { authorityId: string }[]; page: { hasMore: boolean; nextCursor?: string } };
      seen.push(...body.results.map((r) => r.authorityId));
      if (!body.page.hasMore) break;
      cursor = body.page.nextCursor;
    }
    expect(new Set(seen).size).toBe(6);
    // A cursor belongs to its criteria (CAR 13.9.7).
    const first = await client.callTool({ name: "ca_discover", arguments: { ...criteria, page: { pageSize: 2 } } });
    const next = (first.structuredContent as { page: { nextCursor: string } }).page.nextCursor;
    const other = await client.callTool({ name: "ca_discover", arguments: { textQuery: "security", page: { pageSize: 2, cursor: next } } });
    expect(errorOf(other).code).toBe("invalid-request");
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
