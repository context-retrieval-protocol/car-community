import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { testDb } from "../support/database.js";
import { AS, as, exampleAuthorities, expectContract, resetRegistry, seedExamples, StubEndpointProbe, testApp, testContainer } from "../support/test-app.js";

const db = testDb();
const probe = new StubEndpointProbe();
const container = testContainer(db, { endpointProbe: probe });
const app = testApp(container);

const NEW_ID = "urn:car:acme.example:records-retention";
const EXISTING_ID = "urn:car:acme.example:architecture";
const publisher = as({ role: "publisher", subject: "kc|pat", namespaces: ["acme.example"] });
const reviewer = as({ role: "reviewer", subject: "kc|rev" });

/** The fields the specification's CAD requires and only the registry writes (decision 18). */
const REGISTRY_WRITTEN = { version: "7", status: { registration: "active", operation: "available" }, updatedAt: "2026-01-01T00:00:00Z" };

const declared = (id: string) => structuredClone(exampleAuthorities().find((e) => e.cad.authorityId === id)!.cad) as Record<string, unknown>;

/** A full CAD, as the specification's registration request carries it. */
function fullCad(over: Record<string, unknown> = {}): Record<string, unknown> {
  const base = declared(EXISTING_ID);
  return {
    ...base,
    authorityId: NEW_ID,
    name: "Records Retention Authority",
    domains: [{ id: "urn:car:domain:data", name: "Data", description: "Data governance, ownership and quality" }],
    mcpEndpoints: [{ ...(base.mcpEndpoints as Record<string, unknown>[])[0], uri: "https://records.acme.example/mcp" }],
    ...REGISTRY_WRITTEN,
    ...over,
  };
}

const register = (body: Record<string, unknown>, caller = publisher, to = app) => request(to).post("/v1/registrations").set(AS, caller).send(body);
const openDrafts = () => db.draft.findMany({ where: { authorityId: { in: [NEW_ID, EXISTING_ID] }, state: { not: "published" } } });

beforeEach(async () => {
  await resetRegistry(db, { anonymousDiscovery: true });
  await seedExamples(container);
  await db.namespace.updateMany({ where: { name: { in: ["acme.example", "globex.example"] } }, data: { state: "verified", verifiedAt: new Date() } });
  probe.silent.clear();
});
afterAll(() => container.close());

describe("Registration request (CAR 13.9.5)", () => {
  it("registers a new authority for review, as the version it will be published as", async () => {
    const res = await register({ operation: "register", cad: fullCad(), registrationEvidence: ["https://acme.example/evidence/records"] });
    expectContract(res, "submitRegistration", 202);
    expect(res.body).toMatchObject({ authorityId: NEW_ID, result: "pending-review", cadVersion: "1" });
    const [draft] = await openDrafts();
    expect(draft).toMatchObject({ state: "in_review", submittedBy: "kc|pat", registrationEvidence: ["https://acme.example/evidence/records"] });
    const read = await request(app).get(`/v1/drafts/${draft!.id}`).set(AS, reviewer);
    expect(read.body.registrationEvidence).toEqual(["https://acme.example/evidence/records"]);
    expect(res.body.message).toContain(draft!.id);
  });

  it("ignores the fields only the registry writes, and says so (decision 18)", async () => {
    const res = await register({ operation: "register", cad: fullCad() });
    expect(res.body.message).toContain("The registry writes version, status, updatedAt itself, so the values sent were ignored.");
    const [draft] = await openDrafts();
    expect(draft!.cad).not.toHaveProperty("version");
    expect(draft!.cad).not.toHaveProperty("status");
    expect(draft!.cad).not.toHaveProperty("updatedAt");
  });

  it("validates the request against the specification's schema", async () => {
    const { name: _name, ...withoutName } = fullCad();
    expectContract(await register({ operation: "register", cad: withoutName }), "submitRegistration", 400);
    expectContract(await register({ operation: "update", cad: fullCad({ authorityId: EXISTING_ID }) }), "submitRegistration", 400);
    expectContract(await register({ operation: "replace", cad: fullCad() }), "submitRegistration", 400);
  });

  it("rejects a registration that fails a check, listing each failure, and keeps the draft to fix", async () => {
    probe.silent.add("https://records.acme.example/mcp");
    const res = await register({ operation: "register", cad: fullCad() });
    expectContract(res, "submitRegistration", 422);
    expect(res.body).toMatchObject({ result: "rejected", cadVersion: "1", validationErrors: [{ path: "/cad/mcpEndpoints/0/uri", code: "endpoint" }] });
    const drafts = await openDrafts();
    expect(drafts).toMatchObject([{ state: "draft" }]);
    // Sending it again, fixed, works on the same draft.
    probe.silent.clear();
    expectContract(await register({ operation: "register", cad: fullCad() }), "submitRegistration", 202);
    expect((await openDrafts()).map((d) => d.id)).toEqual([drafts[0]!.id]);
  });

  it("refuses to register an identifier already registered", async () => {
    const res = await register({ operation: "register", cad: fullCad({ authorityId: EXISTING_ID }) });
    expectContract(res, "submitRegistration", 409);
    expect(res.body).toMatchObject({ code: "already-registered", carCode: "registration-conflict" });
  });

  it("updates an authority as a whole, naming the version it replaces", async () => {
    const published = declared(EXISTING_ID);
    expect(published).toHaveProperty("documentation");
    const { documentation: _docs, ...withoutDocs } = { ...published, ...REGISTRY_WRITTEN, description: "Revised." } as Record<string, unknown>;
    const res = await register({ operation: "update", cad: withoutDocs, expectedVersion: "1" });
    expectContract(res, "submitRegistration", 202);
    expect(res.body).toMatchObject({ authorityId: EXISTING_ID, result: "pending-review", cadVersion: "2" });
    // The whole CAD is replaced: nothing is merged from the published version.
    const [draft] = await openDrafts();
    expect(draft!.cad).toMatchObject({ description: "Revised." });
    expect(draft!.cad).not.toHaveProperty("documentation");
  });

  it("refuses an update of a version that is no longer current, or of an authority not registered", async () => {
    const stale = await register({ operation: "update", cad: fullCad({ authorityId: EXISTING_ID }), expectedVersion: "2" });
    expectContract(stale, "submitRegistration", 412);
    expect(stale.body.carCode).toBe("version-conflict");
    const missing = await register({ operation: "update", cad: fullCad(), expectedVersion: "1" });
    expectContract(missing, "submitRegistration", 404);
    expect(missing.body.carCode).toBe("authority-not-found");
  });

  it("refuses while a change to the authority is already waiting for review", async () => {
    expect((await register({ operation: "register", cad: fullCad() })).status).toBe(202);
    const res = await register({ operation: "register", cad: fullCad({ description: "Again." }) });
    expectContract(res, "submitRegistration", 409);
    expect(res.body.code).toBe("draft-in-review");
  });

  it("is for publishers under the namespace only (F24)", async () => {
    const globex = as({ role: "publisher", namespaces: ["globex.example"] });
    const res = await register({ operation: "register", cad: fullCad() }, globex);
    expectContract(res, "submitRegistration", 403);
    expect(res.body.carCode).toBe("publisher-unauthorized");
    expectContract(await register({ operation: "register", cad: fullCad() }, as({ role: "reader" })), "submitRegistration", 403);
    expectContract(await request(app).post("/v1/registrations").send({ operation: "register", cad: fullCad() }), "submitRegistration", 401);
  });

  describe("with review off", () => {
    const reviewOff = testContainer(db, { endpointProbe: probe });
    const offApp = testApp(reviewOff);
    afterAll(() => reviewOff.close());
    beforeEach(() => db.settings.update({ where: { id: 1 }, data: { reviewRequired: false } }));

    it("publishes at once, with the version it was published as", async () => {
      const res = await register({ operation: "update", cad: { ...declared(EXISTING_ID), ...REGISTRY_WRITTEN, description: "Revised." }, expectedVersion: "1" }, publisher, offApp);
      expectContract(res, "submitRegistration", 200);
      expect(res.body).toMatchObject({ result: "accepted", cadVersion: "2" });
      const current = await request(offApp).get(`/v1/authorities/${encodeURIComponent(EXISTING_ID)}`);
      expect(current.body.cad).toMatchObject({ version: "2", description: "Revised." });
    });
  });
});
