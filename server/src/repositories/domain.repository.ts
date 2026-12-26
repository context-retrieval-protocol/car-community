import { Prisma } from "../generated/prisma/client.js";
import type { VisibilityScope } from "../services/visibility.js";
import { BaseRepository } from "./base.repository.js";
import { CURRENT_VERSION_JOIN, visibleTo } from "./sql/visibility.js";

export interface DomainRow {
  id: string;
  name: string;
  description: string;
  /** Active and deprecated authorities in the domain that the scope may see. */
  authorityCount: number;
  sortName: string;
}

export class DomainRepository extends BaseRepository {
  /**
   * One page of domains with the authorities the scope may see in each. A caller with a reach is shown only the
   * domains one of those authorities names: the others are outside what it was given.
   */
  async list(scope: VisibilityScope, limit: number, after?: (string | number)[]): Promise<DomainRow[]> {
    const keyset = after ? Prisma.sql`(lower(d.name), d.id) > (${String(after[0])}, ${String(after[1])})` : Prisma.sql`TRUE`;
    return this.client.$queryRaw<DomainRow[]>`
      SELECT * FROM (
        SELECT d.id, d.name, d.description, lower(d.name) AS "sortName", ${DomainRepository.visibleCount(scope)} AS "authorityCount"
        FROM domains d
        WHERE ${keyset}
      ) listed
      WHERE ${scope.reach ? Prisma.sql`"authorityCount" > 0` : Prisma.sql`TRUE`}
      ORDER BY "sortName", id
      LIMIT ${BaseRepository.fetchSize(limit)}`;
  }

  /** The number of domains the scope is shown: every one, or for a caller with a reach those it has an authority in. */
  async count(scope: VisibilityScope): Promise<number> {
    if (!scope.reach) return this.client.domain.count();
    const rows = await this.client.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM domains d WHERE ${DomainRepository.visibleCount(scope)} > 0`;
    return rows[0]?.n ?? 0;
  }

  /** Active and deprecated authorities in domain d that the scope may see. */
  private static visibleCount(scope: VisibilityScope): Prisma.Sql {
    return Prisma.sql`(SELECT count(*)::int FROM authorities a ${CURRENT_VERSION_JOIN}
      WHERE a.registration IN ('active', 'deprecated')
        AND v.cad @> jsonb_build_object('domains', jsonb_build_array(jsonb_build_object('id', d.id)))
        AND ${visibleTo(scope, "a")})`;
  }

  async upsert(domain: { id: string; name: string; description: string }): Promise<void> {
    const data = { name: domain.name, description: domain.description };
    await this.client.domain.upsert({ where: { id: domain.id }, create: { id: domain.id, ...data }, update: data });
  }
}
