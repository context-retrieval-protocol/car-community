import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { testDb } from "../support/database.js";
import { McpTestServer } from "../support/mcp-client.js";
import { AS, as, exampleAuthorities, expectContract, resetRegistry, seedExamples, StubEndpointProbe, testApp, testContainer } from "../support/test-app.js";

/**
 * The name part of an authority identifier takes letters of either case, digits, hyphens and underscores, so a CA
 * Provider can name authorities after its organizations' ids (urn:car:<provider domain>:<organization id>-<name>).
 * Everything else about the form stays: the urn:car scheme, a lower-case domain name, 1 to 64 characters, not ending
 * with a hyphen (a leading hyphen is allowed: an organization id can begin with one). Identifiers and prefixes are compared exactly.
 */
const db = testDb();
const probe = new StubEndpointProbe();
const container = testContainer(db, { endpointProbe: probe });
const app = testApp(container);
const mcp = new McpTestServer(app);

const ORG = "7dfF8O6mC0Sy4-tmOzjyx";
const ID = `urn:car:rkito.com:${ORG}-steering`;
const PREFIX = `urn:car:rkito.com:${ORG}-`;
const publisher = as({ role: "publisher", subject: "kc|pat", namespaces: ["rkito.com"] });
const reviewer = as({ role: "reviewer", subject: "kc|rev" });
const reader = as({ role: "reader" });
const REGISTRY_WRITTEN = { version: "1", status: { registration: "active", operation: "available" }, updatedAt: "2026-01-01T00:00:00Z" };

let endpointCount = 0;
/** A full CAD under rkito.com, with an endpoint no other authority lists. */
function cadFor(authorityId: string): Record<string, unknown> {
  const base = structuredClone(exampleAuthorities().find((e) => e.cad.authorityId === "urn:car:acme.example:architecture")!.cad) as Record<string, unknown>;
  endpointCount += 1;
  return {
    ...base,
    authorityId,
    name: "Steering",
    domains: [{ id: "urn:car:domain:data", name: "Data", description: "Data governance, ownership and quality" }],
    mcpEndpoints: [{ ...(base.mcpEndpoints as Record<string, unknown>[])[0], uri: `https://mcp${endpointCount}.rkito.com/mcp` }],
    ...REGISTRY_WRITTEN,
  };
}

const register = (authorityId: string, caller = publisher) =>
  request(app).post("/v1/registrations").set(AS, caller).send({ operation: "register", cad: cadFor(authorityId) });
const createDraft = (authorityId: string, caller = publisher) =>
  request(app).post("/v1/drafts").set(AS, caller).send({ cad: cadFor(authorityId), visibility: { level: "public" } });

beforeAll(() => mcp.start());
beforeEach(async () => {
  await resetRegistry(db, { anonymousDiscovery: true });
  await seedExamples(container);
  await db.namespace.create({ data: { name: "rkito.com", state: "verified", verifiedAt: new Date(), challengeName: "_car.rkito.com", challengeValue: "car-verify=abcdefghijklmnop" } });
});
afterAll(async () => {
  await mcp.stop();
  await container.close();
});

describe("Authority identifiers: the name part (REST registration)", () => {
  it.each([
    ["an organization id with upper case and a hyphen", ID],
    ["upper case only", "urn:car:rkito.com:STEERING"],
    ["underscores, also at either end", "urn:car:rkito.com:_o_42_steering_"],
    ["one character", "urn:car:rkito.com:Q"],
    ["a leading hyphen (an organization id beginning with -)", "urn:car:rkito.com:-tmOzjyx7dfF8O6mC0Sy4-steering"],
    ["64 characters", `urn:car:rkito.com:A${"b".repeat(62)}Z`],
  ])("accepts %s", async (_label, authorityId) => {
    const res = await register(authorityId);
    expectContract(res, "submitRegistration", 202);
    expect(res.body).toMatchObject({ authorityId, result: "pending-review" });
  });

  it.each([
    ["a dot in the name", "urn:car:rkito.com:steering.v2"],
    ["a tilde in the name", "urn:car:rkito.com:steering~2"],
    ["a colon in the name", "urn:car:rkito.com:org:steering"],
    ["a plus in the name", "urn:car:rkito.com:steering+2"],
    ["a hyphen alone", "urn:car:rkito.com:-"],
    ["a trailing hyphen", "urn:car:rkito.com:steering-"],
    ["an empty name", "urn:car:rkito.com:"],
    ["65 characters", `urn:car:rkito.com:A${"b".repeat(63)}Z`],
    ["another scheme", `urn:cad:rkito.com:${ORG}-steering`],
    ["an upper-case scheme", `URN:CAR:rkito.com:${ORG}-steering`],
    ["an upper-case namespace", `urn:car:Rkito.com:${ORG}-steering`],
  ])("refuses %s, as an identifier that does not have the form", async (_label, authorityId) => {
    const res = await register(authorityId);
    expectContract(res, "submitRegistration", 400);
    expect(res.body).toMatchObject({ code: "identifier-required", errors: [{ check: "identifier", passed: false, path: "/body/cad/authorityId" }] });
    expect(await db.draft.count({ where: { authorityId } })).toBe(0);
  });

  it.each([
    ["a space in the name", "urn:car:rkito.com:7dfF8O6mC0Sy4 tmOzjyx-steering"],
    ["a non-ASCII letter", "urn:car:rkito.com:st\u00e9ering"],
  ])("refuses %s already as no URI, before the identifier rule", async (_label, authorityId) => {
    const res = await register(authorityId);
    expectContract(res, "submitRegistration", 400);
    expect(res.body).toMatchObject({ code: "invalid-request", errors: [{ check: "schema", passed: false, path: "/body/cad/authorityId" }] });
    expect(await db.draft.count({ where: { authorityId } })).toBe(0);
  });

  it("keeps two identifiers that differ only in case apart: no case folding", async () => {
    expect((await register(ID)).status).toBe(202);
    const lower = ID.toLowerCase();
    const res = await register(lower);
    expectContract(res, "submitRegistration", 202);
    expect(res.body.authorityId).toBe(lower);
    const drafts = await db.draft.findMany({ where: { authorityId: { in: [ID, lower] } } });
    expect(drafts.map((d) => d.authorityId).sort()).toEqual([ID, lower].sort());
  });

  it("publishes the identifier as given and reads it back over REST and MCP", async () => {
    const registered = await register(ID);
    expect(registered.status).toBe(202);
    const [draft] = await db.draft.findMany({ where: { authorityId: ID } });
    const etag = (await request(app).get(`/v1/drafts/${draft!.id}`).set(AS, reviewer)).headers.etag as string;
    const approved = await request(app).post(`/v1/drafts/${draft!.id}/approve`).set(AS, reviewer).set("If-Match", etag).send({});
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);

    const rest = await request(app).get(`/v1/authorities/${encodeURIComponent(ID)}`).set(AS, reader);
    expectContract(rest, "getAuthority", 200);
    expect(rest.body.cad.authorityId).toBe(ID);
    expect((await request(app).get(`/v1/authorities/${encodeURIComponent(ID.toLowerCase())}`).set(AS, reader)).status).toBe(404);

    const client = await mcp.connect({ role: "reader" });
    const described = await client.callTool({ name: "ca_describe", arguments: { authorityId: ID } });
    expect(described.isError).toBeFalsy();
    expect((described.structuredContent as { cad: { authorityId: string } }).cad.authorityId).toBe(ID);
    const endpoints = await client.callTool({ name: "ca_endpoints", arguments: { authorityId: ID } });
    expect((endpoints.structuredContent as { authorityId: string }).authorityId).toBe(ID);
    const found = await client.callTool({ name: "ca_discover", arguments: { authorityIds: [ID] } });
    expect((found.structuredContent as { results: { authorityId: string }[] }).results.map((a) => a.authorityId)).toEqual([ID]);
    await client.close();
  });
});

describe("Authority identifiers: a provider's prefix (CAR 9.4)", () => {
  const provider = as({ role: "publisher", subject: "client:provider", namespaces: ["rkito.com"], namedOnly: { "rkito.com": [] }, prefixes: { "rkito.com": [PREFIX] } });

  it("lets a caller limited to a mixed-case prefix publish the names that begin with it, exactly", async () => {
    const created = await createDraft(ID, provider);
    expectContract(created, "createDraft", 201);
    expect(created.body.authorityId).toBe(ID);
    expect((await createDraft(`${PREFIX}Architecture_2`, provider)).status).toBe(201);
    // The same organization id in lower case is another prefix.
    expect((await createDraft(ID.toLowerCase(), provider)).body).toMatchObject({ status: 403, code: "authority-not-allowed" });
    expect((await createDraft(`urn:car:rkito.com:${ORG.toUpperCase()}-steering`, provider)).body).toMatchObject({ status: 403, code: "authority-not-allowed" });
  });

  it("still refuses a name within the prefix that breaks the grammar", async () => {
    const res = await register(`${PREFIX}steering.v2`, provider);
    expectContract(res, "submitRegistration", 400);
    expect(res.body).toMatchObject({ code: "identifier-required" });
    expect((await createDraft(`${PREFIX}steering.v2`, provider)).body).toMatchObject({ status: 400, code: "identifier-required" });
  });
});
