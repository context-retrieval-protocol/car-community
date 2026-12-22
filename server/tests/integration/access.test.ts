import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { Caller } from "../../src/lib/caller.js";
import { testDb } from "../support/database.js";
import { contextFor } from "../support/fixtures.js";
import { AS, as, expectContract, resetRegistry, seedExamples, testApp, testContainer } from "../support/test-app.js";

const db = testDb();
const container = testContainer(db);
const app = testApp(container);
const admin = as({ role: "administrator", subject: "kc|ada" });
const access = container.services.access;

afterAll(() => container.close());

beforeEach(async () => {
  await resetRegistry(db, { anonymousDiscovery: true });
  // The examples register the namespaces acme.example, globex.example and initech.example.
  await seedExamples(container);
});

async function assign(body: object, who = admin) {
  return request(app).post("/v1/role-assignments").set(AS, who).send(body);
}

describe("Role assignments (F23, F24, F26)", () => {
  it("gives a group a role, lists it and records who did it", async () => {
    const created = await assign({ group: "car-readers", role: "reader" });
    expectContract(created, "assignRole", 201);
    expect(created.body).toEqual({ id: expect.any(String), group: "car-readers", role: "reader" });

    const listed = await request(app).get("/v1/role-assignments").set(AS, admin);
    expectContract(listed, "listRoles", 200);
    expect(listed.body).toEqual({ items: [created.body], completeness: "complete", total: 1 });

    const events = await db.auditEvent.findMany({ where: { action: "role.assigned", subject: "car-readers" } });
    expect(events.at(-1)).toMatchObject({ actor: "kc|ada", detail: { id: created.body.id, role: "reader" } });
  });

  it("gives a publisher one namespace, and no other role a namespace", async () => {
    const publisher = await assign({ group: "acme-publishers", role: "publisher", namespace: "acme.example" });
    expectContract(publisher, "assignRole", 201);
    expect(publisher.body.namespace).toBe("acme.example");

    const missing = await assign({ group: "acme-publishers", role: "publisher" });
    expectContract(missing, "assignRole", 400);
    expect(missing.body.type).toMatch(/namespace-required/);

    const extra = await assign({ group: "acme-reviewers", role: "reviewer", namespace: "acme.example" });
    expectContract(extra, "assignRole", 400);
    expect(extra.body.type).toMatch(/namespace-not-allowed/);

    const unknown = await assign({ group: "acme-publishers", role: "publisher", namespace: "unregistered.example" });
    expectContract(unknown, "assignRole", 400);
    expect(unknown.body.type).toMatch(/unknown-namespace/);
  });

  it("refuses the same role twice for a group", async () => {
    expectContract(await assign({ group: "car-reviewers", role: "reviewer" }), "assignRole", 201);
    const again = await assign({ group: "car-reviewers", role: "reviewer" });
    expectContract(again, "assignRole", 409);
    expect(again.body.type).toMatch(/assignment-exists/);
  });

  it("removes a role, and answers not found for one that is gone", async () => {
    const { body } = await assign({ group: "car-readers", role: "reader" });
    expect((await request(app).delete(`/v1/role-assignments/${body.id}`).set(AS, admin)).status).toBe(204);
    expectContract(await request(app).delete(`/v1/role-assignments/${body.id}`).set(AS, admin), "removeRole", 404);
    expect(await db.auditEvent.count({ where: { action: "role.removed", subject: "car-readers" } })).toBeGreaterThan(0);
  });

  it("always keeps one administrator group", async () => {
    const first = (await assign({ group: "admins-a", role: "administrator" })).body;
    const second = (await assign({ group: "admins-b", role: "administrator" })).body;
    expect((await request(app).delete(`/v1/role-assignments/${first.id}`).set(AS, admin)).status).toBe(204);
    const last = await request(app).delete(`/v1/role-assignments/${second.id}`).set(AS, admin);
    expectContract(last, "removeRole", 409);
    expect(last.body.type).toMatch(/last-administrator/);
  });

  it("keeps one administrator group when two removals race", async () => {
    const a = (await assign({ group: "admins-a", role: "administrator" })).body;
    const b = (await assign({ group: "admins-b", role: "administrator" })).body;
    const results = await Promise.all([a, b].map((x) => request(app).delete(`/v1/role-assignments/${x.id}`).set(AS, admin)));
    expect(results.map((r) => r.status).sort()).toEqual([204, 409]);
    expect(await db.roleAssignment.count({ where: { role: "administrator" } })).toBe(1);
  });

  it("pages through assignments in group order", async () => {
    for (const group of ["c-group", "a-group", "b-group"]) await assign({ group, role: "reader" });
    const first = await request(app).get("/v1/role-assignments?limit=2").set(AS, admin);
    expectContract(first, "listRoles", 200);
    expect(first.body.items.map((i: { group: string }) => i.group)).toEqual(["a-group", "b-group"]);
    expect(first.body.completeness).toBe("partial");
    const rest = await request(app).get(`/v1/role-assignments?limit=2&cursor=${first.body.nextCursor}`).set(AS, admin);
    expect(rest.body.items.map((i: { group: string }) => i.group)).toEqual(["c-group"]);
    expect(rest.body.completeness).toBe("complete");
  });

  it("is open to administrators only", async () => {
    expectContract(await request(app).get("/v1/role-assignments"), "listRoles", 401);
    expectContract(await request(app).get("/v1/role-assignments").set(AS, as({ role: "reviewer" })), "listRoles", 403);
    expectContract(await assign({ group: "x", role: "reader" }, as({ role: "publisher", namespaces: ["acme.example"] })), "assignRole", 403);
  });
});

describe("Roles of a signed-in person", () => {
  it("come from every group they belong to, with each publisher's namespace", async () => {
    await assign({ group: "acme-publishers", role: "publisher", namespace: "acme.example" });
    await assign({ group: "globex-publishers", role: "publisher", namespace: "globex.example" });
    await assign({ group: "car-reviewers", role: "reviewer" });
    const caller = await access.callerFor({ subject: "u1", groups: ["acme-publishers", "globex-publishers", "unrelated"] });
    expect(caller.highestRole).toBe("publisher");
    expect([...caller.publisherNamespaces].sort()).toEqual(["acme.example", "globex.example"]);
    expect((await access.callerFor({ subject: "u2", groups: ["car-reviewers"] })).highestRole).toBe("reviewer");
    expect((await access.callerFor({ subject: "u3", groups: [] })).highestRole).toBeUndefined();
  });

  it("include the initial administrator group, given only while no group is administrator", async () => {
    const ctx = contextFor(Caller.system("start"));
    expect(await access.ensureInitialAdministrator(ctx, "car-administrators")).toBe(true);
    expect(await access.ensureInitialAdministrator(ctx, "someone-else")).toBe(false);
    const admins = await db.roleAssignment.findMany({ where: { role: "administrator" } });
    expect(admins.map((a) => a.group)).toEqual(["car-administrators"]);
    expect(await db.auditEvent.count({ where: { action: "role.assigned", subject: "car-administrators", actor: "system:start" } })).toBeGreaterThan(0);
  });
});
