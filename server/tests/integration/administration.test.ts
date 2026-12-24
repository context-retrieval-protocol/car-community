import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { testDb } from "../support/database.js";
import { AS, as, auditMark, exampleAuthorities, expectContract, resetRegistry, seedExamples, testApp, testContainer } from "../support/test-app.js";

const db = testDb();
const container = testContainer(db);
const app = testApp(container);

const admin = as({ role: "administrator", subject: "kc|ada", name: "Ada Admin" });
const reviewer = as({ role: "reviewer", subject: "kc|rev" });
const ID = "urn:car:acme.example:architecture";

// The audit log keeps every test's entries: searches below look only at this test's.
let since: string;
const audit = (query: Record<string, string> = {}, caller = admin, accept?: string) => {
  const req = request(app).get("/v1/audit-events").query({ from: since, ...query }).set(AS, caller);
  return accept ? req.set("Accept", accept) : req;
};

beforeEach(async () => {
  await resetRegistry(db, { anonymousDiscovery: true });
  await seedExamples(container);
  // Changes the tests make come after this.
  since = (await auditMark(db)).toISOString();
});
afterAll(() => container.close());

/** Makes a few changes of different kinds, as an administrator. */
async function someChanges() {
  await request(app).put(`/v1/domains/urn:car:domain:records`).set(AS, admin).send({ id: "urn:car:domain:records", name: "Records", description: "Record keeping" });
  await request(app).post(`/v1/authorities/${encodeURIComponent(ID)}/verifications`).set(AS, admin).send({ claim: "authority-scope", basis: "Board mandate." });
  await request(app).post("/v1/role-assignments").set(AS, admin).send({ group: "car-legal", role: "reader" });
}

describe("The audit log (F25, N9)", () => {
  it("lists changes newest first, with who by name and the authority by name", async () => {
    await someChanges();
    const res = await audit();
    expectContract(res, "listAuditEvents", 200);
    expect(res.body.items.map((e: { action: string }) => e.action)).toEqual(["role.assigned", "verification.recorded", "domain.saved"]);
    expect(res.body.total).toBe(3);
    const verification = res.body.items[1];
    expect(verification).toMatchObject({ actor: "kc|ada", actorName: "Ada Admin", subject: ID, subjectName: "Enterprise Architecture Authority" });
  });

  it("finds a person or an authority, and filters by kind of action and by time", async () => {
    await someChanges();
    const actions = async (query: Record<string, string>) => (await audit(query)).body.items.map((e: { action: string }) => e.action);
    expect(await actions({ q: "Enterprise Architecture" })).toEqual(["verification.recorded"]);
    expect(await actions({ q: "ada admin" })).toHaveLength(3);
    // _ and % are matched as themselves, not as wildcards.
    expect(await actions({ q: "_" })).toEqual([]);
    expect(await actions({ q: "%" })).toEqual([]);
    expect(await actions({ group: "verified" })).toEqual(["verification.recorded"]);
    expect(await actions({ group: "access" })).toEqual(["role.assigned", "domain.saved"]);
    expect(await actions({ group: "published" })).toEqual([]);
    expect(await actions({ to: since })).toEqual([]);
  });

  it("pages through the matches", async () => {
    await someChanges();
    const first = await audit({ limit: "2" });
    expect(first.body).toMatchObject({ completeness: "partial", total: 3 });
    const second = await audit({ limit: "2", cursor: first.body.nextCursor });
    expect([...first.body.items, ...second.body.items].map((e: { action: string }) => e.action)).toEqual(["role.assigned", "verification.recorded", "domain.saved"]);
    expect(second.body.completeness).toBe("complete");
  });

  it("exports the matches as CSV", async () => {
    await someChanges();
    await request(app).put(`/v1/domains/urn:car:domain:x`).set(AS, admin).send({ id: "urn:car:domain:x", name: "=HYPERLINK(1)", description: 'Says "hi", twice' });
    const res = await audit({}, admin, "text/csv");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/^text\/csv/);
    expect(res.headers["content-disposition"]).toBe('attachment; filename="audit-log.csv"');
    const lines = res.text.trimEnd().split("\r\n");
    expect(lines[0]).toBe("at,actor,actorName,action,subject,subjectName,detail");
    expect(lines).toHaveLength(5);
    // The detail is JSON in one quoted cell, starting with "{": a spreadsheet does not run what is inside it.
    expect(lines[1]).toContain(',kc|ada,Ada Admin,domain.saved,urn:car:domain:x,,"{""name"":""=HYPERLINK(1)""}"');
  });

  it("is for administrators only", async () => {
    expectContract(await audit({}, reviewer), "listAuditEvents", 403);
  });
});

describe("Retention (N9)", () => {
  it("removes only events older than the retention period, through the one function allowed to", async () => {
    const old = new Date(Date.now() - 8 * 365 * 24 * 3600 * 1000);
    const recent = new Date(Date.now() - 6 * 365 * 24 * 3600 * 1000);
    await db.auditEvent.create({ data: { actor: "kc|old", action: "test.old", subject: "retention", at: old } });
    await db.auditEvent.create({ data: { actor: "kc|recent", action: "test.recent", subject: "retention", at: recent } });
    expect(await container.services.audit["events"].prune()).toBeGreaterThanOrEqual(1);
    const left = await db.auditEvent.findMany({ where: { subject: "retention" }, select: { action: true } });
    expect(left.map((e) => e.action)).toEqual(["test.recent"]);
    // A shorter period, set by an administrator, removes more.
    await db.settings.update({ where: { id: 1 }, data: { auditRetentionYears: 5 } });
    await container.services.audit["events"].prune();
    expect(await db.auditEvent.count({ where: { subject: "retention" } })).toBe(0);
  });

  it("is scheduled daily", () => {
    expect(container.jobs.crontab()).toContain("0 4 * * * audit:prune");
  });
});

describe("Settings (F26)", () => {
  const read = () => request(app).get("/v1/settings").set(AS, admin);
  const put = (body: Record<string, unknown>, etag: string, caller = admin) => request(app).put("/v1/settings").set(AS, caller).set("If-Match", etag).send(body);

  it("reads and changes the name and policies, with the ETag read, and records what changed", async () => {
    const first = await read();
    expectContract(first, "getSettings", 200);
    expect(first.body).toMatchObject({ auditRetentionYears: 7, allowedPrivateNetworks: [] });
    const changed = await put({ ...first.body, name: "Acme Context Authority Registry", reviewRequired: false, allowedPrivateNetworks: ["10.20.0.0/16"] }, first.headers.etag as string);
    expectContract(changed, "putSettings", 200);
    expect(changed.body).toMatchObject({ name: "Acme Context Authority Registry", reviewRequired: false, allowedPrivateNetworks: ["10.20.0.0/16"] });
    expect(changed.headers.etag).not.toBe(first.headers.etag);
    const event = await db.auditEvent.findFirstOrThrow({ where: { action: "settings.changed", at: { gte: new Date(since) } } });
    expect(event.detail).toEqual({ changed: ["name", "reviewRequired", "allowedPrivateNetworks"] });
    // A second change from the same read is refused.
    expectContract(await put(first.body, first.headers.etag as string), "putSettings", 412);
  });

  it("applies at once on this instance", async () => {
    expect((await request(app).get("/v1/authorities")).status).toBe(200);
    const { body, headers } = await read();
    await put({ ...body, anonymousDiscovery: false }, headers.etag as string);
    expect((await request(app).get("/v1/authorities")).status).toBe(401);
  });

  it("turns review off: a draft that passes every check is published on submission", async () => {
    const { body, headers } = await read();
    await put({ ...body, reviewRequired: false }, headers.etag as string);
    const publisher = as({ role: "publisher", subject: "kc|pat", namespaces: ["acme.example"] });
    await db.namespace.update({ where: { name: "acme.example" }, data: { state: "verified", verifiedAt: new Date() } });
    const cad = { ...(structuredClone(exampleAuthorities().find((e) => e.cad.authorityId === ID)!.cad) as Record<string, unknown>), description: "Revised." };
    const draft = await request(app).post("/v1/drafts").set(AS, publisher).send({ cad, visibility: { level: "public" } });
    const sent = await request(app).post(`/v1/drafts/${draft.body.id}/submit`).set(AS, publisher).set("If-Match", draft.headers.etag as string);
    expect(sent.body.state).toBe("published");
  });

  it("turns the hourly endpoint checks off", async () => {
    const { body, headers } = await read();
    await put({ ...body, endpointChecks: false }, headers.etag as string);
    expect(await container.services.endpointChecks.runScheduled()).toEqual({ authorities: 0, skipped: true });
  });

  it("allows only private networks, written as CIDR", async () => {
    const { body, headers } = await read();
    for (const bad of ["127.0.0.0/8", "169.254.169.254/32", "8.8.8.0/24", "10.0.0.0/7", "not a network", "fe80::/10"]) {
      const res = await put({ ...body, allowedPrivateNetworks: [bad] }, headers.etag as string);
      expectContract(res, "putSettings", 400);
      expect(res.body.code).toBe("network-not-allowed");
    }
    expectContract(await put({ ...body, allowedPrivateNetworks: ["192.168.10.0/24", "fd00:1::/48"] }, headers.etag as string), "putSettings", 200);
  });

  it("is for administrators only", async () => {
    expectContract(await request(app).get("/v1/settings").set(AS, reviewer), "getSettings", 403);
  });
});

describe("Domains (F26)", () => {
  const put = (id: string, body: Record<string, unknown>, caller = admin) => request(app).put(`/v1/domains/${encodeURIComponent(id)}`).set(AS, caller).send(body);

  it("adds a domain and changes its name and description", async () => {
    const added = await put("urn:car:domain:records", { id: "urn:car:domain:records", name: "Records", description: "Record keeping" });
    expectContract(added, "putDomain", 200);
    await put("urn:car:domain:records", { id: "urn:car:domain:records", name: "Records Management", description: "Keeping and disposing of records" });
    const listed = (await request(app).get("/v1/domains").query({ limit: 100 }).set(AS, admin)).body.items.find((d: { id: string }) => d.id === "urn:car:domain:records");
    expect(listed).toMatchObject({ name: "Records Management", description: "Keeping and disposing of records", authorityCount: 0 });
  });

  it("needs the same id in the address and the body, and an administrator", async () => {
    expect((await put("urn:car:domain:a", { id: "urn:car:domain:b", name: "B", description: "b" })).body).toMatchObject({ status: 400, code: "id-mismatch" });
    expectContract(await put("urn:car:domain:a", { id: "urn:car:domain:a", name: "A", description: "a" }, reviewer), "putDomain", 403);
  });
});
