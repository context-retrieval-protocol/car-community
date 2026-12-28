import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Contracts } from "../../src/lib/contracts.js";
import { testDb } from "../support/database.js";
import { AS, as, expectContract, resetRegistry, testApp, testContainer } from "../support/test-app.js";

const db = testDb();
const container = testContainer(db);
const app = testApp(container);
const contracts = Contracts.instance();

beforeAll(() => resetRegistry(db, { anonymousDiscovery: true }));
afterAll(() => container.close());

describe("GET /v1/registry (getRegistryInfo)", () => {
  it("declares the specification schemas it supports, each by its $id (CAR 22)", async () => {
    const res = await request(app).get("/v1/registry");
    expectContract(res, "getRegistryInfo", 200);
    expect(res.body).toMatchObject({ registryId: "https://registry.test", specification: { name: "CAR", schemaVersion: "0.12" } });
    expect(res.body.schemas).toEqual(contracts.schemaIds());
    expect(res.body.schemas).toContain("https://contextauthorityregistry.org/schemas/cad/0.12/cad.schema.json");
  });

  it("lists the provider provisioning schemas only when the host offers provisioning (CAR 14.11)", async () => {
    const plain = await request(app).get("/v1/registry");
    expect(plain.body.schemas.some((id: string) => id.includes("/provider-provisioning/"))).toBe(false);
    const provisioning = testContainer(db, { provisioning: true });
    try {
      const res = await request(testApp(provisioning)).get("/v1/registry");
      expectContract(res, "getRegistryInfo", 200);
      expect(res.body.schemas).toEqual(contracts.schemaIds({ provisioning: true }));
      expect(res.body.schemas).toContain("https://contextauthorityregistry.org/schemas/provider-provisioning/0.12/metadata.schema.json");
    } finally {
      await provisioning.close();
    }
  });

  it("says how each CAR operation is bound to an MCP tool and a REST operation (CAR 13.9)", async () => {
    const res = await request(app).get("/v1/registry");
    expect(res.body.operations).toEqual([
      { operation: "ca.discover", tool: "ca_discover", restOperation: "listAuthorities" },
      { operation: "ca.describe", tool: "ca_describe", restOperation: "getAuthority" },
      { operation: "ca.endpoints", tool: "ca_endpoints", restOperation: "getEndpoints" },
      { operation: "ca.list_domains", tool: "ca_list_domains", restOperation: "listDomains" },
    ]);
    for (const binding of res.body.operations as { tool: string; restOperation: string }[]) {
      expect(() => contracts.tool(binding.tool)).not.toThrow();
      expect(() => contracts.operation(binding.restOperation)).not.toThrow();
    }
  });

  it("follows discovery's access rule: anonymous callers sign in while anonymous discovery is off", async () => {
    await db.settings.update({ where: { id: 1 }, data: { anonymousDiscovery: false } });
    const closed = testContainer(db);
    try {
      expect((await request(testApp(closed)).get("/v1/registry")).status).toBe(401);
      expectContract(await request(testApp(closed)).get("/v1/registry").set(AS, as({ role: "reader" })), "getRegistryInfo", 200);
    } finally {
      await db.settings.update({ where: { id: 1 }, data: { anonymousDiscovery: true } });
      await closed.close();
    }
  });
});
