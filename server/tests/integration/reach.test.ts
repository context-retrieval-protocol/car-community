import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testDb } from "../support/database.js";
import { McpTestServer } from "../support/mcp-client.js";
import { AS, as, exampleAuthorities, resetRegistry, seedExamples, testApp, testContainer, type TestCaller } from "../support/test-app.js";

/**
 * A caller with a reach, as a host's API client is: whatever its role, it finds, reads, publishes and reviews only
 * within the namespaces, domains and authorities its reach names.
 */
const db = testDb();
const container = testContainer(db);
const app = testApp(container);
const mcp = new McpTestServer(app);

const GLOBEX: TestCaller = { role: "reviewer", subject: "client-globex", reach: { namespaces: ["globex.example"] } };
const SECURITY: TestCaller = { role: "reader", subject: "client-security", reach: { domains: ["urn:car:domain:security"] } };
const NAMED: TestCaller = { role: "reader", subject: "client-named", reach: { authorities: ["urn:car:initech.example:legacy-integration"] } };
const NOTHING: TestCaller = { role: "reviewer", subject: "client-nothing", reach: {} };

const ids = (body: { results: { cad: { authorityId: string } }[] }) => body.results.map((r) => r.cad.authorityId).sort();
const list = (caller: TestCaller) => request(app).get("/v1/authorities?registration=active&registration=deprecated&registration=withdrawn").set(AS, as(caller));

/** A new authority under globex.example, built from an example so it passes every check. */
function draftCad(namespace: string): Record<string, unknown> {
  const base = structuredClone(exampleAuthorities().find((e) => e.cad.authorityId === "urn:car:globex.example:data-governance")!.cad) as Record<string, unknown>;
  return { ...base, authorityId: `urn:car:${namespace}:reach-test`, name: "Reach Test Authority" };
}

beforeAll(async () => {
  await resetRegistry(db, { anonymousDiscovery: true });
  await seedExamples(container);
  await db.namespace.updateMany({ data: { state: "verified", verifiedAt: new Date() } });
  mcp.start();
});
afterAll(async () => {
  await mcp.stop();
  await container.close();
});

describe("Discovery within a reach", () => {
  it("lists only the authorities under its namespaces, in its domains or named, even for a reviewer", async () => {
    expect(ids((await list(GLOBEX)).body)).toEqual(["urn:car:globex.example:data-governance", "urn:car:globex.example:payments"]);
    expect(ids((await list(SECURITY)).body)).toEqual(["urn:car:acme.example:platform-security", "urn:car:acme.example:security"]);
    expect(ids((await list(NAMED)).body)).toEqual(["urn:car:initech.example:legacy-integration"]);
    expect((await list(NOTHING)).body.results).toEqual([]);
  });

  it("counts only what it reaches", async () => {
    expect((await list(GLOBEX)).body.total).toBe(2);
    const domains = await request(app).get("/v1/domains").set(AS, as(SECURITY));
    const count = (id: string) => (domains.body.items as { id: string; authorityCount: number }[]).find((d) => d.id === id)?.authorityCount;
    expect(count("urn:car:domain:security")).toBe(2);
    // A domain none of its authorities names is not shown to it at all, nor counted.
    expect(count("urn:car:domain:architecture")).toBeUndefined();
    expect(domains.body.total).toBe((domains.body.items as unknown[]).length);
  });

  it("answers not found for an authority outside it, as if it did not exist", async () => {
    const outside = await request(app).get(`/v1/authorities/${encodeURIComponent("urn:car:acme.example:architecture")}`).set(AS, as(GLOBEX));
    expect(outside.status).toBe(404);
    const inside = await request(app).get(`/v1/authorities/${encodeURIComponent("urn:car:globex.example:payments")}`).set(AS, as(GLOBEX));
    expect(inside.status).toBe(200);
  });

  it("keeps the MCP tools within it too", async () => {
    const client = await mcp.connect(SECURITY);
    const found = async (domains: string[]) => {
      const result = await client.callTool({ name: "ca_discover", arguments: { domains } });
      return (result.structuredContent as { results: { authorityId: string }[] }).results.map((a) => a.authorityId).sort();
    };
    expect(await found(["urn:car:domain:security", "urn:car:domain:data"])).toEqual(["urn:car:acme.example:platform-security", "urn:car:acme.example:security"]);
    expect(await found(["urn:car:domain:data"])).toEqual([]);
    const outside = await client.callTool({ name: "ca_describe", arguments: { authorityId: "urn:car:globex.example:payments" } });
    expect(outside.isError).toBe(true);
    await client.close();
  });
});

describe("Publishing and review within a reach", () => {
  it("publishes only under a namespace both granted and reached", async () => {
    const publisher: TestCaller = { role: "publisher", subject: "client-publisher", namespaces: ["acme.example", "globex.example"], reach: { namespaces: ["globex.example"] } };
    const allowed = await request(app).post("/v1/drafts").set(AS, as(publisher)).send({ cad: draftCad("globex.example"), visibility: { level: "public" } });
    expect(allowed.status).toBe(201);
    const refused = await request(app).post("/v1/drafts").set(AS, as(publisher)).send({ cad: draftCad("acme.example"), visibility: { level: "public" } });
    expect(refused.status).toBe(403);
    await request(app).delete(`/v1/drafts/${allowed.body.id}`).set(AS, as(publisher)).set("If-Match", allowed.headers.etag as string);
  });

  it("lists and opens only the drafts under the namespaces of its reach", async () => {
    const acmePublisher = as({ role: "publisher", subject: "pat", namespaces: ["acme.example"] });
    const acme = await request(app).post("/v1/drafts").set(AS, acmePublisher).send({ cad: draftCad("acme.example"), visibility: { level: "public" } });
    expect(acme.status).toBe(201);
    const globexPublisher = as({ role: "publisher", subject: "sam", namespaces: ["globex.example"] });
    const globex = await request(app).post("/v1/drafts").set(AS, globexPublisher).send({ cad: draftCad("globex.example"), visibility: { level: "public" } });
    expect(globex.status).toBe(201);

    const listed = await request(app).get("/v1/drafts").set(AS, as(GLOBEX));
    expect((listed.body.items as { id: string }[]).map((d) => d.id)).toEqual([globex.body.id]);
    expect((await request(app).get(`/v1/drafts/${acme.body.id}`).set(AS, as(GLOBEX))).status).toBe(404);
    expect((await request(app).get(`/v1/drafts/${globex.body.id}`).set(AS, as(GLOBEX))).status).toBe(200);
    // Without a reach, the same reviewer sees both.
    const everyone = await request(app).get("/v1/drafts").set(AS, as({ role: "reviewer" }));
    expect((everyone.body.items as { id: string }[]).map((d) => d.id).sort()).toEqual([acme.body.id, globex.body.id].sort());
  });

  it("lists only the namespaces of its reach", async () => {
    const listed = await request(app).get("/v1/namespaces").set(AS, as(GLOBEX));
    expect((listed.body.items as { name: string }[]).map((n) => n.name)).toEqual(["globex.example"]);
  });
});
