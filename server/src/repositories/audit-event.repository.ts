import type { Prisma } from "../generated/prisma/client.js";
import { BaseRepository } from "./base.repository.js";

export interface NewAuditEvent {
  actor: string;
  action: string;
  subject: string;
  detail?: Prisma.InputJsonValue;
}

/** audit_events is append-only (N9): this repository can add and read, never change or remove. */
export class AuditEventRepository extends BaseRepository {
  async append(event: NewAuditEvent): Promise<void> {
    await this.client.auditEvent.create({ data: event });
  }
}
