import { afterAll, describe, expect, it } from "vitest";
import { asApplicationRole, testDb } from "../support/database.js";

const db = testDb();
afterAll(() => db.$disconnect());

describe("Migrations", () => {
  it("create the ten tables of the data model, the rate-limit table and the sign-in tables", async () => {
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
      "rate_limits",
      "role_assignments",
      "sessions",
      "settings",
      "sign_in_requests",
      "verifications",
    ]);
  });

  it("holds exactly one settings row, defaulting to review on and anonymous discovery off", async () => {
    expect(await db.settings.count()).toBe(1);
    const defaults = await db.$queryRaw<{ column_name: string; column_default: string }[]>`
      SELECT column_name, column_default FROM information_schema.columns
      WHERE table_name = 'settings' AND column_name IN ('review_required', 'anonymous_discovery', 'endpoint_checks')
      ORDER BY column_name`;
    expect(defaults).toEqual([
      { column_name: "anonymous_discovery", column_default: "false" },
      { column_name: "endpoint_checks", column_default: "true" },
      { column_name: "review_required", column_default: "true" },
    ]);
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
      await client.query("INSERT INTO sessions (token_hash, subject, groups, expires_at) VALUES (repeat('0', 64), 's', '{}', now())");
      await client.query("DELETE FROM sessions WHERE token_hash = repeat('0', 64)");
      await client.query("INSERT INTO sign_in_requests (state, code_verifier, nonce, return_to, expires_at) VALUES ('m', 'v', 'n', '/', now())");
      await client.query("DELETE FROM sign_in_requests WHERE state = 'm'");
    });
  });
});
