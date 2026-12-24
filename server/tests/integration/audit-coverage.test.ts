import request, { type Response } from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { Contracts } from "../../src/lib/contracts.js";
import { testDb } from "../support/database.js";
import { AS, as, auditMark, exampleAuthorities, resetRegistry, seedExamples, StubEndpointProbe, StubTxtResolver, testApp, testContainer } from "../support/test-app.js";

const db = testDb();
const probe = new StubEndpointProbe();
const dns = new StubTxtResolver();
const container = testContainer(db, { endpointProbe: probe, txtResolver: dns });
const app = testApp(container);

const ID = "urn:car:acme.example:architecture";
const NEW_ID = "urn:car:acme.example:records-retention";
const enc = encodeURIComponent;
const admin = as({ role: "administrator", subject: "kc|ada" });
const publisher = as({ role: "publisher", subject: "kc|pat", namespaces: ["acme.example"] });
const reviewer = as({ role: "reviewer", subject: "kc|rev" });

const example = () => structuredClone(exampleAuthorities().find((e) => e.cad.authorityId === ID)!.cad) as Record<string, unknown>;
function newCad(): Record<string, unknown> {
  const base = example();
  return {
    ...base,
    authorityId: NEW_ID,
    name: "Records Retention Authority",
    domains: [{ id: "urn:car:domain:data", name: "Data", description: "Data governance, ownership and quality" }],
    mcpEndpoints: [{ ...(base.mcpEndpoints as Record<string, unknown>[])[0], uri: "https://records.acme.example/mcp" }],
  };
}

const draft = () => request(app).post("/v1/drafts").set(AS, publisher).send({ cad: newCad(), visibility: { level: "public" } });
async function submitted(): Promise<{ id: string; etag: string }> {
  const created = await draft();
  const sent = await request(app).post(`/v1/drafts/${created.body.id}/submit`).set(AS, publisher).set("If-Match", created.headers.etag as string);
  return { id: created.body.id, etag: sent.headers.etag as string };
}
const etagOf = async (path: string, caller = admin) => (await request(app).get(path).set(AS, caller)).headers.etag as string;

interface Case {
  /** Gets the registry ready for the change; what it records is not counted. */
  ready?: () => Promise<Record<string, string>>;
  /** Makes the one change; its answer must be a success. */
  change: (ready: Record<string, string>) => Promise<Response>;
  /** The audit events the change leaves, in order. */
  events: string[];
}

const created = async () => {
  const { body, headers } = await draft();
  return { id: body.id as string, etag: headers.etag as string };
};

/**
 * Every operation that changes the registry, with the audit events it leaves (F25). Each leaves exactly one, with two
 * exceptions said here: the specification's registration request is a draft and its submission in one call, and the
 * two checks only record what a check found, which changes nothing a person decided.
 */
const CASES: Record<string, Case> = {
  createDraft: { change: () => draft(), events: ["draft.created"] },
  saveDraft: {
    ready: created,
    change: (r) => request(app).put(`/v1/drafts/${r.id}`).set(AS, publisher).set("If-Match", r.etag!).send({ cad: newCad(), visibility: { level: "signed-in" } }),
    events: ["draft.saved"],
  },
  deleteDraft: { ready: created, change: (r) => request(app).delete(`/v1/drafts/${r.id}`).set(AS, publisher), events: ["draft.discarded"] },
  checkDraft: { ready: created, change: (r) => request(app).post(`/v1/drafts/${r.id}/check`).set(AS, publisher), events: [] },
  submitDraft: { ready: created, change: (r) => request(app).post(`/v1/drafts/${r.id}/submit`).set(AS, publisher).set("If-Match", r.etag!), events: ["draft.submitted"] },
  approveDraft: { ready: submitted, change: (r) => request(app).post(`/v1/drafts/${r.id}/approve`).set(AS, reviewer).set("If-Match", r.etag!).send({}), events: ["authority.published"] },
  returnDraft: {
    ready: submitted,
    change: (r) => request(app).post(`/v1/drafts/${r.id}/return`).set(AS, reviewer).set("If-Match", r.etag!).send({ note: "Say more." }),
    events: ["draft.returned"],
  },
  submitRegistration: {
    change: () =>
      request(app)
        .post("/v1/registrations")
        .set(AS, publisher)
        .send({ operation: "register", cad: { ...newCad(), version: "1", status: { registration: "active", operation: "available" } } }),
    events: ["draft.created", "draft.submitted"],
  },
  setStatus: {
    ready: async () => ({ etag: await etagOf(`/v1/authorities/${enc(ID)}`) }),
    change: (r) => request(app).put(`/v1/authorities/${enc(ID)}/status`).set(AS, publisher).set("If-Match", r.etag!).send({ registration: "deprecated", operation: "available" }),
    events: ["authority.status-changed"],
  },
  checkEndpoints: { change: () => request(app).post(`/v1/authorities/${enc(ID)}/endpoint-checks`).set(AS, publisher), events: [] },
  recordVerification: {
    change: () => request(app).post(`/v1/authorities/${enc(ID)}/verifications`).set(AS, reviewer).send({ claim: "authority-scope", basis: "Board mandate." }),
    events: ["verification.recorded"],
  },
  revokeVerification: {
    ready: async () => ({ id: (await request(app).post(`/v1/authorities/${enc(ID)}/verifications`).set(AS, reviewer).send({ claim: "authority-scope", basis: "Board mandate." })).body.id }),
    change: (r) => request(app).delete(`/v1/authorities/${enc(ID)}/verifications/${r.id}`).set(AS, reviewer),
    events: ["verification.revoked"],
  },
  addNamespace: { change: () => request(app).post("/v1/namespaces").set(AS, admin).send({ name: "records.acme.example" }), events: ["namespace.added"] },
  checkNamespace: { change: () => request(app).post("/v1/namespaces/acme.example/check").set(AS, admin), events: ["namespace.checked"] },
  putDomain: {
    change: () => request(app).put(`/v1/domains/${enc("urn:car:domain:records")}`).set(AS, admin).send({ id: "urn:car:domain:records", name: "Records", description: "Record keeping" }),
    events: ["domain.saved"],
  },
  assignRole: { change: () => request(app).post("/v1/role-assignments").set(AS, admin).send({ group: "car-legal", role: "reader" }), events: ["role.assigned"] },
  removeRole: {
    ready: async () => ({ id: (await request(app).post("/v1/role-assignments").set(AS, admin).send({ group: "car-legal", role: "reader" })).body.id }),
    change: (r) => request(app).delete(`/v1/role-assignments/${r.id}`).set(AS, admin),
    events: ["role.removed"],
  },
  putSettings: {
    ready: async () => {
      const read = await request(app).get("/v1/settings").set(AS, admin);
      return { etag: read.headers.etag as string, body: JSON.stringify(read.body) };
    },
    change: (r) => request(app).put("/v1/settings").set(AS, admin).set("If-Match", r.etag!).send({ ...JSON.parse(r.body!), name: "Changed" }),
    events: ["settings.changed"],
  },
};

beforeEach(async () => {
  await resetRegistry(db, { anonymousDiscovery: true });
  await seedExamples(container);
  await db.namespace.updateMany({ where: { name: { in: ["acme.example", "globex.example"] } }, data: { state: "verified", verifiedAt: new Date() } });
  await db.verification.deleteMany();
  probe.silent.clear();
});
afterAll(() => container.close());

describe("The audit log records every change (F25)", () => {
  it("lists every operation that is not a read", () => {
    const changing = Contracts.instance()
      .allOperations()
      .filter((o) => o.method !== "get")
      .map((o) => o.operationId)
      .sort();
    expect(Object.keys(CASES).sort()).toEqual(changing);
  });

  it.each(Object.entries(CASES))("%s leaves its audit events, and no others", async (_operation, { ready, change, events }) => {
    const prepared = ready ? await ready() : {};
    const since = await auditMark(db);
    const res = await change(prepared);
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    const recorded = await db.auditEvent.findMany({ where: { at: { gte: since } }, select: { action: true } });
    // Two events of one call may share a millisecond, so their order is not compared.
    expect(recorded.map((e) => e.action).sort()).toEqual([...events].sort());
  });
});
