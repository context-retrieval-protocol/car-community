import { afterAll, describe, expect, it } from "vitest";
import type { DbClient } from "../../src/lib/db.js";
import type { RequestContext } from "../../src/lib/request-context.js";
import { AuditEventRepository } from "../../src/repositories/audit-event.repository.js";
import { AuditWriter } from "../../src/services/audit/audit-writer.js";
import { BaseService } from "../../src/services/base.service.js";
import { asApplicationRole, testDb } from "../support/database.js";
import { contextFor, signedIn } from "../support/fixtures.js";

const db = testDb();
afterAll(() => db.$disconnect());

/** A service with one change, to exercise BaseService.change against the real database. */
class DomainNamingService extends BaseService {
  constructor() {
    super({ db, audit: new AuditWriter(new AuditEventRepository(db)) });
  }
  rename(ctx: RequestContext, id: string, name: string, fail = false) {
    return this.change(ctx, async (tx: DbClient) => {
      const domain = await tx.domain.upsert({ where: { id }, create: { id, name, description: name }, update: { name } });
      if (fail) throw new Error("fails after writing");
      return { result: domain, audit: { action: "domain.renamed", subject: id, detail: { name } } };
    });
  }
}

describe("Audit log", () => {
  const service = new DomainNamingService();

  it("records a change with who, what and when, in the change's transaction (F25)", async () => {
    await service.rename(contextFor(signedIn("administrator", { subject: "kc|admin" })), "audit-test", "Audit test");
    const events = await db.auditEvent.findMany({ where: { subject: "audit-test" } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ actor: "kc|admin", action: "domain.renamed", detail: { name: "Audit test" } });
    expect(events[0]?.at).toBeInstanceOf(Date);
  });

  it("keeps neither the change nor its record when the change fails", async () => {
    await expect(service.rename(contextFor(), "audit-rollback", "Never", true)).rejects.toThrow("fails after writing");
    expect(await db.domain.findUnique({ where: { id: "audit-rollback" } })).toBeNull();
    expect(await db.auditEvent.count({ where: { subject: "audit-rollback" } })).toBe(0);
  });

  it("writes the record with the change's own transaction, never a separate connection", async () => {
    const writer = new AuditWriter(new AuditEventRepository(db));
    const used: DbClient[] = [];
    const record = writer.record.bind(writer);
    writer.record = async (tx, ctx, entry) => {
      used.push(tx);
      return record(tx, ctx, entry);
    };
    let workTx: DbClient | undefined;
    class Probe extends BaseService {
      constructor() {
        super({ db, audit: writer });
      }
      run(ctx: RequestContext) {
        return this.change(ctx, async (tx) => {
          workTx = tx;
          return { result: undefined, audit: { action: "probe.ran", subject: "audit-probe" } };
        });
      }
    }
    await new Probe().run(contextFor());
    expect(used).toHaveLength(1);
    expect(used[0]).toBe(workTx);
    expect(used[0]).not.toBe(db);
  });

  it.each([
    ["UPDATE", "UPDATE audit_events SET actor = 'someone else'"],
    ["DELETE", "DELETE FROM audit_events"],
    ["TRUNCATE", "TRUNCATE audit_events"],
  ])("refuses %s on audit_events for the application role (N9)", async (_verb, sql) => {
    await asApplicationRole(async (client) => {
      await expect(client.query(sql)).rejects.toThrow(/permission denied/);
    });
  });

  it("lets the application role add and read audit events", async () => {
    await asApplicationRole(async (client) => {
      await client.query("INSERT INTO audit_events (id, actor, action, subject) VALUES (gen_random_uuid(), 'test', 'test.added', 'audit-insert')");
      const { rows } = await client.query("SELECT count(*)::int AS n FROM audit_events WHERE subject = 'audit-insert'");
      expect(rows[0].n).toBe(1);
    });
  });
});
