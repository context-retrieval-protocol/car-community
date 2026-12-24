import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testDb } from "../support/database.js";
import { AS, as, exampleAuthorities, expectContract, resetRegistry, seedContext, seedExamples, testApp, testContainer } from "../support/test-app.js";

const db = testDb();
const container = testContainer(db);
const app = testApp(container);
const ARCHITECTURE = "urn:car:domain:architecture";
const WARNING = `urn:car:acme.example:architecture and urn:car:acme.example:design both claim the domain ${ARCHITECTURE} in the namespace acme.example.`;

/** Registers another authority under acme.example, as the seed does, with the given domain and visibility. */
async function register(name: string, domain: string, visibility: { level: "public" } | { level: "signed-in" } = { level: "public" }) {
  const base = structuredClone(exampleAuthorities().find((e) => e.cad.authorityId === "urn:car:acme.example:architecture")!);
  await container.services.seed.importAuthority(seedContext, {
    cad: { ...base.cad, authorityId: `urn:car:acme.example:${name}`, name: `${name} authority`, domains: [{ id: domain, name: "D", description: "D" }] },
    visibility,
  });
}

beforeAll(async () => {
  await resetRegistry(db, { anonymousDiscovery: true });
  await seedExamples(container);
});
afterAll(() => container.close());

describe("Overlapping authorities in discovery (decision 10)", () => {
  it("reports no warning when every domain in a namespace has one active authority", async () => {
    const res = await request(app).get("/v1/authorities");
    expectContract(res, "listAuthorities", 200);
    expect(res.body.warnings).toBeUndefined();
  });

  it("reports two active authorities that claim the same domain in one namespace, once per pair", async () => {
    await register("design", ARCHITECTURE);
    const res = await request(app).get("/v1/authorities");
    expectContract(res, "listAuthorities", 200);
    expect(res.body.warnings).toEqual([WARNING]);
    // With criteria too: the warning comes with every page that holds either authority.
    const viaDomain = await request(app).get("/v1/authorities").query({ domain: ARCHITECTURE, limit: 1 });
    expect(viaDomain.body.warnings).toEqual([WARNING]);
  });

  it("never names an authority the caller cannot see", async () => {
    await register("hidden-design", ARCHITECTURE, { level: "signed-in" });
    const anonymous = await request(app).get("/v1/authorities");
    expect(anonymous.body.warnings.join(" ")).not.toContain("hidden-design");
    const reader = await request(app).get("/v1/authorities").set(AS, as({ role: "reader" }));
    expect(reader.body.warnings.join(" ")).toContain("urn:car:acme.example:hidden-design");
  });
});
