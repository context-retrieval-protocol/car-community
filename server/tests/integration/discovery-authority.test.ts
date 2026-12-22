import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testDb } from "../support/database.js";
import { AS, as, exampleAuthorities, expectContract, resetRegistry, seedContext, seedExamples, testApp, testContainer } from "../support/test-app.js";

const db = testDb();
const container = testContainer(db);
const app = testApp(container);
const path = (id: string) => `/v1/authorities/${encodeURIComponent(id)}`;
const ARCHITECTURE = "urn:car:acme.example:architecture";

beforeAll(async () => {
  await resetRegistry(db, { anonymousDiscovery: true });
  await seedExamples(container);
  // A second version of the architecture authority, so there is history to read.
  const entry = exampleAuthorities().find((e) => e.cad.authorityId === ARCHITECTURE)!;
  await container.services.seed.importAuthority(seedContext, { ...entry, cad: { ...entry.cad, description: "Architecture decisions and principles, revised." } });
});
afterAll(() => container.close());

describe("GET /v1/authorities/{authorityId} (getAuthority)", () => {
  it("returns the full current CAD with the fields only the registry writes (F5)", async () => {
    const res = await request(app).get(path(ARCHITECTURE));
    expectContract(res, "getAuthority", 200);
    expect(res.body).toMatchObject({
      authorityId: ARCHITECTURE,
      version: "2",
      description: "Architecture decisions and principles, revised.",
      status: { registration: "active", operation: "available" },
      origin: { type: "direct", registry: "localhost" },
      verification: [],
    });
    expect(res.headers.etag).toMatch(/^"2\.\d+"$/);
    expect(res.body.visibility).toBeUndefined();
  });

  it("returns an earlier version unchanged (F14)", async () => {
    const res = await request(app).get(path(ARCHITECTURE)).query({ version: "1" });
    expectContract(res, "getAuthority", 200);
    expect(res.body.version).toBe("1");
    expect(res.body.description).toBe(exampleAuthorities().find((e) => e.cad.authorityId === ARCHITECTURE)!.cad.description);
  });

  it("answers 404 for a version never published and 400 for one that is not a number", async () => {
    expectContract(await request(app).get(path(ARCHITECTURE)).query({ version: "3" }), "getAuthority", 404);
    const bad = await request(app).get(path(ARCHITECTURE)).query({ version: "latest" });
    expect(bad.status).toBe(400);
  });

  it("never substitutes another authority: an unknown identifier is not found (F5)", async () => {
    expectContract(await request(app).get(path("urn:car:acme.example:architectur")), "getAuthority", 404);
  });

  it("answers hidden authorities exactly as missing ones (F17)", async () => {
    const hidden = await request(app).get(path("urn:car:globex.example:payments")).set(AS, as({ role: "reader" }));
    const missing = await request(app).get(path("urn:car:globex.example:nothing")).set(AS, as({ role: "reader" }));
    expectContract(hidden, "getAuthority", 404);
    expect(hidden.body).toEqual(missing.body);
    const member = await request(app).get(path("urn:car:globex.example:payments")).set(AS, as({ role: "reader", groups: ["payments-engineering"] }));
    expectContract(member, "getAuthority", 200);
    expectContract(await request(app).get(path("urn:car:acme.example:platform-security")), "getAuthority", 404);
  });

  it("shows the visibility setting only to the authority's publishers, reviewers and administrators", async () => {
    const reviewer = await request(app).get(path("urn:car:globex.example:payments")).set(AS, as({ role: "reviewer" }));
    expect(reviewer.body.visibility).toEqual({ level: "groups", groups: ["payments-engineering"] });
    const publisher = await request(app).get(path("urn:car:acme.example:platform-security")).set(AS, as({ role: "publisher", namespaces: ["acme.example"] }));
    expect(publisher.body.visibility).toEqual({ level: "signed-in" });
  });

  it("keeps a withdrawn authority's record but removes its endpoints", async () => {
    const res = await request(app).get(path("urn:car:initech.example:legacy-integration"));
    expectContract(res, "getAuthority", 200);
    expect(res.body.status).toEqual({ registration: "withdrawn", operation: "unavailable", reason: "The systems it described were retired." });
    expect(res.body.mcpEndpoints).toEqual([]);
  });

  it("shows declared and verified information apart: only recorded claims appear under verification (F20)", async () => {
    const authority = await db.authority.findUniqueOrThrow({ where: { authorityId: ARCHITECTURE } });
    await db.verification.create({
      data: { authorityRef: authority.id, claim: "endpoint_control", basis: "Answered a challenge at the endpoint.", verifiedBy: "registry.test", cadVersion: 2 },
    });
    try {
      const res = await request(app).get(path(ARCHITECTURE));
      expectContract(res, "getAuthority", 200);
      expect(res.body.verification).toEqual([
        expect.objectContaining({ claim: "endpoint-control", basis: "Answered a challenge at the endpoint.", verifiedBy: "registry.test", cadVersion: "2" }),
      ]);
      const old = await request(app).get(path(ARCHITECTURE)).query({ version: "1" });
      expect(old.body.verification).toEqual([]);
    } finally {
      await db.verification.deleteMany();
    }
  });
});

describe("GET /v1/authorities/{authorityId}/versions (listVersions)", () => {
  it("lists published versions, newest first, with what changed (F14)", async () => {
    const res = await request(app).get(`${path(ARCHITECTURE)}/versions`);
    expectContract(res, "listVersions", 200);
    expect(res.body).toMatchObject({ completeness: "complete", total: 2 });
    expect(res.body.items).toEqual([
      expect.objectContaining({ version: "2", publishedBy: "system:seed", changedFields: ["description"] }),
      expect.objectContaining({ version: "1", publishedBy: "system:seed", changedFields: [] }),
    ]);
  });

  it("pages versions with a cursor", async () => {
    const first = await request(app).get(`${path(ARCHITECTURE)}/versions`).query({ limit: 1 });
    expectContract(first, "listVersions", 200);
    expect(first.body).toMatchObject({ completeness: "partial", items: [{ version: "2" }] });
    const second = await request(app).get(`${path(ARCHITECTURE)}/versions`).query({ limit: 1, cursor: first.body.nextCursor });
    expect(second.body).toMatchObject({ completeness: "complete", items: [{ version: "1" }] });
  });

  it("answers 404 for hidden authorities", async () => {
    expectContract(await request(app).get(`${path("urn:car:globex.example:payments")}/versions`), "listVersions", 404);
  });
});

describe("GET /v1/authorities/{authorityId}/endpoints (getEndpoints)", () => {
  it("returns transport, versions, sign-in needs and the selector of a shared endpoint (F6)", async () => {
    const res = await request(app).get(`${path("urn:car:globex.example:data-governance")}/endpoints`);
    expectContract(res, "getEndpoints", 200);
    expect(res.body).toMatchObject({
      authorityId: "urn:car:globex.example:data-governance",
      cadVersion: "1",
      status: { registration: "active", operation: "unavailable" },
      checks: [],
    });
    expect(res.body.endpoints[0]).toMatchObject({
      transport: "streamable-http",
      authentication: { type: "oauth2" },
      selector: { type: "header", name: "X-Context-Authority", value: "data-governance" },
    });
  });

  it("includes the latest check of each current endpoint, and never one of an endpoint since removed", async () => {
    const authority = await db.authority.findUniqueOrThrow({ where: { authorityId: ARCHITECTURE } });
    const checkedAt = new Date("2026-12-21T10:00:00.000Z");
    await db.endpointCheck.createMany({
      data: [
        { authorityRef: authority.id, endpointId: "primary", result: "reachable", checkedAt },
        { authorityRef: authority.id, endpointId: "removed", result: "unreachable", checkedAt },
      ],
    });
    try {
      const res = await request(app).get(`${path(ARCHITECTURE)}/endpoints`);
      expectContract(res, "getEndpoints", 200);
      expect(res.body.checks).toEqual([{ endpointId: "primary", result: "reachable", checkedAt: checkedAt.toISOString() }]);
    } finally {
      await db.endpointCheck.deleteMany();
    }
  });

  it("returns no endpoints for a withdrawn authority", async () => {
    const res = await request(app).get(`${path("urn:car:initech.example:legacy-integration")}/endpoints`);
    expectContract(res, "getEndpoints", 200);
    expect(res.body.endpoints).toEqual([]);
  });
});
