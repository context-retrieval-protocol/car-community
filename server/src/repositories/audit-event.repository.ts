import { Prisma } from "../generated/prisma/client.js";
import { BaseRepository } from "./base.repository.js";
import { CURRENT_VERSION_JOIN } from "./sql/visibility.js";

export interface NewAuditEvent {
  actor: string;
  actorName?: string;
  action: string;
  subject: string;
  detail?: Prisma.InputJsonValue;
}

export interface AuditRow {
  id: string;
  at: Date;
  actor: string;
  actorName: string | null;
  action: string;
  subject: string;
  /** The authority's current name, when the subject is an authority. */
  subjectName: string | null;
  detail: unknown;
}

/** Which audit events a search wants. Every criterion given must match. */
export interface AuditFilter {
  /** Text found in the actor, its name, the subject or the authority's name. */
  q?: string;
  /** Action prefixes, any of which matches (a group such as verified: verification.). */
  actionPrefixes?: string[];
  action?: string;
  actor?: string;
  subject?: string;
  from?: Date;
  to?: Date;
}

/** audit_events is append-only (N9): this repository adds and reads; only car_prune_audit_events() removes, by age. */
export class AuditEventRepository extends BaseRepository {
  async append(event: NewAuditEvent): Promise<void> {
    await this.client.auditEvent.create({ data: event });
  }

  /** Events newest first, with the subject's authority name. Only administrators read the log, and they see every authority. */
  async list(filter: AuditFilter, limit: number, after?: { at: string; id: string }): Promise<AuditRow[]> {
    const conditions = this.conditions(filter);
    if (after) conditions.push(Prisma.sql`(e.at < ${after.at}::timestamptz OR (e.at = ${after.at}::timestamptz AND e.id < ${after.id}::uuid))`);
    return this.client.$queryRaw<AuditRow[]>`
      SELECT e.id, e.at, e.actor, e.actor_name AS "actorName", e.action, e.subject, e.detail, named.name AS "subjectName"
      ${this.from()}
      WHERE ${Prisma.join(conditions, " AND ")}
      ORDER BY e.at DESC, e.id DESC
      LIMIT ${limit}`;
  }

  async count(filter: AuditFilter): Promise<number> {
    const rows = await this.client.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n ${this.from()} WHERE ${Prisma.join(this.conditions(filter), " AND ")}`;
    return rows[0]?.n ?? 0;
  }

  /** Removes the events older than the retention period in settings (N9); returns how many. */
  async prune(): Promise<number> {
    const rows = await this.client.$queryRaw<{ removed: number }[]>`SELECT car_prune_audit_events() AS removed`;
    return rows[0]?.removed ?? 0;
  }

  /** The events, joined to the current name of the authority each is about. */
  private from(): Prisma.Sql {
    return Prisma.sql`
      FROM audit_events e
      LEFT JOIN LATERAL (
        SELECT v.cad ->> 'name' AS name
        FROM authorities a ${CURRENT_VERSION_JOIN}
        WHERE a.authority_id = e.subject
      ) named ON TRUE`;
  }

  private conditions(filter: AuditFilter): Prisma.Sql[] {
    const out: Prisma.Sql[] = [Prisma.sql`TRUE`];
    if (filter.q) {
      const like = `%${filter.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      out.push(Prisma.sql`(e.actor ILIKE ${like} OR e.actor_name ILIKE ${like} OR e.subject ILIKE ${like} OR named.name ILIKE ${like})`);
    }
    if (filter.actionPrefixes?.length) out.push(Prisma.sql`(${Prisma.join(filter.actionPrefixes.map((p) => Prisma.sql`e.action LIKE ${`${p}%`}`), " OR ")})`);
    if (filter.action) out.push(Prisma.sql`e.action = ${filter.action}`);
    if (filter.actor) out.push(Prisma.sql`e.actor = ${filter.actor}`);
    if (filter.subject) out.push(Prisma.sql`e.subject = ${filter.subject}`);
    if (filter.from) out.push(Prisma.sql`e.at >= ${filter.from}`);
    if (filter.to) out.push(Prisma.sql`e.at < ${filter.to}`);
    return out;
  }
}
