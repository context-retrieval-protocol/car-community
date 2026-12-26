import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDiscoveryApp } from "../../src/index.js";
import type { DiscoveryQuery } from "../../src/services/authorities/authority.service.js";
import type { RequestContext } from "../../src/lib/request-context.js";
import { testDb } from "../support/database.js";
import { McpTestServer } from "../support/mcp-client.js";
import { AS, as, expectContract, resetRegistry, seedExamples, testContainer } from "../support/test-app.js";

/**
 * A discovery-only application over a host's own search (createDiscoveryApp): the registry's contract, access rule
 * and MCP tool, answering from what the host finds, such as a directory across many registries.
 */
const db = testDb();
const container = testContainer(db);
const asked: { ctx: RequestContext; query: DiscoveryQuery }[] = [];

/** A host's search: the registry's own, with every result marked as coming from another registry. */
const search = {
  async list(ctx: RequestContext, query: DiscoveryQuery) {
    asked.push({ ctx, query });
    const page = await container.services.authorities.list(ctx, query);
    return { ...page, results: page.results.map((r) => ({ ...r, sourceRegistry: "https://elsewhere.test/t/acme" })) };
  },
};
const app = createDiscoveryApp(container, search);
const mcp = new McpTestServer(app);
const READER = { role: "reader" as const, subject: "reader" };

beforeAll(async () => {
  await resetRegistry(db, { anonymousDiscovery: false });
  await seedExamples(container);
  mcp.start();
});
afterAll(async () => {
  await mcp.stop();
  await container.close();
});

describe("A discovery-only application", () => {
  it("answers GET /v1/authorities from the host's search, in the contract's form", async () => {
    const res = await request(app).get("/v1/authorities?domain=urn:car:domain:security&sort=name").set(AS, as(READER));
    expectContract(res, "listAuthorities", 200);
    expect(res.body.results.length).toBeGreaterThan(0);
    expect(res.body.results.every((r: { sourceRegistry: string }) => r.sourceRegistry === "https://elsewhere.test/t/acme")).toBe(true);
    const last = asked.at(-1)!;
    expect(last.query.domains).toEqual(["urn:car:domain:security"]);
    expect(last.ctx.caller.actor).toBe("reader");
  });

  it("checks the request against the contract before the search is asked", async () => {
    const before = asked.length;
    expectContract(await request(app).get("/v1/authorities?registration=nonsense").set(AS, as(READER)), "listAuthorities", 400);
    expect(asked.length).toBe(before);
  });

  it("keeps the registry's access rule: no one without a role while anonymous discovery is off", async () => {
    const res = await request(app).get("/v1/authorities?domain=urn:car:domain:security");
    expect(res.status).toBe(401);
  });

  it("serves ca_discover alone over MCP, from the same search", async () => {
    const client = await mcp.connect(READER);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(["ca_discover"]);
    const result = await client.callTool({ name: "ca_discover", arguments: { domains: ["urn:car:domain:security"] } });
    const results = (result.structuredContent as { results: { sourceRegistry?: string }[] }).results;
    expect(results.length).toBeGreaterThan(0);
    expect(results.every((r) => r.sourceRegistry === "https://elsewhere.test/t/acme")).toBe(true);
    await client.close();
  });

  it("answers nothing else: no other operation, no portal", async () => {
    for (const path of ["/v1/drafts", "/v1/settings", `/v1/authorities/${encodeURIComponent("urn:car:acme.example:security")}`, "/"]) {
      const res = await request(app).get(path).set(AS, as({ role: "administrator", subject: "admin" }));
      expect(res.status, path).toBe(404);
    }
  });
});
