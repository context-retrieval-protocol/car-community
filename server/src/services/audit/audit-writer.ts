import type { Prisma } from "../../generated/prisma/client.js";
import type { DbClient } from "../../lib/db.js";
import type { RequestContext } from "../../lib/request-context.js";
import type { AuditEventRepository } from "../../repositories/audit-event.repository.js";

/** One change, as the audit log records it (F25): who is taken from the request context, when by the database. */
export interface AuditEntry {
  /** What happened, as a dotted verb: draft.submitted, authority.withdrawn, settings.changed. */
  action: string;
  /** What it happened to: an authority identifier, draft id, namespace or "settings". */
  subject: string;
  detail?: Prisma.InputJsonValue;
}

export class AuditWriter {
  constructor(private readonly events: AuditEventRepository) {}

  /** Records the entry inside the given transaction, so the change and its record commit together. */
  async record(tx: DbClient, ctx: RequestContext, entry: AuditEntry): Promise<void> {
    await this.events.in(tx).append({
      actor: ctx.caller.actor,
      ...(ctx.caller.isAnonymous ? {} : { actorName: ctx.caller.displayName }),
      ...entry,
      ...(entry.detail === undefined ? {} : { detail: entry.detail }),
    });
  }
}
