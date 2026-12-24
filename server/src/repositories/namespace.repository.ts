import { Prisma } from "../generated/prisma/client.js";
import { BaseRepository } from "./base.repository.js";

export type NamespaceState = "pending" | "verified" | "failed";
export type NamespaceCheckResult = "found" | "missing" | "mismatch" | "lookup_failed";

export interface NamespaceRow {
  name: string;
  state: NamespaceState;
  challengeName: string;
  challengeValue: string;
  verifiedAt: Date | null;
  lastCheckedAt: Date | null;
  lastCheckResult: NamespaceCheckResult | null;
  /** Groups holding the publisher role for this namespace. */
  publisherGroups: string[];
  /** Every identifier registered under it, withdrawn ones included. */
  authorityCount: number;
}

export class NamespaceRepository extends BaseRepository {
  /** The names of verified namespaces, for the daily recheck. */
  async verifiedNames(): Promise<string[]> {
    const rows = await this.client.namespace.findMany({ where: { state: "verified" }, select: { name: true }, orderBy: { name: "asc" } });
    return rows.map((r) => r.name);
  }

  async exists(name: string): Promise<boolean> {
    return (await this.client.namespace.count({ where: { name } })) > 0;
  }

  /** Adds a namespace awaiting proof of control. */
  async addPending(name: string, challenge: { name: string; value: string }): Promise<void> {
    await this.client.namespace.create({ data: { name, state: "pending", challengeName: challenge.name, challengeValue: challenge.value } });
  }

  /** One page of namespaces by name; only the given ones when a list is passed. */
  async list(only: readonly string[] | undefined, limit: number, after?: string): Promise<NamespaceRow[]> {
    return this.client.$queryRaw<NamespaceRow[]>`
      ${this.select()}
      WHERE ${only ? Prisma.sql`n.name = ANY(${[...only]}::text[])` : Prisma.sql`TRUE`} AND ${after ? Prisma.sql`n.name > ${after}` : Prisma.sql`TRUE`}
      ORDER BY n.name
      LIMIT ${BaseRepository.fetchSize(limit)}`;
  }

  async count(only: readonly string[] | undefined): Promise<number> {
    return this.client.namespace.count(only ? { where: { name: { in: [...only] } } } : undefined);
  }

  async find(name: string): Promise<NamespaceRow | undefined> {
    const rows = await this.client.$queryRaw<NamespaceRow[]>`${this.select()} WHERE n.name = ${name}`;
    return rows[0];
  }

  async recordCheck(name: string, check: { state: NamespaceState; result: NamespaceCheckResult; verifiedAt: Date | null; at: Date }): Promise<void> {
    await this.client.namespace.update({
      where: { name },
      data: { state: check.state, lastCheckResult: check.result, verifiedAt: check.verifiedAt, lastCheckedAt: check.at },
    });
  }

  private select(): Prisma.Sql {
    return Prisma.sql`
      SELECT n.name, n.state::text AS state, n.challenge_name AS "challengeName", n.challenge_value AS "challengeValue",
        n.verified_at AS "verifiedAt", n.last_checked_at AS "lastCheckedAt", n.last_check_result::text AS "lastCheckResult",
        COALESCE((SELECT array_agg(r."group" ORDER BY r."group") FROM role_assignments r WHERE r.namespace = n.name AND r.role = 'publisher'), ARRAY[]::text[]) AS "publisherGroups",
        (SELECT count(*)::int FROM authorities a WHERE a.namespace = n.name) AS "authorityCount"
      FROM namespaces n`;
  }
}
