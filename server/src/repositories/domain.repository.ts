import { Prisma } from "../generated/prisma/client.js";
import type { VisibilityScope } from "../services/visibility.js";
import { BaseRepository } from "./base.repository.js";
import { CURRENT_VERSION_JOIN, visibleTo } from "./sql/visibility.js";

export interface DomainRow {
  id: string;
  name: string;
  description: string | null;
  /** Active and deprecated authorities in the domain that the scope may see. */
  authorityCount: number;
  sortName: string;
}

export class DomainRepository extends BaseRepository {
  async list(scope: VisibilityScope, limit: number, after?: (string | number)[]): Promise<DomainRow[]> {
    const keyset = after ? Prisma.sql`(lower(d.name), d.id) > (${String(after[0])}, ${String(after[1])})` : Prisma.sql`TRUE`;
    return this.client.$queryRaw<DomainRow[]>`
      SELECT d.id, d.name, d.description, lower(d.name) AS "sortName",
        (SELECT count(*)::int FROM authorities a ${CURRENT_VERSION_JOIN}
          WHERE a.registration IN ('active', 'deprecated')
            AND v.cad @> jsonb_build_object('domains', jsonb_build_array(jsonb_build_object('id', d.id)))
            AND ${visibleTo(scope, "a")}) AS "authorityCount"
      FROM domains d
      WHERE ${keyset}
      ORDER BY lower(d.name), d.id
      LIMIT ${BaseRepository.fetchSize(limit)}`;
  }

  async count(): Promise<number> {
    return this.client.domain.count();
  }

  async upsert(domain: { id: string; name: string; description?: string }): Promise<void> {
    const data = { name: domain.name, description: domain.description ?? null };
    await this.client.domain.upsert({ where: { id: domain.id }, create: { id: domain.id, ...data }, update: data });
  }
}
