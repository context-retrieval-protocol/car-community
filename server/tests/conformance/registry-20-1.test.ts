import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CAD_SCHEMA_ID } from "../../src/lib/cad/declared-cad.js";
import { Contracts } from "../../src/lib/contracts.js";
import { testDb } from "../support/database.js";
import { McpTestServer, toolJson } from "../support/mcp-client.js";
import { AS, as, exampleAuthorities, resetRegistry, seedContext, seedExamples, StubEndpointProbe, testApp, testContainer } from "../support/test-app.js";

/**
 * CAR Working Draft 0.12 section 20.1, "CAR-Compatible Registry" (19.1 in Working Draft 0.10): one test for each thing a
 * registry MUST do, numbered as the specification numbers them. Item 13 applies only to a registry that advertises
 * provider provisioning, which this one does not. Answers are checked against the specification's own schemas (contracts/schemas),
 * through REST and through the MCP tools agents use.
 */

const db = testDb();
const probe = new StubEndpointProbe();
const container = testContainer(db, { endpointProbe: probe });
const app = testApp(container);
const mcp = new McpTestServer(app);
const contracts = Contracts.instance();

const CAR = "https://contextauthorityregistry.org/schemas/car/0.12";
const valid = (schemaId: string, value: unknown) => {
  const result = contracts.specValidator(schemaId)(value);
  return result.ok ? [] : result.issues;
};

const ID = "urn:car:acme.example:architecture";
const NEW_ID = "urn:car:acme.example:records-retention";
const enc = encodeURIComponent;
const reader = as({ role: "reader" });
const publisher = as({ role: "publisher", subject: "kc|pat", namespaces: ["acme.example"] });
const reviewer = as({ role: "reviewer", subject: "kc|rev" });
const example = (id = ID) => structuredClone(exampleAuthorities().find((e) => e.cad.authorityId === id)!.cad) as Record<string, unknown>;

/** A full CAD for a new authority, as the registration request carries it. */
function fullCad(): Record<string, unknown> {
  const base = example();
  return {
    ...base,
    authorityId: NEW_ID,
    name: "Records Retention Authority",
    domains: [{ id: "urn:car:domain:data", name: "Data", description: "Data governance, ownership and quality" }],
    mcpEndpoints: [{ ...(base.mcpEndpoints as Record<string, unknown>[])[0], uri: "https://records.acme.example/mcp" }],
    version: "1",
    status: { registration: "active", operation: "available" },
  };
}

/** Registers and approves a new authority through the specification's registration request. */
async function registerAndApprove(): Promise<void> {
  const res = await request(app).post("/v1/registrations").set(AS, publisher).send({ operation: "register", cad: fullCad() });
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  const draft = await db.draft.findFirstOrThrow({ where: { authorityId: NEW_ID, state: "in_review" } });
  const read = await request(app).get(`/v1/drafts/${draft.id}`).set(AS, reviewer);
  expect((await request(app).post(`/v1/drafts/${draft.id}/approve`).set(AS, reviewer).set("If-Match", read.headers.etag as string).send({})).status).toBe(200);
}

beforeAll(() => mcp.start());
beforeEach(async () => {
  await resetRegistry(db, { anonymousDiscovery: true });
  await seedExamples(container);
  await db.namespace.updateMany({ where: { name: { in: ["acme.example", "globex.example"] } }, data: { state: "verified", verifiedAt: new Date() } });
});
afterAll(async () => {
  await mcp.stop();
  await container.close();
});

describe("CAR 20.1: a CAR-compatible registry MUST", () => {
  it("1. support the standardized Context Authority Description format", async () => {
    const listed = await request(app).get("/v1/authorities").set(AS, reader);
    expect(listed.body.results.length).toBeGreaterThan(0);
    for (const result of listed.body.results) expect(valid(CAD_SCHEMA_ID, result.cad)).toEqual([]);
    const client = await mcp.connect({ role: "reader" });
    const described = toolJson<{ cad: unknown }>(await client.callTool({ name: "ca_describe", arguments: { authorityId: ID } }));
    expect(valid(CAD_SCHEMA_ID, described.cad)).toEqual([]);
    expect(valid(`${CAR}/authority-description-response.schema.json`, described)).toEqual([]);
  });

  it("2. maintain persistent and unique Context Authority identifiers within its registry", async () => {
    // Unique: an identifier already registered is refused, by the registration request and by a new draft.
    const again = await request(app).post("/v1/registrations").set(AS, publisher).send({ operation: "register", cad: { ...fullCad(), authorityId: ID } });
    expect(again.body).toMatchObject({ status: 409, carCode: "registration-conflict" });
    // Persistent: a new version keeps it, and a withdrawn authority's is never used again.
    const entry = exampleAuthorities().find((e) => e.cad.authorityId === ID)!;
    await container.services.seed.importAuthority(seedContext, { ...entry, cad: { ...entry.cad, description: "Revised." } });
    const current = await request(app).get(`/v1/authorities/${enc(ID)}`).set(AS, reader);
    expect(current.body.cad).toMatchObject({ authorityId: ID, version: "2" });
    const etag = current.headers.etag as string;
    await request(app).put(`/v1/authorities/${enc(ID)}/status`).set(AS, publisher).set("If-Match", etag).send({ registration: "withdrawn", operation: "unavailable", statusDescription: "Retired." });
    const reuse = await request(app).post("/v1/drafts").set(AS, publisher).send({ cad: example(), visibility: { level: "public" } });
    const checks = await request(app).post(`/v1/drafts/${reuse.body.id}/check`).set(AS, publisher);
    expect(checks.body.checks).toContainEqual(expect.objectContaining({ check: "identifier", passed: false }));
  });

  it("3. support registration and retrieval of Context Authority Descriptions", async () => {
    const res = await request(app).post("/v1/registrations").set(AS, publisher).send({ operation: "register", cad: fullCad() });
    expect(valid(`${CAR}/registration-response.schema.json`, res.body)).toEqual([]);
    const draft = await db.draft.findFirstOrThrow({ where: { authorityId: NEW_ID, state: "in_review" } });
    const read = await request(app).get(`/v1/drafts/${draft.id}`).set(AS, reviewer);
    await request(app).post(`/v1/drafts/${draft.id}/approve`).set(AS, reviewer).set("If-Match", read.headers.etag as string).send({});
    const retrieved = await request(app).get(`/v1/authorities/${enc(NEW_ID)}`).set(AS, reader);
    expect(retrieved.status).toBe(200);
    expect(retrieved.body.cad).toMatchObject({ authorityId: NEW_ID, name: "Records Retention Authority", version: "1" });
  });

  it("4. support discovery based on declared authority scope and Information Domains", async () => {
    const client = await mcp.connect({ role: "reader" });
    const byDomain = toolJson<{ results: { authorityId: string; cad: { domains: { id: string }[] } }[] }>(
      await client.callTool({ name: "ca_discover", arguments: { domains: ["urn:car:domain:architecture"] } }),
    );
    expect(byDomain.results.length).toBeGreaterThan(0);
    for (const result of byDomain.results) expect(result.cad.domains.map((d) => d.id)).toContain("urn:car:domain:architecture");
    expect(valid(`${CAR}/authority-discovery-response.schema.json`, byDomain)).toEqual([]);
    const byScope = toolJson<{ results: { authorityId: string }[] }>(await client.callTool({ name: "ca_discover", arguments: { textQuery: "architecture decisions" } }));
    expect(byScope.results.map((r) => r.authorityId)).toContain(ID);
  });

  it("5. provide MCP endpoint information", async () => {
    const client = await mcp.connect({ role: "reader" });
    const endpoints = toolJson<{ endpoints: { endpointId: string; uri: string; transport: string }[] }>(await client.callTool({ name: "ca_endpoints", arguments: { authorityId: ID } }));
    expect(valid(`${CAR}/endpoint-retrieval-response.schema.json`, endpoints)).toEqual([]);
    expect(endpoints.endpoints[0]).toMatchObject({ uri: (example().mcpEndpoints as { uri: string }[])[0]!.uri, transport: "streamable-http" });
  });

  it("6. expose its registry discovery interface through MCP", async () => {
    const client = await mcp.connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["ca_describe", "ca_discover", "ca_endpoints", "ca_list_domains"]);
    // Each tool says which logical CAR operation it is, and the registry lists them.
    const info = await request(app).get("/v1/registry");
    expect(info.body.operations.map((o: { operation: string }) => o.operation).sort()).toEqual(["ca.describe", "ca.discover", "ca.endpoints", "ca.list_domains"].sort());
  });

  it("7. preserve the distinction between Context Authority identity and endpoint identity", async () => {
    // Two authorities served by one endpoint stay two authorities, each telling how it is selected there.
    const shared = "https://gateway.acme.example/mcp";
    for (const id of [ID, "urn:car:acme.example:platform-security"]) {
      const entry = exampleAuthorities().find((e) => e.cad.authorityId === id)!;
      const endpoint = { ...entry.cad.mcpEndpoints[0]!, endpointId: "gateway", uri: shared, authoritySelector: { parameter: "X-Context-Authority", location: "header" as const } };
      await container.services.seed.importAuthority(seedContext, { ...entry, cad: { ...entry.cad, mcpEndpoints: [endpoint] } });
    }
    const client = await mcp.connect({ role: "reader" });
    for (const id of [ID, "urn:car:acme.example:platform-security"]) {
      const answer = toolJson<{ authorityId: string; endpoints: { uri: string; authoritySelector?: unknown }[] }>(await client.callTool({ name: "ca_endpoints", arguments: { authorityId: id } }));
      expect(answer.authorityId).toBe(id);
      expect(answer.endpoints[0]).toMatchObject({ uri: shared, authoritySelector: { parameter: "X-Context-Authority" } });
    }
  });

  it("8. preserve the distinction between declared and independently verified information", async () => {
    await db.verification.deleteMany();
    const declaredOnly = await request(app).get(`/v1/authorities/${enc(ID)}`).set(AS, reader);
    expect(declaredOnly.body.cad.verification ?? { state: "not-verified" }).toMatchObject({ state: "not-verified" });
    expect(declaredOnly.body.cad.publisher).toBeDefined();
    await request(app).post(`/v1/authorities/${enc(ID)}/verifications`).set(AS, reviewer).send({ claim: "publisher-identity", basis: "Checked the office." });
    const verified = await request(app).get(`/v1/authorities/${enc(ID)}`).set(AS, reader);
    // Only the claim checked is verified; what the publisher declared is unchanged and apart from it.
    expect(verified.body.cad.verification).toMatchObject({ state: "verified", verifiedClaims: ["publisher-identity"] });
    expect(verified.body.cad.publisher).toEqual(declaredOnly.body.cad.publisher);
    expect(verified.body.verifications).toMatchObject([{ claim: "publisher-identity", basis: "Checked the office." }]);
  });

  it("9. apply applicable registration and security requirements", async () => {
    // Registration needs sign-in, the publisher role, and a namespace the publisher may use whose control is proved.
    expect((await request(app).post("/v1/registrations").send({ operation: "register", cad: fullCad() })).status).toBe(401);
    expect((await request(app).post("/v1/registrations").set(AS, reader).send({ operation: "register", cad: fullCad() })).status).toBe(403);
    expect((await request(app).post("/v1/registrations").set(AS, as({ role: "publisher", namespaces: ["globex.example"] })).send({ operation: "register", cad: fullCad() })).status).toBe(403);
    await db.namespace.update({ where: { name: "acme.example" }, data: { state: "pending" } });
    const unproved = await request(app).post("/v1/registrations").set(AS, publisher).send({ operation: "register", cad: fullCad() });
    expect(unproved.body).toMatchObject({ result: "rejected", validationErrors: [expect.objectContaining({ code: "namespace" })] });
    // And a CAD that does not match the specification's schema is refused.
    const { name: _name, ...nameless } = fullCad();
    expect((await request(app).post("/v1/registrations").set(AS, publisher).send({ operation: "register", cad: nameless })).status).toBe(400);
  });

  it("10. identify registration lifecycle status", async () => {
    const etag = (await request(app).get(`/v1/authorities/${enc(ID)}`).set(AS, reader)).headers.etag as string;
    await request(app).put(`/v1/authorities/${enc(ID)}/status`).set(AS, publisher).set("If-Match", etag).send({ registration: "deprecated", operation: "available", statusDescription: "Moving on." });
    const client = await mcp.connect({ role: "reader" });
    const found = toolJson<{ results: { authorityId: string; cad: { status: { registration: string } } }[] }>(await client.callTool({ name: "ca_discover", arguments: { authorityIds: [ID] } }));
    expect(found.results[0]?.cad.status).toMatchObject({ registration: "deprecated", statusDescription: "Moving on." });
    // A withdrawn authority is never presented as active: it is returned only when asked for, marked withdrawn.
    const ask = (registrationStatuses?: string[]) =>
      client.callTool({ name: "ca_discover", arguments: { domains: ["urn:car:domain:architecture"], ...(registrationStatuses ? { registrationStatuses } : {}) } });
    const byDefault = toolJson<{ results: { cad: { status: { registration: string } } }[] }>(await ask());
    expect(byDefault.results.map((r) => r.cad.status.registration)).not.toContain("withdrawn");
    const withdrawn = toolJson<{ results: { cad: { status: { registration: string } } }[] }>(await ask(["withdrawn"]));
    expect(withdrawn.results.length).toBeGreaterThan(0);
    for (const result of withdrawn.results) expect(result.cad.status.registration).toBe("withdrawn");
  });

  it("11. support retrieval of complete Context Authority Descriptions", async () => {
    await registerAndApprove();
    const client = await mcp.connect({ role: "reader" });
    const described = toolJson<{ cad: Record<string, unknown> }>(await client.callTool({ name: "ca_describe", arguments: { authorityId: NEW_ID } }));
    // Everything the publisher declared comes back, with the fields the registry writes.
    const { version: _v, status: _s, ...declared } = fullCad();
    expect(described.cad).toMatchObject(declared);
    expect(described.cad).toMatchObject({ version: "1", status: { registration: "active" } });
    const rest = await request(app).get(`/v1/authorities/${enc(NEW_ID)}`).set(AS, reader);
    expect(rest.body.cad).toEqual(described.cad);
  });

  it("12. preserve the provenance of aggregated registrations and indexed semantic metadata", async () => {
    const info = await request(app).get("/v1/registry");
    const client = await mcp.connect({ role: "reader" });
    const found = toolJson<{ results: { sourceRegistry: string; retrievedAt: string; cad: { extensions?: Record<string, unknown> } }[] }>(
      await client.callTool({ name: "ca_discover", arguments: { authorityIds: [ID] } }),
    );
    // Where each answer came from, and when, so a registry that aggregates can pass it on unchanged.
    expect(found.results[0]).toMatchObject({ sourceRegistry: info.body.registryId });
    expect(Date.parse(found.results[0]!.retrievedAt)).not.toBeNaN();
    // The definition index stays the publisher's, as published, under its own extension with each definition's version.
    const index = (example().extensions as Record<string, unknown>)["car:definitionIndex"];
    expect(found.results[0]!.cad.extensions?.["car:definitionIndex"]).toEqual(index);
  });
});
