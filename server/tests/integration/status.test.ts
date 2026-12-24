import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { RegistrationStatus } from "../../src/repositories/authority.repository.js";
import { testDb } from "../support/database.js";
import { AS, as, exampleAuthorities, expectContract, resetRegistry, seedExamples, StubEndpointProbe, testApp, testContainer } from "../support/test-app.js";

const db = testDb();
const probe = new StubEndpointProbe();
const container = testContainer(db, { endpointProbe: probe });
const app = testApp(container);

const ID = "urn:car:acme.example:architecture";
const OTHER = "urn:car:acme.example:platform-security";
const publisher = as({ role: "publisher", subject: "kc|pat", namespaces: ["acme.example"] });
const administrator = as({ role: "administrator", subject: "kc|ada" });
const enc = encodeURIComponent;

const read = (id = ID, caller = publisher) => request(app).get(`/v1/authorities/${enc(id)}`).set(AS, caller);
async function etagOf(id = ID): Promise<string> {
  return (await read(id)).headers.etag as string;
}
const put = (body: Record<string, unknown>, etag: string, caller = publisher, id = ID) =>
  request(app).put(`/v1/authorities/${enc(id)}/status`).set(AS, caller).set("If-Match", etag).send(body);
const set = async (body: Record<string, unknown>, caller = publisher, id = ID) => put(body, await etagOf(id), caller, id);
const versionCount = async (id = ID) => (await request(app).get(`/v1/authorities/${enc(id)}/versions`).set(AS, publisher)).body.total as number;

beforeEach(async () => {
  await resetRegistry(db, { anonymousDiscovery: true });
  await seedExamples(container);
  await db.namespace.updateMany({ where: { name: { in: ["acme.example", "globex.example"] } }, data: { state: "verified", verifiedAt: new Date() } });
});
afterAll(() => container.close());

/** Who may make each move, written out here rather than read from status-rules.ts, so the rules are checked, not echoed. */
const EXPECTED: Record<RegistrationStatus, Partial<Record<RegistrationStatus, "publisher" | "administrator">>> = {
  pending: { active: "administrator", withdrawn: "administrator" },
  active: { deprecated: "publisher", withdrawn: "publisher", suspended: "administrator" },
  deprecated: { active: "publisher", withdrawn: "publisher", suspended: "administrator" },
  suspended: { active: "administrator", deprecated: "administrator", withdrawn: "administrator" },
  withdrawn: {},
};

describe("The transition table (F15, decision 20)", () => {
  const STATES: RegistrationStatus[] = ["pending", "active", "suspended", "deprecated", "withdrawn"];
  const cases = STATES.flatMap((from) => STATES.filter((to) => to !== from).map((to) => [from, to] as const));

  it.each(cases)("%s to %s", async (from, to) => {
    await db.authority.update({ where: { authorityId: ID }, data: { registration: from } });
    const body = { registration: to, operation: "available", statusDescription: "Because." };
    const needed = EXPECTED[from][to];
    const asPublisher = await set(body);
    if (!needed) {
      expectContract(asPublisher, "setStatus", 409);
      expectContract(await set(body, administrator), "setStatus", 409);
      return;
    }
    if (needed === "administrator") {
      expectContract(asPublisher, "setStatus", 403);
      expect(asPublisher.body.code).toBe("transition-not-allowed");
      expectContract(await set(body, administrator), "setStatus", 200);
    } else {
      expectContract(asPublisher, "setStatus", 200);
    }
    expect((await db.authority.findUniqueOrThrow({ where: { authorityId: ID } })).registration).toBe(to);
  });

  it("lets nobody change a withdrawn authority again", async () => {
    expectContract(await set({ registration: "withdrawn", operation: "available", statusDescription: "Retired." }), "setStatus", 200);
    const again = await set({ registration: "withdrawn", operation: "unavailable", statusDescription: "Changed my mind." }, administrator);
    expectContract(again, "setStatus", 409);
    expect(again.body.code).toBe("withdrawn");
  });

  it("leaves a suspended authority's other fields to administrators", async () => {
    await db.authority.update({ where: { authorityId: ID }, data: { registration: "suspended" } });
    expectContract(await set({ registration: "suspended", operation: "unavailable", statusDescription: "Held." }), "setStatus", 403);
    expectContract(await set({ registration: "suspended", operation: "unavailable", statusDescription: "Held." }, administrator), "setStatus", 200);
  });
});

describe("Deprecating (F15)", () => {
  it("marks it, names a replacement and a planned withdrawal, without a new version", async () => {
    const res = await set({ registration: "deprecated", operation: "available", statusDescription: "Moving to the platform authority.", replacedBy: OTHER, plannedWithdrawal: "2099-03-31" });
    expectContract(res, "setStatus", 200);
    expect(res.body.status).toEqual({ registration: "deprecated", operation: "available", statusDescription: "Moving to the platform authority." });
    expect(res.body.extensions).toMatchObject({ "car:replacedBy": OTHER, "car:plannedWithdrawal": "2099-03-31" });
    expect(res.headers.etag).not.toBe(await etagOf(OTHER));
    expect(await versionCount()).toBe(1);
    // Still discoverable, clearly marked (CAR 14.5).
    const found = await request(app).get("/v1/authorities").query({ authorityId: ID });
    expect(found.body.results[0].cad.status.registration).toBe("deprecated");
    const audit = await db.auditEvent.findFirstOrThrow({ where: { action: "authority.status-changed", subject: ID }, orderBy: { at: "desc" } });
    expect(audit.detail).toMatchObject({ from: { registration: "active" }, to: { registration: "deprecated", replacedBy: OTHER, plannedWithdrawal: "2099-03-31" } });
  });

  it("reinstates it, dropping the replacement and the planned date", async () => {
    await set({ registration: "deprecated", operation: "available", replacedBy: OTHER, plannedWithdrawal: "2099-03-31" });
    const res = await set({ registration: "active", operation: "available" });
    expectContract(res, "setStatus", 200);
    expect(res.body.status).toEqual({ registration: "active", operation: "available" });
    expect(res.body.extensions ?? {}).not.toHaveProperty("car:replacedBy");
    expect(res.body.extensions ?? {}).not.toHaveProperty("car:plannedWithdrawal");
  });

  it("refuses a replacement that is itself, unknown, hidden or withdrawn, and dates that do not fit", async () => {
    const deprecate = (over: Record<string, unknown>) => set({ registration: "deprecated", operation: "available", ...over });
    expect((await deprecate({ replacedBy: ID })).body).toMatchObject({ status: 400, code: "invalid-replacement" });
    expect((await deprecate({ replacedBy: "urn:car:acme.example:nothing" })).body).toMatchObject({ status: 400, code: "invalid-replacement" });
    // A publisher sees every authority of its own namespace, so the hidden one is another namespace's.
    const elsewhere = exampleAuthorities().find((e) => e.cad.authorityId.startsWith("urn:car:globex.example:"))!.cad.authorityId;
    await db.authority.update({ where: { authorityId: elsewhere }, data: { visibilityLevel: "groups", visibilityGroups: ["car-secret"] } });
    expect((await deprecate({ replacedBy: elsewhere })).body).toMatchObject({ status: 400, code: "invalid-replacement" });
    const withdrawn = exampleAuthorities().find((e) => e.status?.registration === "withdrawn")!.cad.authorityId;
    expect((await set({ registration: "deprecated", operation: "available", replacedBy: withdrawn }, administrator)).body).toMatchObject({ status: 400, code: "invalid-replacement" });
    expect((await deprecate({ plannedWithdrawal: "2001-01-01" })).body).toMatchObject({ status: 400, code: "planned-withdrawal-past" });
    expect((await set({ registration: "active", operation: "available", replacedBy: OTHER })).body).toMatchObject({ status: 400, code: "replacement-not-allowed" });
    expect((await set({ registration: "withdrawn", operation: "available", statusDescription: "x", plannedWithdrawal: "2099-01-01" })).body).toMatchObject({ status: 400, code: "planned-withdrawal-not-allowed" });
  });
});

describe("Withdrawing (F15, CAR 14.5)", () => {
  it("needs a reason", async () => {
    const res = await set({ registration: "withdrawn", operation: "available" });
    expectContract(res, "setStatus", 400);
    expect(res.body.code).toBe("reason-required");
    expect((await set({ registration: "withdrawn", operation: "available", statusDescription: "   " })).body.code).toBe("reason-required");
  });

  it("keeps the record and its versions, removes the endpoints, and hides it unless asked", async () => {
    const res = await set({ registration: "withdrawn", operation: "available", statusDescription: "The systems it described were retired.", replacedBy: OTHER });
    expectContract(res, "setStatus", 200);
    expect(res.body.status).toEqual({ registration: "withdrawn", operation: "unavailable", statusDescription: "The systems it described were retired." });
    expect((await read()).status).toBe(200);
    expect(await versionCount()).toBe(1);
    expect((await request(app).get(`/v1/authorities/${enc(ID)}/endpoints`).set(AS, publisher)).body.endpoints).toEqual([]);
    const listed = async (query: Record<string, string>) => (await request(app).get("/v1/authorities").query(query)).body.results.map((r: { authorityId: string }) => r.authorityId);
    expect(await listed({ q: "architecture" })).not.toContain(ID);
    expect(await listed({ q: "architecture", registration: "withdrawn" })).toContain(ID);
  });

  it("never lets its identifier be used again", async () => {
    const cad = structuredClone(exampleAuthorities().find((e) => e.cad.authorityId === ID)!.cad) as Record<string, unknown>;
    await set({ registration: "withdrawn", operation: "unavailable", statusDescription: "Retired." });
    // A change to it, through a draft.
    const draft = await request(app).post("/v1/drafts").set(AS, publisher).send({ cad: { ...cad, description: "Back again." }, visibility: { level: "public" } });
    const checks = await request(app).post(`/v1/drafts/${draft.body.id}/check`).set(AS, publisher);
    expect(checks.body.checks.filter((c: { passed: boolean }) => !c.passed)).toEqual([
      { check: "identifier", passed: false, path: "/cad/authorityId", message: "belongs to a withdrawn authority and is not used again" },
    ]);
    expectContract(await request(app).post(`/v1/drafts/${draft.body.id}/submit`).set(AS, publisher).set("If-Match", draft.headers.etag as string), "submitDraft", 422);
    // The specification's registration request.
    const full = { ...cad, version: "1", status: { registration: "active", operation: "available" } };
    expect((await request(app).post("/v1/registrations").set(AS, publisher).send({ operation: "register", cad: full })).body.code).toBe("already-registered");
  });
});

describe("Availability (F16)", () => {
  it("is the publisher's to set at any time, without review or a new version", async () => {
    const res = await set({ registration: "active", operation: "degraded", statusDescription: "Slow answers this week." });
    expectContract(res, "setStatus", 200);
    expect(res.body.status).toEqual({ registration: "active", operation: "degraded", statusDescription: "Slow answers this week." });
    expect(await versionCount()).toBe(1);
    expect((await set({ registration: "active", operation: "unavailable" })).body.status.operation).toBe("unavailable");
  });
});

describe("Who may change status, and when", () => {
  it("needs the ETag as read: 400 without one, 412 when the authority changed since", async () => {
    expectContract(await request(app).put(`/v1/authorities/${enc(ID)}/status`).set(AS, publisher).send({ registration: "active", operation: "available" }), "setStatus", 400);
    const etag = await etagOf();
    const first = await put({ registration: "active", operation: "unavailable" }, etag);
    expectContract(first, "setStatus", 200);
    expect(first.headers.etag).not.toBe(etag);
    const second = await put({ registration: "deprecated", operation: "available" }, etag);
    expectContract(second, "setStatus", 412);
    expect(second.body.carCode).toBe("version-conflict");
    expectContract(await put({ registration: "deprecated", operation: "available" }, first.headers.etag as string), "setStatus", 200);
  });

  it("is for publishers of the authority's namespace", async () => {
    expectContract(await set({ registration: "deprecated", operation: "available" }, as({ role: "publisher", namespaces: ["globex.example"] })), "setStatus", 403);
    expectContract(await set({ registration: "deprecated", operation: "available" }, as({ role: "reader" })), "setStatus", 403);
  });

  it("answers an authority the caller cannot see as not found", async () => {
    await db.authority.update({ where: { authorityId: ID }, data: { visibilityLevel: "groups", visibilityGroups: ["car-secret"] } });
    const globex = as({ role: "publisher", namespaces: ["globex.example"] });
    expectContract(await put({ registration: "deprecated", operation: "available" }, '"1.1"', globex), "setStatus", 404);
  });
});
