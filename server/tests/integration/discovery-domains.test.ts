import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testDb } from "../support/database.js";
import { AS, as, expectContract, resetRegistry, seedExamples, testApp, testContainer } from "../support/test-app.js";

const db = testDb();
const container = testContainer(db);
const app = testApp(container);

beforeAll(async () => {
  await resetRegistry(db, { anonymousDiscovery: true });
  await seedExamples(container);
});
afterAll(() => container.close());

const counts = (body: { items: { id: string; authorityCount: number }[] }) =>
  Object.fromEntries(body.items.map((d) => [d.id.replace("urn:car:domain:", ""), d.authorityCount]));

describe("GET /v1/domains (listDomains)", () => {
  it("lists every domain by name, counting active and deprecated authorities the caller can see (F7)", async () => {
    const res = await request(app).get("/v1/domains");
    expectContract(res, "listDomains", 200);
    expect(res.body.items.map((d: { name: string }) => d.name)).toEqual(["Architecture", "Data", "Operations", "Payments", "Security"]);
    expect(counts(res.body)).toEqual({ architecture: 2, data: 1, operations: 0, payments: 0, security: 1 });
    expect(res.body).toMatchObject({ completeness: "complete", total: 5 });
  });

  it("counts what each caller can see", async () => {
    const res = await request(app).get("/v1/domains").set(AS, as({ role: "reader", groups: ["payments-engineering"] }));
    expect(counts(res.body)).toEqual({ architecture: 2, data: 1, operations: 0, payments: 1, security: 2 });
  });

  it("pages with a cursor", async () => {
    const first = await request(app).get("/v1/domains").query({ limit: 3 });
    expectContract(first, "listDomains", 200);
    expect(first.body.completeness).toBe("partial");
    const second = await request(app).get("/v1/domains").query({ limit: 3, cursor: first.body.nextCursor });
    expect(second.body.items.map((d: { id: string }) => d.id)).toEqual(["urn:car:domain:payments", "urn:car:domain:security"]);
    expect(second.body.completeness).toBe("complete");
  });
});
