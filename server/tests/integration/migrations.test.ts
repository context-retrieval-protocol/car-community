import { afterAll, describe, expect, it } from "vitest";
import { asApplicationRole, testDb } from "../support/database.js";

const db = testDb();
afterAll(() => db.$disconnect());

describe("First migration", () => {
  it("creates all ten tables of the data model", async () => {
    const rows = await db.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name <> '_prisma_migrations' ORDER BY table_name`;
    expect(rows.map((r) => r.table_name)).toEqual([
      "audit_events",
      "authorities",
      "authority_versions",
      "domains",
      "drafts",
      "endpoint_checks",
      "namespaces",
      "role_assignments",
      "settings",
      "verifications",
    ]);
  });

  it("holds exactly one settings row, with review on and anonymous discovery off", async () => {
    const settings = await db.settings.findMany();
    expect(settings).toHaveLength(1);
    expect(settings[0]).toMatchObject({ id: 1, reviewRequired: true, anonymousDiscovery: false, endpointChecks: true });
    await expect(db.settings.create({ data: { id: 2, name: "x", operator: "x", contact: "x" } })).rejects.toThrow();
  });

  it("allows only one open draft per authority (F9)", async () => {
    const draft = { authorityId: "urn:car:acme.example:one-open", cad: {}, createdBy: "test" };
    const first = await db.draft.create({ data: draft });
    await expect(db.draft.create({ data: draft })).rejects.toThrow();
    await db.draft.update({ where: { id: first.id }, data: { state: "published" } });
    const next = await db.draft.create({ data: draft });
    await db.draft.deleteMany({ where: { id: { in: [first.id, next.id] } } });
  });

  it("requires a namespace on publisher role assignments", async () => {
    await expect(db.roleAssignment.create({ data: { group: "g", role: "publisher" } })).rejects.toThrow();
    const reader = await db.roleAssignment.create({ data: { group: "g", role: "reader" } });
    await expect(db.roleAssignment.create({ data: { group: "g", role: "reader" } })).rejects.toThrow();
    await db.roleAssignment.delete({ where: { id: reader.id } });
  });

  it("lets the application role change ordinary tables", async () => {
    await asApplicationRole(async (client) => {
      await client.query("UPDATE settings SET contact = contact WHERE id = 1");
      await client.query("INSERT INTO domains (id, name, updated_at) VALUES ('migration-test', 'Migration test', now())");
      await client.query("DELETE FROM domains WHERE id = 'migration-test'");
    });
  });
});
