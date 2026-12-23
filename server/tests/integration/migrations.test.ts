import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { DeclaredCad } from "../../src/lib/cad/declared-cad.js";
import { upgradeStoredCads } from "../../src/lib/cad/stored-cad-upgrade.js";
import { Contracts } from "../../src/lib/contracts.js";
import { asApplicationRole, testDb } from "../support/database.js";
import { TEST_ENV } from "../support/env.js";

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
      await client.query("INSERT INTO domains (id, name, description, updated_at) VALUES ('urn:car:domain:migration-test', 'Migration test', 'Test', now())");
      await client.query("DELETE FROM domains WHERE id = 'urn:car:domain:migration-test'");
      await client.query("INSERT INTO sessions (token_hash, subject, groups, expires_at) VALUES (repeat('0', 64), 's', '{}', now())");
      await client.query("DELETE FROM sessions WHERE token_hash = repeat('0', 64)");
      await client.query("INSERT INTO sign_in_requests (state, code_verifier, nonce, return_to, expires_at) VALUES ('m', 'v', 'n', '/', now())");
      await client.query("DELETE FROM sign_in_requests WHERE state = 'm'");
    });
  });

  it("has the registration and operational states of the specification's CAD (CAR 8.5)", async () => {
    const values = async (type: string) =>
      (await db.$queryRawUnsafe<{ v: string }[]>(`SELECT unnest(enum_range(NULL::${type}))::text AS v`)).map((r) => r.v);
    expect(await values("registration_status")).toEqual(["pending", "active", "suspended", "deprecated", "withdrawn"]);
    expect(await values("operation_status")).toEqual(["available", "unavailable", "degraded", "unknown"]);
  });

  it("records what a namespace check found", async () => {
    const values = await db.$queryRawUnsafe<{ v: string }[]>("SELECT unnest(enum_range(NULL::namespace_check_result))::text AS v");
    expect(values.map((r) => r.v)).toEqual(["found", "missing", "mismatch", "lookup_failed"]);
  });

  it("requires a description on every domain (CAR informationDomain)", async () => {
    await expect(db.$executeRaw`INSERT INTO domains (id, name, updated_at) VALUES ('urn:car:domain:no-description', 'x', now())`).rejects.toThrow();
  });

  it("converts CADs stored before CAR schema 0.10, once, keeping each version's number", async () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const old = JSON.parse(readFileSync(join(here, "..", "fixtures", "cad-before-0.10", "acme-security.json"), "utf8")).cad;
    const authorityId = "urn:car:upgrade.example:security";
    const cad = { ...old, authorityId };
    const owner = new pg.Client({ connectionString: TEST_ENV.DATABASE_MIGRATION_URL });
    await owner.connect();
    try {
      await owner.query("INSERT INTO namespaces (name, challenge_name, challenge_value) VALUES ('upgrade.example', 'c', 'v')");
      const { rows } = await owner.query<{ id: string }>(
        `INSERT INTO authorities (id, authority_id, namespace, current_version, origin_registry, updated_at)
         VALUES (gen_random_uuid(), $1, 'upgrade.example', 2, 'https://registry.test', now()) RETURNING id`,
        [authorityId],
      );
      const ref = rows[0]!.id;
      for (const version of [1, 2]) {
        await owner.query("INSERT INTO authority_versions (id, authority_ref, version, cad, published_by) VALUES (gen_random_uuid(), $1, $2, $3, 'test')", [ref, version, cad]);
      }
      await owner.query("INSERT INTO drafts (id, authority_id, cad, created_by, updated_at) VALUES (gen_random_uuid(), $1, $2, 'test', now())", [authorityId, cad]);

      expect(await upgradeStoredCads(owner)).toEqual({ versions: 2, drafts: 1 });
      const stored = await owner.query<{ version: number; cad: unknown }>("SELECT version, cad FROM authority_versions WHERE authority_ref = $1 ORDER BY version", [ref]);
      expect(stored.rows.map((r) => r.version)).toEqual([1, 2]);
      for (const row of stored.rows) expect(DeclaredCad.check(Contracts.instance(), row.cad)).toEqual([]);
      const draft = await owner.query<{ cad: unknown }>("SELECT cad FROM drafts WHERE authority_id = $1", [authorityId]);
      expect(DeclaredCad.check(Contracts.instance(), draft.rows[0]!.cad)).toEqual([]);
      // Run again: nothing is left to convert.
      expect(await upgradeStoredCads(owner)).toEqual({ versions: 0, drafts: 0 });
    } finally {
      await owner.query("DELETE FROM drafts WHERE authority_id = $1", [authorityId]);
      await owner.query("DELETE FROM authority_versions WHERE authority_ref IN (SELECT id FROM authorities WHERE authority_id = $1)", [authorityId]);
      await owner.query("DELETE FROM authorities WHERE authority_id = $1", [authorityId]);
      await owner.query("DELETE FROM namespaces WHERE name = 'upgrade.example'");
      await owner.end();
    }
  });
});
