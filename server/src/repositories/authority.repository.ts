import { Prisma } from "../generated/prisma/client.js";
import type { VisibilityScope } from "../services/visibility.js";
import { BaseRepository } from "./base.repository.js";
import { CURRENT_VERSION_JOIN, visibleTo } from "./sql/visibility.js";

export type RegistrationStatus = "active" | "deprecated" | "withdrawn";

/** An authority with the CAD of one of its versions. */
export interface AuthorityRow {
  ref: string;
  authorityId: string;
  namespace: string;
  registration: RegistrationStatus;
  operation: "available" | "unavailable";
  statusReason: string | null;
  replacedBy: string | null;
  plannedWithdrawal: Date | null;
  visibilityLevel: "public" | "signed_in" | "groups";
  visibilityGroups: string[];
  currentVersion: number;
  /** The version whose CAD this row carries. */
  version: number;
  cad: Record<string, unknown>;
  originType: "direct" | "aggregated";
  originRegistry: string;
  originRetrievedAt: Date | null;
  updatedAt: Date;
  /** CAD fields a text query matched; empty without one. */
  matchedOn: string[];
  /** The name as the database orders it (search results only). */
  sortName?: string;
}

export interface AuthorityFilter {
  query?: string;
  domain?: string;
  authorityId?: string;
  mcpVersion?: string;
  crpVersion?: string;
  registration: RegistrationStatus[];
  operation?: "available" | "unavailable";
  definitionCategory?: string;
  verifiedClaim?: string;
}

export type AuthoritySort = "name" | "-lastUpdated";

export interface VerificationRow {
  id: string;
  authorityRef: string;
  claim: string;
  basis: string;
  verifiedBy: string;
  verifiedAt: Date;
  expiresAt: Date | null;
  cadVersion: number;
}

export interface VersionRow {
  version: number;
  publishedAt: Date;
  publishedBy: string;
  changedFields: string[];
}

export interface EndpointCheckRow {
  endpointId: string;
  result: "reachable" | "unreachable" | "version_mismatch";
  checkedAt: Date;
  detail: string | null;
}

const COLUMNS = Prisma.sql`
  a.id AS "ref", a.authority_id AS "authorityId", a.namespace, a.registration::text AS registration,
  a.operation::text AS operation, a.status_reason AS "statusReason", a.replaced_by AS "replacedBy",
  a.planned_withdrawal AS "plannedWithdrawal",
  replace(a.visibility_level::text, '-', '_') AS "visibilityLevel", a.visibility_groups AS "visibilityGroups",
  a.current_version AS "currentVersion", v.version, v.cad, a.origin_type::text AS "originType",
  a.origin_registry AS "originRegistry", a.origin_retrieved_at AS "originRetrievedAt", a.updated_at AS "updatedAt"`;

/** Verifications that count now: not revoked and not expired. */
const ACTIVE_VERIFICATION = Prisma.sql`ver.revoked_at IS NULL AND (ver.expires_at IS NULL OR ver.expires_at > now())`;

/** Authorities and their versions, verifications and endpoint checks. All discovery queries live here. */
export class AuthorityRepository extends BaseRepository {
  /** One page of authorities matching the filter that the scope may see, in the requested order. */
  async search(filter: AuthorityFilter, scope: VisibilityScope, sort: AuthoritySort, limit: number, after?: (string | number)[]): Promise<AuthorityRow[]> {
    const conditions = [...this.conditions(filter), visibleTo(scope, "a")];
    if (after) conditions.push(this.keyset(sort, after));
    const matched = filter.query
      ? Prisma.sql`car_search_matches(v.cad, websearch_to_tsquery('english', ${filter.query}))`
      : Prisma.sql`ARRAY[]::text[]`;
    const order = sort === "name" ? Prisma.sql`lower(v.cad ->> 'name'), a.authority_id` : Prisma.sql`a.updated_at DESC, a.authority_id`;
    return this.client.$queryRaw<AuthorityRow[]>`
      SELECT ${COLUMNS}, ${matched} AS "matchedOn", lower(v.cad ->> 'name') AS "sortName"
      FROM authorities a ${CURRENT_VERSION_JOIN}
      WHERE ${Prisma.join(conditions, " AND ")}
      ORDER BY ${order}
      LIMIT ${BaseRepository.fetchSize(limit)}`;
  }

  async count(filter: AuthorityFilter, scope: VisibilityScope): Promise<number> {
    const rows = await this.client.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM authorities a ${CURRENT_VERSION_JOIN}
      WHERE ${Prisma.join([...this.conditions(filter), visibleTo(scope, "a")], " AND ")}`;
    return rows[0]?.n ?? 0;
  }

  /** The sort key of a row, as the cursor carries it. */
  static sortKey(row: AuthorityRow, sort: AuthoritySort): (string | number)[] {
    return sort === "name" ? [row.sortName ?? "", row.authorityId] : [row.updatedAt.toISOString(), row.authorityId];
  }

  /** An authority with the CAD of the given version, or the current one. Visibility is the caller's to check. */
  async find(authorityId: string, version?: number): Promise<AuthorityRow | undefined> {
    const join = version === undefined ? CURRENT_VERSION_JOIN : Prisma.sql`JOIN authority_versions v ON v.authority_ref = a.id AND v.version = ${version}`;
    const rows = await this.client.$queryRaw<AuthorityRow[]>`
      SELECT ${COLUMNS}, ARRAY[]::text[] AS "matchedOn" FROM authorities a ${join} WHERE a.authority_id = ${authorityId}`;
    return rows[0];
  }

  /** Published versions, newest first. */
  async versions(authorityRef: string, limit: number, beforeVersion?: number): Promise<VersionRow[]> {
    const before = beforeVersion === undefined ? Prisma.sql`TRUE` : Prisma.sql`version < ${beforeVersion}`;
    return this.client.$queryRaw<VersionRow[]>`
      SELECT version, published_at AS "publishedAt", published_by AS "publishedBy", changed_fields AS "changedFields"
      FROM authority_versions WHERE authority_ref = ${authorityRef}::uuid AND ${before}
      ORDER BY version DESC LIMIT ${BaseRepository.fetchSize(limit)}`;
  }

  async versionCount(authorityRef: string): Promise<number> {
    return this.client.authorityVersion.count({ where: { authorityRef } });
  }

  /**
   * Verifications that count, by authority. With a version, only those recorded for that version; without one, every
   * verification still in force (a verification stays with later versions until a change drops it, F21).
   */
  async verifications(authorityRefs: string[], version?: number): Promise<Map<string, VerificationRow[]>> {
    const byVersion = version === undefined ? Prisma.sql`TRUE` : Prisma.sql`ver.cad_version = ${version}`;
    const rows = authorityRefs.length
      ? await this.client.$queryRaw<VerificationRow[]>`
          SELECT ver.id, ver.authority_ref AS "authorityRef", ver.claim::text AS claim, ver.basis, ver.verified_by AS "verifiedBy",
                 ver.verified_at AS "verifiedAt", ver.expires_at AS "expiresAt", ver.cad_version AS "cadVersion"
          FROM verifications ver
          WHERE ver.authority_ref = ANY(${authorityRefs}::uuid[]) AND ${ACTIVE_VERIFICATION} AND ${byVersion}
          ORDER BY ver.verified_at, ver.id`
      : [];
    const out = new Map<string, VerificationRow[]>();
    for (const row of rows) out.set(row.authorityRef, [...(out.get(row.authorityRef) ?? []), row]);
    return out;
  }

  async endpointChecks(authorityRef: string): Promise<EndpointCheckRow[]> {
    return this.client.$queryRaw<EndpointCheckRow[]>`
      SELECT endpoint_id AS "endpointId", replace(result::text, '-', '_') AS result, checked_at AS "checkedAt", detail
      FROM endpoint_checks WHERE authority_ref = ${authorityRef}::uuid ORDER BY endpoint_id`;
  }

  private conditions(filter: AuthorityFilter): Prisma.Sql[] {
    const out: Prisma.Sql[] = [Prisma.sql`a.registration::text = ANY(${filter.registration}::text[])`];
    // Containment on the whole CAD uses the jsonb_path_ops index.
    const contains = (value: object) => Prisma.sql`v.cad @> ${JSON.stringify(value)}::jsonb`;
    if (filter.query) out.push(Prisma.sql`car_search_document(v.cad) @@ websearch_to_tsquery('english', ${filter.query})`);
    if (filter.authorityId) out.push(Prisma.sql`a.authority_id = ${filter.authorityId}`);
    if (filter.operation) out.push(Prisma.sql`a.operation::text = ${filter.operation}`);
    if (filter.domain) out.push(contains({ domains: [{ id: filter.domain }] }));
    if (filter.mcpVersion) out.push(contains({ protocolSupport: { mcp: [filter.mcpVersion] } }));
    if (filter.crpVersion) out.push(contains({ protocolSupport: { crp: [filter.crpVersion] } }));
    if (filter.definitionCategory) out.push(contains({ semanticModel: { definitionCategories: [filter.definitionCategory] } }));
    if (filter.verifiedClaim) {
      out.push(Prisma.sql`EXISTS (SELECT 1 FROM verifications ver WHERE ver.authority_ref = a.id AND ver.claim::text = ${filter.verifiedClaim} AND ${ACTIVE_VERIFICATION})`);
    }
    return out;
  }

  private keyset(sort: AuthoritySort, after: (string | number)[]): Prisma.Sql {
    const [first, id] = after.map(String);
    if (sort === "name") return Prisma.sql`(lower(v.cad ->> 'name'), a.authority_id) > (${first}, ${id})`;
    return Prisma.sql`(a.updated_at < ${first}::timestamptz OR (a.updated_at = ${first}::timestamptz AND a.authority_id > ${id}))`;
  }
}

export interface NewAuthority {
  authorityId: string;
  namespace: string;
  registration: RegistrationStatus;
  operation: "available" | "unavailable";
  statusReason?: string;
  replacedBy?: string;
  visibilityLevel: "public" | "signed_in" | "groups";
  visibilityGroups: string[];
  originRegistry: string;
  cad: Prisma.InputJsonValue;
  publishedBy: string;
}

export interface StatusChange {
  registration: RegistrationStatus;
  operation: "available" | "unavailable";
  statusReason: string | null;
  replacedBy: string | null;
}

/** Writes: publication of versions and status changes. Each runs inside the calling service's transaction. */
export class AuthorityWriter extends BaseRepository {
  /** Registers a new authority with its first version. Returns its row id. */
  async create(input: NewAuthority): Promise<string> {
    const { cad, publishedBy, ...authority } = input;
    const created = await this.client.authority.create({
      data: { ...authority, currentVersion: 1, versions: { create: { version: 1, cad, publishedBy, changedFields: [] } } },
      select: { id: true },
    });
    return created.id;
  }

  /** Publishes the next version and makes it current. Earlier versions are never changed (F14). */
  async publish(authorityRef: string, version: number, cad: Prisma.InputJsonValue, publishedBy: string, changedFields: string[]): Promise<void> {
    await this.client.authorityVersion.create({ data: { authorityRef, version, cad, publishedBy, changedFields } });
    await this.client.authority.update({ where: { id: authorityRef }, data: { currentVersion: version } });
  }

  async setStatus(authorityRef: string, status: StatusChange): Promise<void> {
    await this.client.authority.update({ where: { id: authorityRef }, data: status });
  }

  async setVisibility(authorityRef: string, level: "public" | "signed_in" | "groups", groups: string[]): Promise<void> {
    await this.client.authority.update({ where: { id: authorityRef }, data: { visibilityLevel: level, visibilityGroups: groups } });
  }
}
