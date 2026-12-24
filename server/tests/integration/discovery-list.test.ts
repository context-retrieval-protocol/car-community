import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Contracts } from "../../src/lib/contracts.js";
import { Cursor } from "../../src/lib/cursor.js";
import { testDb } from "../support/database.js";
import { AS, as, expectContract, resetRegistry, seedExamples, testApp, testContainer } from "../support/test-app.js";

const db = testDb();
const container = testContainer(db);
const app = testApp(container);
const reader = as({ role: "reader" });

const names = (body: { results: { cad: { name: string } }[] }) => body.results.map((r) => r.cad.name);
const domain = (name: string) => `urn:car:domain:${name}`;

beforeAll(async () => {
  await resetRegistry(db, { anonymousDiscovery: true });
  await seedExamples(container);
});
afterAll(() => container.close());

describe("GET /v1/authorities (listAuthorities)", () => {
  it("lists active and deprecated authorities visible to anyone, by name, saying there is no more (F2, F3, F4)", async () => {
    const res = await request(app).get("/v1/authorities");
    expectContract(res, "listAuthorities", 200);
    expect(names(res.body)).toEqual(["Data Governance Authority", "Enterprise Architecture Authority", "Security Policy Authority"]);
    expect(res.body).toMatchObject({ page: { pageSize: 25, hasMore: false }, total: 3 });
    expect(res.body.page.nextCursor).toBeUndefined();
  });

  it("returns withdrawn authorities only when asked (F2)", async () => {
    const withdrawn = await request(app).get("/v1/authorities?registration=withdrawn");
    expectContract(withdrawn, "listAuthorities", 200);
    expect(names(withdrawn.body)).toEqual(["Legacy Integration Authority"]);
    const both = await request(app).get("/v1/authorities?registration=active&registration=withdrawn");
    expect(names(both.body)).toEqual(["Data Governance Authority", "Enterprise Architecture Authority", "Legacy Integration Authority"]);
  });

  it("shows signed-in callers what is limited to signed-in callers, and groups what is limited to them (F17)", async () => {
    const signedIn = await request(app).get("/v1/authorities").set(AS, reader);
    expect(names(signedIn.body)).toEqual([
      "Data Governance Authority",
      "Enterprise Architecture Authority",
      "Platform Security Authority",
      "Security Policy Authority",
    ]);
    const group = await request(app).get("/v1/authorities").set(AS, as({ role: "reader", groups: ["payments-engineering"] }));
    expect(names(group.body)).toContain("Payments Rules Authority");
    const reviewer = await request(app).get("/v1/authorities").set(AS, as({ role: "reviewer" }));
    expect(reviewer.body.total).toBe(5);
  });

  it("lets publishers see every authority in their namespaces", async () => {
    const globex = await request(app).get("/v1/authorities").set(AS, as({ role: "publisher", namespaces: ["globex.example"] }));
    expect(names(globex.body)).toContain("Payments Rules Authority");
    const acme = await request(app).get("/v1/authorities").set(AS, as({ role: "publisher", namespaces: ["acme.example"] }));
    expect(names(acme.body)).not.toContain("Payments Rules Authority");
  });

  it("searches text in name, description, scope and the definition index extension", async () => {
    const res = await request(app).get("/v1/authorities").query({ q: "decision" });
    expectContract(res, "listAuthorities", 200);
    expect(names(res.body)).toEqual(["Enterprise Architecture Authority"]);
    // "Supersedes" is only in the car:definitionIndex extension.
    const indexed = await request(app).get("/v1/authorities").query({ q: "supersedes" });
    expect(names(indexed.body)).toEqual(["Enterprise Architecture Authority"]);
  });

  it("finds nothing for text no authority contains, and says the empty result is complete", async () => {
    const res = await request(app).get("/v1/authorities").query({ q: "spaceship" });
    expectContract(res, "listAuthorities", 200);
    expect(res.body).toEqual({ results: [], page: { pageSize: 25, hasMore: false }, total: 0 });
  });

  it.each([
    ["domain", { domain: domain("security") }, ["Security Policy Authority"]],
    ["any of two domains", { domain: [domain("security"), domain("data")] }, ["Data Governance Authority", "Security Policy Authority"]],
    ["identifier", { authorityId: "urn:car:acme.example:architecture" }, ["Enterprise Architecture Authority"]],
    ["resource type", { resourceType: "urn:car:acme.example:security:acme.security-policy" }, ["Security Policy Authority"]],
    ["relationship type", { relationshipType: "urn:car:acme.example:architecture:acme.supersedes" }, ["Enterprise Architecture Authority"]],
    ["supported capability", { capability: "urn:crp:capability:context-graph" }, ["Data Governance Authority", "Enterprise Architecture Authority"]],
    ["capability declared unsupported", { capability: "urn:crp:capability:context-intent" }, ["Enterprise Architecture Authority"]],
    ["two criteria, both required", { domain: domain("architecture"), capability: "urn:crp:capability:context-lenses" }, ["Enterprise Architecture Authority"]],
    ["verification state", { verification: "not-verified" }, ["Data Governance Authority", "Enterprise Architecture Authority", "Security Policy Authority"]],
    ["a verification state never recorded", { verification: "rejected" }, []],
    ["MCP version", { mcpVersion: "2025-11-25" }, ["Data Governance Authority", "Enterprise Architecture Authority", "Security Policy Authority"]],
    ["CRP version", { crpVersion: "0.1" }, ["Data Governance Authority", "Enterprise Architecture Authority", "Security Policy Authority"]],
    ["CRP version not offered", { crpVersion: "9.9" }, []],
    ["availability", { operation: "unavailable" }, ["Data Governance Authority"]],
    ["registration state", { registration: "deprecated" }, ["Security Policy Authority"]],
    ["namespace (REST only)", { namespace: "globex.example" }, ["Data Governance Authority"]],
    ["definition category", { definitionCategory: "capability" }, ["Enterprise Architecture Authority"]],
  ])("filters by %s (F1)", async (_name, query, expected) => {
    const res = await request(app).get("/v1/authorities").query(query);
    expectContract(res, "listAuthorities", 200);
    expect(names(res.body)).toEqual(expected);
  });

  it("combines filters with visibility: a signed-in reader finds the signed-in authority by domain", async () => {
    const res = await request(app).get("/v1/authorities").query({ domain: domain("security"), definitionCategory: "relationship-type" }).set(AS, reader);
    expect(names(res.body)).toEqual(["Platform Security Authority"]);
  });

  it("filters by verified claim, counting only claims in force (F1, F19)", async () => {
    const architecture = await db.authority.findUniqueOrThrow({ where: { authorityId: "urn:car:acme.example:architecture" } });
    const security = await db.authority.findUniqueOrThrow({ where: { authorityId: "urn:car:acme.example:security" } });
    await db.verification.createMany({
      data: [
        { authorityRef: architecture.id, claim: "publisher_identity", basis: "Checked the company register.", verifiedBy: "registry.test", cadVersion: 1 },
        { authorityRef: security.id, claim: "publisher_identity", basis: "Revoked.", verifiedBy: "registry.test", cadVersion: 1, revokedAt: new Date(), revokedBy: "x" },
        { authorityRef: security.id, claim: "endpoint_control", basis: "Expired.", verifiedBy: "registry.test", cadVersion: 1, expiresAt: new Date(Date.now() - 1000) },
      ],
    });
    try {
      const res = await request(app).get("/v1/authorities").query({ verifiedClaim: "publisher-identity" });
      expectContract(res, "listAuthorities", 200);
      expect(names(res.body)).toEqual(["Enterprise Architecture Authority"]);
      expect(res.body.results[0].cad.verification).toMatchObject({ state: "verified", verifiedClaims: ["publisher-identity"], verifierId: "registry.test" });
      const none = await request(app).get("/v1/authorities").query({ verifiedClaim: "endpoint-control" });
      expect(none.body.results).toEqual([]);
      const verified = await request(app).get("/v1/authorities").query({ verification: "verified" });
      expect(names(verified.body)).toEqual(["Enterprise Architecture Authority"]);
    } finally {
      await db.verification.deleteMany();
    }
  });

  it("returns each match as its complete CAD, naming this registry as the source (CAR 13.9.2)", async () => {
    const res = await request(app).get("/v1/authorities").query({ authorityId: "urn:car:acme.example:architecture" });
    expect(res.body.results[0]).toMatchObject({ authorityId: "urn:car:acme.example:architecture", representation: "complete", sourceRegistry: "https://registry.test" });
    expect(Date.parse(res.body.results[0].retrievedAt)).not.toBeNaN();
    expect(res.body.results[0].cad).toMatchObject({ version: "1", status: { registration: "active", operation: "available" } });
  });

  it.each(["name", "-updatedAt"])("pages with a cursor, sorted by %s, until complete (F4)", async (sort) => {
    const all = await request(app).get("/v1/authorities").query({ sort, registration: ["active", "deprecated", "withdrawn"] }).set(AS, as({ role: "reviewer" }));
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 10; page++) {
      const res = await request(app)
        .get("/v1/authorities")
        .query({ sort, limit: 2, registration: ["active", "deprecated", "withdrawn"], ...(cursor ? { cursor } : {}) })
        .set(AS, as({ role: "reviewer" }));
      expectContract(res, "listAuthorities", 200);
      seen.push(...names(res.body));
      expect(res.body.total).toBe(6);
      expect(res.body.page.pageSize).toBe(2);
      if (!res.body.page.hasMore) {
        expect(res.body.page.nextCursor).toBeUndefined();
        break;
      }
      expect(res.body.page.nextCursor).toEqual(expect.any(String));
      cursor = res.body.page.nextCursor;
    }
    expect(seen).toEqual(names(all.body));
    expect(seen).toHaveLength(6);
  });

  it("orders by last change, newest first, when asked", async () => {
    await db.authority.update({ where: { authorityId: "urn:car:acme.example:security" }, data: { updatedAt: new Date(Date.now() + 60_000) } });
    const res = await request(app).get("/v1/authorities").query({ sort: "-updatedAt" });
    expect(names(res.body)[0]).toBe("Security Policy Authority");
  });

  it("refuses a cursor from a different query", async () => {
    const first = await request(app).get("/v1/authorities").query({ limit: 1 });
    const res = await request(app).get("/v1/authorities").query({ limit: 1, domain: domain("data"), cursor: first.body.page.nextCursor });
    expectContract(res, "listAuthorities", 400);
    expect(res.body.code).toBe("invalid-cursor");
  });

  it("refuses criteria the specification would refuse: identifiers that are not URIs", async () => {
    const res = await request(app).get("/v1/authorities").query({ domain: "security" });
    expectContract(res, "listAuthorities", 400);
    expect(res.body).toMatchObject({ carCode: "invalid-request", errors: [{ path: "/query/domain/0" }] });
  });

  it("takes page sizes up to the specification's 200, and no more", async () => {
    expect((await request(app).get("/v1/authorities").query({ limit: 200 })).status).toBe(200);
    expect((await request(app).get("/v1/authorities").query({ limit: 201 })).status).toBe(400);
  });

  it("refuses a forged cursor", async () => {
    const res = await request(app).get("/v1/authorities").query({ cursor: Cursor.encode("other", ["x", "y"]) });
    expect(res.status).toBe(400);
  });

  it("answers anonymous callers 401 while anonymous discovery is off", async () => {
    await db.settings.update({ where: { id: 1 }, data: { anonymousDiscovery: false } });
    const fresh = testContainer(db);
    try {
      const res = await request(testApp(fresh)).get("/v1/authorities");
      // The contract declares no 401 for listAuthorities; the body is still a Problem.
      expect(res.status).toBe(401);
      expect(Contracts.instance().schemaValidator("Problem")(res.body).ok).toBe(true);
      const signedIn = await request(testApp(fresh)).get("/v1/authorities").set(AS, reader);
      expect(signedIn.status).toBe(200);
    } finally {
      await db.settings.update({ where: { id: 1 }, data: { anonymousDiscovery: true } });
      await fresh.close();
    }
  });
});
