import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { claimsTouched } from "../../src/services/authorities/claim-fields.js";
import { testDb } from "../support/database.js";
import { AS, as, exampleAuthorities, expectContract, resetRegistry, seedContext, seedExamples, testApp, testContainer } from "../support/test-app.js";

const db = testDb();
const container = testContainer(db);
const app = testApp(container);

const ID = "urn:car:acme.example:architecture";
const reviewer = as({ role: "reviewer", subject: "kc|rev" });
const publisher = as({ role: "publisher", subject: "kc|pat", namespaces: ["acme.example"] });
const enc = encodeURIComponent;

const record = (body: Record<string, unknown>, caller = reviewer, id = ID) => request(app).post(`/v1/authorities/${enc(id)}/verifications`).set(AS, caller).send(body);
const revoke = (verificationId: string, caller = reviewer, id = ID) => request(app).delete(`/v1/authorities/${enc(id)}/verifications/${verificationId}`).set(AS, caller);
const read = async () => (await request(app).get(`/v1/authorities/${enc(ID)}`).set(AS, reviewer)).body;
const verifiedClaims = async () => ((await read()).cad.verification?.verifiedClaims ?? []) as string[];
const example = () => structuredClone(exampleAuthorities().find((e) => e.cad.authorityId === ID)!);

beforeEach(async () => {
  await resetRegistry(db, { anonymousDiscovery: true });
  await seedExamples(container);
  // The examples arrive verified; these tests start from none.
  await db.verification.deleteMany();
});
afterAll(() => container.close());

describe("Recording a verification (F19, CAR 15.2)", () => {
  it("records one claim of the current version, under this registry's name, shown apart from what is declared", async () => {
    const res = await record({ claim: "authority-scope", basis: "Architecture Board mandate, approved 4 May 2026.", expiresAt: "2099-12-21T00:00:00Z" });
    expectContract(res, "recordVerification", 201);
    const { name } = await db.settings.findUniqueOrThrow({ where: { id: 1 } });
    expect(res.body).toMatchObject({ claim: "authority-scope", basis: "Architecture Board mandate, approved 4 May 2026.", verifiedBy: name, cadVersion: "1", expiresAt: "2099-12-21T00:00:00.000Z" });
    expect(res.headers.location).toBe(`/v1/authorities/${enc(ID)}/verifications/${res.body.id}`);
    const description = await read();
    expect(description.cad.verification).toMatchObject({ state: "verified", verifiedClaims: ["authority-scope"], verifierId: name });
    expect(description.verifications).toEqual([res.body]);
    expect(await db.auditEvent.count({ where: { action: "verification.recorded", detail: { path: ["verificationId"], equals: res.body.id } } })).toBe(1);
  });

  it("changes the authority's ETag, so a cached copy is not answered as unchanged", async () => {
    const before = await request(app).get(`/v1/authorities/${enc(ID)}`).set(AS, reviewer);
    const { body } = await record({ claim: "authority-scope", basis: "x" });
    const after = await request(app).get(`/v1/authorities/${enc(ID)}`).set(AS, reviewer).set("If-None-Match", before.headers.etag as string);
    expect(after.status).toBe(200);
    expect(after.body.verifications.map((v: { id: string }) => v.id)).toEqual([body.id]);
    await revoke(body.id);
    const revoked = await request(app).get(`/v1/authorities/${enc(ID)}`).set(AS, reviewer).set("If-None-Match", after.headers.etag as string);
    expect(revoked.status).toBe(200);
    // And an unchanged authority is still answered as unchanged.
    expect((await request(app).get(`/v1/authorities/${enc(ID)}`).set(AS, reviewer).set("If-None-Match", revoked.headers.etag as string)).status).toBe(304);
  });

  it("replaces an earlier record of the same claim", async () => {
    const first = await record({ claim: "publisher-identity", basis: "First check." });
    const second = await record({ claim: "publisher-identity", basis: "Checked again." });
    expect((await read()).verifications.map((v: { id: string }) => v.id)).toEqual([second.body.id]);
    expect((await db.verification.findUniqueOrThrow({ where: { id: first.body.id } })).revokedBy).toBe("kc|rev");
  });

  it("refuses an expiry in the past, a withdrawn authority, and anyone below reviewer", async () => {
    expect((await record({ claim: "authority-scope", basis: "x", expiresAt: "2001-01-01T00:00:00Z" })).body).toMatchObject({ status: 400, code: "expiry-past" });
    expectContract(await record({ claim: "authority-scope", basis: "x" }, publisher), "recordVerification", 403);
    expectContract(await record({ claim: "authority-scope", basis: "" }), "recordVerification", 400);
    await db.authority.update({ where: { authorityId: ID }, data: { registration: "withdrawn" } });
    const withdrawn = await record({ claim: "authority-scope", basis: "x" });
    expectContract(withdrawn, "recordVerification", 409);
    expect(withdrawn.body.code).toBe("withdrawn");
    expectContract(await record({ claim: "authority-scope", basis: "x" }, reviewer, "urn:car:acme.example:missing"), "recordVerification", 404);
  });
});

describe("Revoking and expiry", () => {
  it("revokes a verification in force, once", async () => {
    const { body } = await record({ claim: "endpoint-control", basis: "Challenge answered on both endpoints." });
    expect((await revoke(body.id)).status).toBe(204);
    expect(await verifiedClaims()).toEqual([]);
    expectContract(await revoke(body.id), "revokeVerification", 404);
    expect(await db.auditEvent.count({ where: { action: "verification.revoked", detail: { path: ["verificationId"], equals: body.id } } })).toBe(1);
  });

  it("finds a verification only on its own authority, and only for reviewers", async () => {
    const { body } = await record({ claim: "endpoint-control", basis: "x" });
    expectContract(await revoke(body.id, reviewer, "urn:car:acme.example:platform-security"), "revokeVerification", 404);
    expectContract(await revoke(body.id, publisher), "revokeVerification", 403);
    expect(await verifiedClaims()).toEqual(["endpoint-control"]);
  });

  it("stops counting a verification once it expires, in descriptions and in discovery", async () => {
    const { body } = await record({ claim: "authority-scope", basis: "x", expiresAt: "2099-01-01T00:00:00Z" });
    const found = async () => (await request(app).get("/v1/authorities").query({ verifiedClaim: "authority-scope" }).set(AS, reviewer)).body.results.map((r: { authorityId: string }) => r.authorityId);
    expect(await found()).toEqual([ID]);
    await db.verification.update({ where: { id: body.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await verifiedClaims()).toEqual([]);
    expect(await found()).toEqual([]);
  });
});

describe("A new version drops what it changed (F21, decision 21)", () => {
  it("drops the verification of a claim whose fields changed, and keeps the others", async () => {
    await record({ claim: "endpoint-control", basis: "Challenge answered." });
    await record({ claim: "publisher-identity", basis: "Checked the office." });
    const entry = example();
    const endpoints = entry.cad.mcpEndpoints.map((e) => ({ ...e, uri: e.uri.replace("context.acme.example", "gateway.acme.example") }));
    expect(await container.services.seed.importAuthority(seedContext, { ...entry, cad: { ...entry.cad, mcpEndpoints: endpoints } })).toBe("updated");
    expect(await verifiedClaims()).toEqual(["publisher-identity"]);
    const audit = await db.auditEvent.findFirstOrThrow({ where: { action: "authority.imported", subject: ID }, orderBy: { at: "desc" } });
    expect(audit.detail).toMatchObject({ version: 2, droppedVerifications: ["endpoint-control"] });
  });

  it("maps each claim to the fields it is about", () => {
    expect(claimsTouched(["mcpEndpoints"])).toEqual(["endpoint-control"]);
    expect(claimsTouched(["publisher"])).toEqual(["publisher-identity"]);
    expect(claimsTouched(["domains"])).toEqual(["authority-scope"]);
    expect(claimsTouched(["scope"])).toEqual(["authority-scope"]);
    expect(claimsTouched(["name"])).toEqual(["authority-identity"]);
    expect(claimsTouched(["description", "documentation", "capabilities"])).toEqual([]);
  });
});
