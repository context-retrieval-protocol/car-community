import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RegistryError } from "../../src/lib/errors.js";
import { MAX_CAD_BYTES } from "../../src/services/seed/seed-import.service.js";
import { testDb } from "../support/database.js";
import { exampleAuthorities, resetRegistry, seedContext, seedExamples, testContainer } from "../support/test-app.js";

const db = testDb();
const container = testContainer(db);
const seed = container.services.seed;

beforeAll(async () => {
  await resetRegistry(db, { anonymousDiscovery: false });
  await seedExamples(container);
});
afterAll(() => container.close());

describe("Seed import", () => {
  it("imports every example, adding their namespaces awaiting proof of control", async () => {
    expect(await db.authority.count()).toBe(6);
    const namespaces = await db.namespace.findMany({ orderBy: { name: "asc" } });
    expect(namespaces.map((n) => [n.name, n.state])).toEqual([
      ["acme.example", "pending"],
      ["globex.example", "pending"],
      ["initech.example", "pending"],
    ]);
    expect(namespaces[0]?.challengeName).toBe("_car.acme.example");
    expect(namespaces[0]?.challengeValue).toMatch(/^car-verify=[A-Za-z0-9_-]{16}$/);
  });

  it("changes nothing when run again", async () => {
    for (const entry of exampleAuthorities()) expect(await seed.importAuthority(seedContext, entry)).toBe("unchanged");
    expect(await db.authorityVersion.count()).toBe(6);
  });

  it("records each import in the audit log as the seed", async () => {
    // The audit log keeps entries from every test file, so read the newest: this file's import, made just before.
    const newest = await db.auditEvent.findFirst({ where: { action: "authority.imported", subject: "urn:car:acme.example:architecture" }, orderBy: { at: "desc" } });
    expect(newest).toMatchObject({ actor: "system:seed", detail: { version: 1 } });
  });

  it("changes status without a new version when only the status changed", async () => {
    const entry = exampleAuthorities().find((e) => e.cad.authorityId === "urn:car:globex.example:data-governance")!;
    expect(await seed.importAuthority(seedContext, { ...entry, status: { registration: "active", operation: "available" } })).toBe("updated");
    const row = await db.authority.findUniqueOrThrow({ where: { authorityId: entry.cad.authorityId } });
    expect(row).toMatchObject({ operation: "available", statusReason: null, currentVersion: 1 });
  });

  it("refuses a CAD that does not match the contract, naming the fields", async () => {
    const entry = exampleAuthorities()[0]!;
    const broken = { ...entry, cad: { ...entry.cad, authorityId: "urn:car:acme.example:broken", scope: { description: "x" } } } as typeof entry;
    const error = await seed.importAuthority(seedContext, broken).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RegistryError);
    expect((error as RegistryError).toProblem()).toMatchObject({ status: 422, carCode: "invalid-cad", errors: [{ check: "schema", path: "/cad/scope/resourceTypeIds" }] });
    expect(await db.authority.count({ where: { authorityId: "urn:car:acme.example:broken" } })).toBe(0);
  });

  it("refuses an identifier outside this registry's urn:car:<namespace>:<name> form (decision 16)", async () => {
    const entry = exampleAuthorities()[0]!;
    const other = { ...entry, cad: { ...entry.cad, authorityId: "https://acme.example/authorities/architecture" } };
    const error = await seed.importAuthority(seedContext, other).catch((e: unknown) => e);
    expect((error as RegistryError).toProblem()).toMatchObject({ status: 422, errors: [{ check: "identifier", path: "/cad/authorityId" }] });
  });

  it("refuses the fields only the registry writes", async () => {
    const entry = exampleAuthorities()[0]!;
    const forged = { ...entry, cad: { ...entry.cad, authorityId: "urn:car:acme.example:forged", verification: { state: "verified" } } } as typeof entry;
    const error = await seed.importAuthority(seedContext, forged).catch((e: unknown) => e);
    expect((error as RegistryError).toProblem().errors).toEqual([expect.objectContaining({ path: "/cad/verification" })]);
  });

  it(`refuses a CAD over ${MAX_CAD_BYTES / 1024} KB (N8)`, async () => {
    const entry = exampleAuthorities()[0]!;
    const big = { ...entry, cad: { ...entry.cad, authorityId: "urn:car:acme.example:big", description: "x".repeat(8000), documentation: Array.from({ length: 140 }, (_, i) => ({ uri: `https://docs.acme.example/${"p".repeat(1900)}/${i}` })) } };
    await expect(seed.importAuthority(seedContext, big)).rejects.toThrow(/does not match the contract/);
  });
});
