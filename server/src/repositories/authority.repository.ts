import { Prisma, type VerificationClaim } from "../generated/prisma/client.js";
import type { VisibilityScope } from "../services/visibility.js";
import { BaseRepository } from "./base.repository.js";
import { DEFINITION_INDEX } from "../lib/cad/declared-cad.js";
import { CURRENT_VERSION_JOIN, visibleTo } from "./sql/visibility.js";

export type RegistrationStatus = "pending" | "active" | "suspended" | "deprecated" | "withdrawn";
export type OperationStatus = "available" | "unavailable" | "degraded" | "unknown";
export type VerificationState = "not-verified" | "pending" | "verified" | "rejected" | "expired";

/** An authority with the CAD of one of its versions. */
export interface AuthorityRow {
  ref: string;
  authorityId: string;
  namespace: string;
  registration: RegistrationStatus;
  operation: OperationStatus;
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
  createdAt: Date;
  updatedAt: Date;
  /** The name as the database orders it (search results only). */
  sortName?: string;
}

/**
 * Discovery criteria (CAR 13.9.1). Within one list any value matches; different criteria must all match. The last
 * three are REST-only additions.
 */
export interface AuthorityFilter {
  query?: string;
  authorityIds?: string[];
  domains?: string[];
  resourceTypeIds?: string[];
  relationshipTypeIds?: string[];
  capabilityIds?: string[];
  mcpVersions?: string[];
  crpVersions?: string[];
  registration: RegistrationStatus[];
  verificationStates?: VerificationState[];
  operation?: OperationStatus[];
  definitionCategory?: string;
  verifiedClaim?: string;
  namespaces?: string[];
}

/** Two active authorities in one namespace that claim the same domain (decision 10). */
export interface Overlap {
  authorityId: string;
  otherAuthorityId: string;
  domainId: string;
  namespace: string;
}

export type AuthoritySort = "name" | "-updatedAt";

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
  publishedByName: string | null;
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
  a.origin_registry AS "originRegistry", a.origin_retrieved_at AS "originRetrievedAt", a.created_at AS "createdAt",
  a.updated_at AS "updatedAt"`;

/** Verifications that count now: not revoked and not expired. */
/** Claims as the API spells them (publisher-identity) and as the Prisma client names them (publisher_identity). */
const claimToDb = (claim: string) => claim.replaceAll("-", "_") as VerificationClaim;
const claimFromDb = (claim: string) => claim.replaceAll("_", "-");

const ACTIVE_VERIFICATION = Prisma.sql`ver.revoked_at IS NULL AND (ver.expires_at IS NULL OR ver.expires_at > now())`;

/** Authorities and their versions, verifications and endpoint checks. All discovery queries live here. */
export class AuthorityRepository extends BaseRepository {
  /** One page of authorities matching the filter that the scope may see, in the requested order. */
  async search(filter: AuthorityFilter, scope: VisibilityScope, sort: AuthoritySort, limit: number, after?: (string | number)[]): Promise<AuthorityRow[]> {
    const conditions = [...this.conditions(filter), visibleTo(scope, "a")];
    if (after) conditions.push(this.keyset(sort, after));
    const order = sort === "name" ? Prisma.sql`lower(v.cad ->> 'name'), a.authority_id` : Prisma.sql`a.updated_at DESC, a.authority_id`;
    return this.client.$queryRaw<AuthorityRow[]>`
      ${AuthorityRepository.textMatches(filter)}
      SELECT ${COLUMNS}, lower(v.cad ->> 'name') AS "sortName"
      FROM authorities a ${CURRENT_VERSION_JOIN}
      WHERE ${Prisma.join(conditions, " AND ")}
      ORDER BY ${order}
      LIMIT ${BaseRepository.fetchSize(limit)}`;
  }

  async count(filter: AuthorityFilter, scope: VisibilityScope): Promise<number> {
    const rows = await this.client.$queryRaw<{ n: number }[]>`
      ${AuthorityRepository.textMatches(filter)}
      SELECT count(*)::int AS n FROM authorities a ${CURRENT_VERSION_JOIN}
      WHERE ${Prisma.join([...this.conditions(filter), visibleTo(scope, "a")], " AND ")}`;
    return rows[0]?.n ?? 0;
  }

  /**
   * The versions a text search matches, found once through the search index (authority_versions_search). Written
   * into the join instead, the planner checks the search document row by row: 500 ms at 10,000 authorities, against
   * 20 ms this way (N1).
   */
  private static textMatches(filter: AuthorityFilter): Prisma.Sql {
    if (!filter.query) return Prisma.empty;
    return Prisma.sql`WITH text_matches AS MATERIALIZED (
        SELECT id FROM authority_versions WHERE car_search_document(cad) @@ websearch_to_tsquery('english', ${filter.query})
      )`;
  }

  /** The sort key of a row, as the cursor carries it. */
  static sortKey(row: AuthorityRow, sort: AuthoritySort): (string | number)[] {
    return sort === "name" ? [row.sortName ?? "", row.authorityId] : [row.updatedAt.toISOString(), row.authorityId];
  }

  /** An authority with the CAD of the given version, or the current one. Visibility is the caller's to check. */
  async find(authorityId: string, version?: number): Promise<AuthorityRow | undefined> {
    const join = version === undefined ? CURRENT_VERSION_JOIN : Prisma.sql`JOIN authority_versions v ON v.authority_ref = a.id AND v.version = ${version}`;
    const rows = await this.client.$queryRaw<AuthorityRow[]>`
      SELECT ${COLUMNS} FROM authorities a ${join} WHERE a.authority_id = ${authorityId}`;
    return rows[0];
  }

  /** Published versions, newest first. */
  async versions(authorityRef: string, limit: number, beforeVersion?: number): Promise<VersionRow[]> {
    const before = beforeVersion === undefined ? Prisma.sql`TRUE` : Prisma.sql`version < ${beforeVersion}`;
    return this.client.$queryRaw<VersionRow[]>`
      SELECT version, published_at AS "publishedAt", published_by AS "publishedBy", published_by_name AS "publishedByName", changed_fields AS "changedFields"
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

  /** Identifiers of every authority still offered for connection (not withdrawn), for the hourly endpoint checks. */
  async checkableIds(): Promise<string[]> {
    const rows = await this.client.authority.findMany({ where: { registration: { not: "withdrawn" } }, select: { authorityId: true }, orderBy: { authorityId: "asc" } });
    return rows.map((r) => r.authorityId);
  }

  /**
   * Active authorities in a namespace, other than the one named, whose current CAD claims one of the domains: the
   * "same space" of decision 10.
   */
  async activeDomainHolders(namespace: string, domainIds: string[], except: string): Promise<{ authorityId: string; domainId: string }[]> {
    if (!domainIds.length) return [];
    return this.client.$queryRaw<{ authorityId: string; domainId: string }[]>`
      SELECT a.authority_id AS "authorityId", d ->> 'id' AS "domainId"
      FROM authorities a ${CURRENT_VERSION_JOIN} CROSS JOIN jsonb_array_elements(v.cad -> 'domains') d
      WHERE a.namespace = ${namespace} AND a.registration = 'active' AND a.authority_id <> ${except}
        AND d ->> 'id' = ANY(${domainIds}::text[])
      ORDER BY 1, 2`;
  }

  /** Authorities still offered for connection (not withdrawn), other than the one named, that list one of the endpoint addresses. */
  async endpointUsers(uris: string[], except: string): Promise<{ authorityId: string; uri: string }[]> {
    if (!uris.length) return [];
    return this.client.$queryRaw<{ authorityId: string; uri: string }[]>`
      SELECT a.authority_id AS "authorityId", e ->> 'uri' AS uri
      FROM authorities a ${CURRENT_VERSION_JOIN} CROSS JOIN jsonb_array_elements(v.cad -> 'mcpEndpoints') e
      WHERE a.registration <> 'withdrawn' AND a.authority_id <> ${except} AND e ->> 'uri' = ANY(${uris}::text[])
      ORDER BY 1, 2`;
  }

  /**
   * Overlaps of the given active authorities with others the scope may see: the same domain claimed twice in one
   * namespace. An authority the caller cannot see is never named.
   */
  async overlaps(authorityIds: string[], scope: VisibilityScope): Promise<Overlap[]> {
    if (!authorityIds.length) return [];
    return this.client.$queryRaw<Overlap[]>`
      SELECT a.authority_id AS "authorityId", b.authority_id AS "otherAuthorityId", d ->> 'id' AS "domainId", a.namespace
      FROM authorities a ${CURRENT_VERSION_JOIN} CROSS JOIN jsonb_array_elements(v.cad -> 'domains') d
      JOIN authorities b ON b.namespace = a.namespace AND b.id <> a.id AND b.registration = 'active'
      JOIN authority_versions vb ON vb.authority_ref = b.id AND vb.version = b.current_version
      WHERE a.authority_id = ANY(${authorityIds}::text[]) AND a.registration = 'active'
        AND vb.cad @> jsonb_build_object('domains', jsonb_build_array(jsonb_build_object('id', d ->> 'id')))
        AND ${visibleTo(scope, "b")}
      ORDER BY 1, 2, 3`;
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
    // A list matches when any of its values does.
    const any = <T>(values: T[] | undefined, condition: (value: T) => Prisma.Sql) => {
      if (values?.length) out.push(Prisma.sql`(${Prisma.join(values.map(condition), " OR ")})`);
    };
    if (filter.query) out.push(Prisma.sql`v.id IN (SELECT id FROM text_matches)`);
    if (filter.authorityIds?.length) out.push(Prisma.sql`a.authority_id = ANY(${filter.authorityIds}::text[])`);
    if (filter.operation?.length) out.push(Prisma.sql`a.operation::text = ANY(${filter.operation}::text[])`);
    any(filter.domains, (id) => contains({ domains: [{ id }] }));
    any(filter.resourceTypeIds, (id) => contains({ scope: { resourceTypeIds: [id] } }));
    any(filter.relationshipTypeIds, (id) => contains({ extensions: { [DEFINITION_INDEX]: [{ id, kind: "relationship-type" }] } }));
    any(filter.capabilityIds, (capabilityId) => contains({ capabilities: [{ capabilityId, supported: true }] }));
    any(filter.mcpVersions, (version) => contains({ protocolSupport: { mcp: [version] } }));
    any(filter.crpVersions, (version) => contains({ protocolSupport: { crp: [version] } }));
    // The registry records verified claims only: an authority is verified while one is in force, else not verified.
    // No authority is ever pending, rejected or expired here, so those states match nothing.
    const verified = Prisma.sql`EXISTS (SELECT 1 FROM verifications ver WHERE ver.authority_ref = a.id AND ${ACTIVE_VERIFICATION})`;
    any(filter.verificationStates, (state) =>
      state === "verified" ? verified : state === "not-verified" ? Prisma.sql`NOT ${verified}` : Prisma.sql`FALSE`,
    );
    if (filter.namespaces?.length) out.push(Prisma.sql`a.namespace = ANY(${filter.namespaces}::text[])`);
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
  operation: OperationStatus;
  statusReason?: string;
  replacedBy?: string;
  visibilityLevel: "public" | "signed_in" | "groups";
  visibilityGroups: string[];
  originRegistry: string;
  cad: Prisma.InputJsonValue;
  publishedBy: string;
  publishedByName?: string;
}

/** A new version of an authority, published by someone. */
export interface NewVersion {
  version: number;
  cad: Prisma.InputJsonValue;
  publishedBy: string;
  publishedByName?: string;
  changedFields: string[];
}

export interface StatusChange {
  registration: RegistrationStatus;
  operation: OperationStatus;
  statusReason: string | null;
  replacedBy: string | null;
  /** Left as it is when absent. */
  plannedWithdrawal?: Date | null;
}

/** Writes: publication of versions and status changes. Each runs inside the calling service's transaction. */
export class AuthorityWriter extends BaseRepository {
  /** Registers a new authority with its first version. Returns its row id. */
  async create(input: NewAuthority): Promise<string> {
    const { cad, publishedBy, publishedByName, ...authority } = input;
    const created = await this.client.authority.create({
      data: { ...authority, currentVersion: 1, versions: { create: { version: 1, cad, publishedBy, publishedByName: publishedByName ?? null, changedFields: [] } } },
      select: { id: true },
    });
    return created.id;
  }

  /** Publishes the next version and makes it current. Earlier versions are never changed (F14). */
  async publish(authorityRef: string, next: NewVersion): Promise<void> {
    await this.client.authorityVersion.create({ data: { authorityRef, ...next, publishedByName: next.publishedByName ?? null } });
    await this.client.authority.update({ where: { id: authorityRef }, data: { currentVersion: next.version } });
  }

  async setStatus(authorityRef: string, status: StatusChange): Promise<void> {
    await this.client.authority.update({ where: { id: authorityRef }, data: status });
  }

  /**
   * Changes the status if the authority has not changed since it was read (its last change time, which the ETag
   * carries); false otherwise, so two people changing one authority's status cannot both succeed.
   */
  async changeStatus(authorityRef: string, readAt: Date, status: StatusChange): Promise<boolean> {
    const result = await this.client.authority.updateMany({ where: { id: authorityRef, updatedAt: readAt }, data: status });
    return result.count === 1;
  }

  /**
   * Keeps the newest check of each endpoint (F22): one row per endpoint, replaced each time. With all, the endpoints
   * the authority no longer lists lose their rows too.
   */
  async recordEndpointChecks(authorityRef: string, checks: { endpointId: string; reachable: boolean; detail: string }[], at: Date, all: boolean): Promise<void> {
    for (const check of checks) {
      const data = { result: check.reachable ? ("reachable" as const) : ("unreachable" as const), detail: check.detail, checkedAt: at };
      await this.client.endpointCheck.upsert({
        where: { authorityRef_endpointId: { authorityRef, endpointId: check.endpointId } },
        create: { authorityRef, endpointId: check.endpointId, ...data },
        update: data,
      });
    }
    if (all) await this.client.endpointCheck.deleteMany({ where: { authorityRef, endpointId: { notIn: checks.map((c) => c.endpointId) } } });
  }

  /** Records a verified claim; one already recorded for the same claim is revoked by it. Returns the new record. */
  async recordVerification(authorityRef: string, input: { claim: string; basis: string; verifiedBy: string; expiresAt: Date | null; cadVersion: number; recordedBy: string }): Promise<VerificationRow> {
    const { recordedBy, ...record } = input;
    await this.client.verification.updateMany({
      where: { authorityRef, claim: claimToDb(input.claim), revokedAt: null },
      data: { revokedAt: new Date(), revokedBy: recordedBy },
    });
    const row = await this.client.verification.create({ data: { authorityRef, ...record, claim: claimToDb(record.claim) } });
    return { ...row, claim: claimFromDb(row.claim) };
  }

  /** Revokes a verification that is still in force; false when there is none with this id on this authority. */
  async revokeVerification(authorityRef: string, id: string, revokedBy: string): Promise<boolean> {
    const result = await this.client.verification.updateMany({ where: { id, authorityRef, revokedAt: null }, data: { revokedAt: new Date(), revokedBy } });
    return result.count === 1;
  }

  /** Drops the verifications of these claims (F21): a new version changed what they were about. Returns the claims dropped. */
  async dropVerifications(authorityRef: string, claims: string[], droppedBy: string): Promise<string[]> {
    if (!claims.length) return [];
    const where = { authorityRef, claim: { in: claims.map(claimToDb) }, revokedAt: null };
    const live = await this.client.verification.findMany({ where, select: { claim: true } });
    await this.client.verification.updateMany({ where, data: { revokedAt: new Date(), revokedBy: droppedBy } });
    return [...new Set(live.map((v) => claimFromDb(v.claim)))];
  }

  async setVisibility(authorityRef: string, level: "public" | "signed_in" | "groups", groups: string[]): Promise<void> {
    await this.client.authority.update({ where: { id: authorityRef }, data: { visibilityLevel: level, visibilityGroups: groups } });
  }
}
