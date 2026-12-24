import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { testDb } from "../support/database.js";
import { AS, as, auditMark, expectContract, resetRegistry, seedExamples, StubTxtResolver, testApp, testContainer } from "../support/test-app.js";

const db = testDb();
const dns = new StubTxtResolver();
const container = testContainer(db, { txtResolver: dns });
const app = testApp(container);
const admin = as({ role: "administrator", subject: "kc|admin" });

const add = (name: string, caller = admin) => request(app).post("/v1/namespaces").set(AS, caller).send({ name });
const check = (name: string, caller = admin) => request(app).post(`/v1/namespaces/${name}/check`).set(AS, caller);

/** Adds a namespace and publishes its record in the stub DNS, as its owner would. */
async function proved(name: string) {
  const added = await add(name);
  dns.records.set(added.body.record.name, [added.body.record.value]);
  return added.body.record as { name: string; value: string };
}

beforeEach(async () => {
  await resetRegistry(db, { anonymousDiscovery: true });
  dns.records.clear();
  dns.asked.length = 0;
});
afterAll(() => container.close());

describe("POST /v1/namespaces (addNamespace)", () => {
  it("adds a namespace awaiting proof and gives the TXT record to publish (F18)", async () => {
    const res = await add("Legal.Acme.Example.");
    expectContract(res, "addNamespace", 201);
    expect(res.body).toMatchObject({ name: "legal.acme.example", state: "pending", publisherGroups: [], authorityCount: 0 });
    expect(res.body.record).toEqual({ type: "TXT", name: "_car.legal.acme.example", value: expect.stringMatching(/^car-verify=[A-Za-z0-9_-]{16}$/) });
    expect(await db.auditEvent.count({ where: { action: "namespace.added", subject: "legal.acme.example", actor: "kc|admin" } })).toBe(1);
  });

  it("gives every namespace its own record value", async () => {
    const a = await add("a.example");
    const b = await add("b.example");
    expect(a.body.record.value).not.toBe(b.body.record.value);
  });

  it.each(["example", "acme_example.com", "-acme.example", "acme..example", `${"a".repeat(64)}.example`])("refuses %s, which is not a domain name of two parts or more", async (name) => {
    const res = await add(name);
    expect(res.status).toBe(400);
    expect(await db.namespace.count()).toBe(0);
  });

  it("refuses a namespace already registered", async () => {
    await add("acme.example");
    const res = await add("ACME.example");
    expectContract(res, "addNamespace", 409);
    expect(res.body).toMatchObject({ code: "namespace-exists", carCode: "registration-conflict" });
  });

  it("is for administrators only", async () => {
    expect((await add("acme.example", as({ role: "reviewer" }))).status).toBe(403);
    expect((await request(app).post("/v1/namespaces").send({ name: "acme.example" })).status).toBe(401);
  });
});

describe("POST /v1/namespaces/{namespace}/check (checkNamespace)", () => {
  it("verifies a namespace once its record is found, looking only at the record's name", async () => {
    await proved("acme.example");
    // The audit log keeps other tests' checks of acme.example: look only at this one's.
    const since = await auditMark(db);
    const res = await check("acme.example");
    expectContract(res, "checkNamespace", 200);
    expect(res.body).toMatchObject({ name: "acme.example", state: "verified", lastCheckResult: "found" });
    expect(res.body.record).toBeUndefined();
    expect(Date.parse(res.body.verifiedAt)).not.toBeNaN();
    expect(dns.asked).toEqual(["_car.acme.example"]);
    expect(await db.auditEvent.findFirst({ where: { action: "namespace.checked", subject: "acme.example", at: { gte: since } } })).toMatchObject({ detail: { result: "found", state: "verified" } });
  });

  it("keeps the date of the first proof when checked again", async () => {
    await proved("acme.example");
    const first = await check("acme.example");
    const second = await check("acme.example");
    expect(second.body.verifiedAt).toBe(first.body.verifiedAt);
    expect(Date.parse(second.body.lastCheckedAt)).toBeGreaterThanOrEqual(Date.parse(first.body.lastCheckedAt));
  });

  it("leaves a namespace pending, record still shown, while the record is missing", async () => {
    await add("acme.example");
    const res = await check("acme.example");
    expectContract(res, "checkNamespace", 200);
    expect(res.body).toMatchObject({ state: "pending", lastCheckResult: "missing", record: { name: "_car.acme.example" } });
    expect(res.body.verifiedAt).toBeUndefined();
  });

  it("says when the name holds a different value", async () => {
    const record = await proved("acme.example");
    dns.records.set(record.name, ["car-verify=someone-else", "v=spf1 -all"]);
    expect((await check("acme.example")).body).toMatchObject({ state: "pending", lastCheckResult: "mismatch" });
  });

  it("finds the record among others at the same name", async () => {
    const record = await proved("acme.example");
    dns.records.set(record.name, ["v=spf1 -all", record.value]);
    expect((await check("acme.example")).body.state).toBe("verified");
  });

  it("marks a verified namespace failed when its record disappears, and verified again, from then, when it returns", async () => {
    const record = await proved("acme.example");
    const verified = await check("acme.example");
    dns.records.delete(record.name);
    const failed = await check("acme.example");
    expect(failed.body).toMatchObject({ state: "failed", lastCheckResult: "missing", record: { name: record.name, value: record.value } });
    dns.records.set(record.name, [record.value]);
    const back = await check("acme.example");
    expect(back.body).toMatchObject({ state: "verified", lastCheckResult: "found" });
    // Proved again after failing: the date is the new proof's.
    expect(Date.parse(back.body.verifiedAt)).toBeGreaterThan(Date.parse(verified.body.verifiedAt));
  });

  it("changes no state when the lookup itself fails", async () => {
    const record = await proved("acme.example");
    await check("acme.example");
    dns.records.set(record.name, Object.assign(new Error("timeout"), { code: "ETIMEOUT" }));
    expect((await check("acme.example")).body).toMatchObject({ state: "verified", lastCheckResult: "lookup-failed" });
  });

  it("answers 404 for a namespace never added, and is for administrators only", async () => {
    expectContract(await check("nothing.example"), "checkNamespace", 404);
    await add("acme.example");
    expect((await check("acme.example", as({ role: "publisher", namespaces: ["acme.example"] }))).status).toBe(403);
  });
});

describe("GET /v1/namespaces (listNamespaces)", () => {
  it("lists every namespace for reviewers and administrators, with who may publish and how many authorities use it", async () => {
    await seedExamples(container);
    await db.roleAssignment.create({ data: { group: "acme-publishers", role: "publisher", namespace: "acme.example" } });
    await db.roleAssignment.create({ data: { group: "acme-labs", role: "publisher", namespace: "acme.example" } });
    for (const caller of [admin, as({ role: "reviewer" })]) {
      const res = await request(app).get("/v1/namespaces").set(AS, caller);
      expectContract(res, "listNamespaces", 200);
      expect(res.body.items.map((n: { name: string }) => n.name)).toEqual(["acme.example", "globex.example", "initech.example"]);
      expect(res.body.items[0]).toMatchObject({ publisherGroups: ["acme-labs", "acme-publishers"], authorityCount: 3 });
      // Withdrawn identifiers count: they can never be reused.
      expect(res.body.items[2]).toMatchObject({ name: "initech.example", authorityCount: 1 });
    }
  });

  it("shows a publisher only the namespaces it may publish under (F24)", async () => {
    await seedExamples(container);
    const res = await request(app).get("/v1/namespaces").set(AS, as({ role: "publisher", namespaces: ["globex.example"] }));
    expectContract(res, "listNamespaces", 200);
    expect(res.body).toMatchObject({ items: [{ name: "globex.example" }], total: 1 });
  });

  it("pages by name with a cursor", async () => {
    for (const name of ["a.example", "b.example", "c.example"]) await add(name);
    const first = await request(app).get("/v1/namespaces").query({ limit: 2 }).set(AS, admin);
    expect(first.body).toMatchObject({ completeness: "partial", total: 3 });
    const second = await request(app).get("/v1/namespaces").query({ limit: 2, cursor: first.body.nextCursor }).set(AS, admin);
    expect(second.body).toMatchObject({ completeness: "complete", items: [{ name: "c.example" }] });
  });

  it("is closed to readers and anonymous callers", async () => {
    expect((await request(app).get("/v1/namespaces").set(AS, as({ role: "reader" }))).status).toBe(403);
    expect((await request(app).get("/v1/namespaces")).status).toBe(401);
  });
});
