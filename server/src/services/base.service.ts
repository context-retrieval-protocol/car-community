import type { PrismaClient } from "../generated/prisma/client.js";
import type { DbClient } from "../lib/db.js";
import type { RequestContext } from "../lib/request-context.js";
import type { AuditEntry, AuditWriter } from "./audit/audit-writer.js";

export interface ServiceDependencies {
  db: PrismaClient;
  audit: AuditWriter;
}

/**
 * Services hold every rule. Reads use the database directly through repositories; every change goes through
 * change(), which runs it in one transaction together with its audit record, so no change can go unrecorded.
 */
export abstract class BaseService {
  protected readonly db: PrismaClient;
  private readonly audit: AuditWriter;

  protected constructor(deps: ServiceDependencies) {
    this.db = deps.db;
    this.audit = deps.audit;
  }

  /**
   * Runs work in a transaction and records the audit entry it returns in the same transaction. The entry is decided
   * by the work, because only the work knows the outcome (the new version number, the id that was made).
   */
  protected async change<T>(ctx: RequestContext, work: (tx: DbClient) => Promise<{ result: T; audit: AuditEntry }>): Promise<T> {
    return this.db.$transaction(async (tx) => {
      const { result, audit } = await work(tx);
      await this.audit.record(tx, ctx, audit);
      return result;
    });
  }
}
