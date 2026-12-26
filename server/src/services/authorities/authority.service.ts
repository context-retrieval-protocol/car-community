import { createHash } from "node:crypto";
import { cadChanges } from "../../lib/cad-diff.js";
import type {
  AuthorityDescription,
  AuthorityPage,
  AuthoritySearch,
  EndpointList,
  PageRequest,
  VersionChanges,
  VersionPage,
} from "../../lib/contract-types.js";
import { Cursor, toPage } from "../../lib/cursor.js";
import { NotFoundError } from "../../lib/errors.js";
import type { RequestContext } from "../../lib/request-context.js";
import {
  AuthorityRepository,
  type AuthorityFilter,
  type AuthorityRow,
  type OperationStatus,
  type Overlap,
  type RegistrationStatus,
  type VerificationState,
  type VerificationRow,
} from "../../repositories/authority.repository.js";
import { BaseService, type ServiceDependencies } from "../base.service.js";
import { Visibility } from "../visibility.js";
import type { CadPresenter } from "./cad-presenter.js";

/** F2: active and deprecated unless the caller asks for others. */
const DEFAULT_REGISTRATION: RegistrationStatus[] = ["active", "deprecated"];
const VERSION = /^[1-9][0-9]*$/;

/** A search in the specification's terms (CAR 13.9.1); REST and MCP both reduce to it. */
/** What finds authorities: the registry's own AuthorityService, or a host's search across registries. */
export type AuthoritySearchSource = Pick<AuthorityService, "list">;

export interface DiscoveryQuery {
  textQuery?: string;
  authorityIds?: string[];
  domains?: string[];
  resourceTypeIds?: string[];
  relationshipTypeIds?: string[];
  capabilityIds?: string[];
  protocolRequirements?: { mcp?: string[]; crp?: string[] };
  registrationStatuses?: RegistrationStatus[];
  verificationStates?: VerificationState[];
  /** REST-only criteria. */
  operation?: OperationStatus[];
  definitionCategory?: string;
  verifiedClaim?: string;
  namespaces?: string[];
  sort: "name" | "-updatedAt";
  pageSize: number;
  cursor?: string;
}

/** Discovery of authorities (F1 to F6). REST and MCP both call this service, so their answers agree (F8). */
export class AuthorityService extends BaseService {
  constructor(
    deps: ServiceDependencies,
    private readonly authorities: AuthorityRepository,
    private readonly presenter: CadPresenter,
  ) {
    super(deps);
  }

  /** The REST query in the specification's terms. */
  static fromRest(search: AuthoritySearch): DiscoveryQuery {
    return {
      textQuery: search.q,
      authorityIds: search.authorityId,
      domains: search.domain,
      resourceTypeIds: search.resourceType,
      relationshipTypeIds: search.relationshipType,
      capabilityIds: search.capability,
      protocolRequirements: { mcp: search.mcpVersion, crp: search.crpVersion },
      registrationStatuses: search.registration,
      verificationStates: search.verification,
      operation: search.operation,
      definitionCategory: search.definitionCategory,
      verifiedClaim: search.verifiedClaim,
      namespaces: search.namespace,
      sort: search.sort,
      pageSize: search.limit,
      cursor: search.cursor,
    };
  }

  /**
   * Finds authorities. Sorted by name unless asked otherwise, never ranked (F3, CAR 13.5). Every match in the window is
   * returned; hasMore says whether there are more (F4, CAR 13.8). Pages follow the sort order, not a snapshot: an
   * authority published between two pages appears in a later page if it sorts after the cursor.
   */
  async list(ctx: RequestContext, query: DiscoveryQuery): Promise<AuthorityPage> {
    const { sort, pageSize, cursor } = query;
    const filter: AuthorityFilter = {
      query: query.textQuery,
      authorityIds: unique(query.authorityIds),
      domains: unique(query.domains),
      resourceTypeIds: unique(query.resourceTypeIds),
      relationshipTypeIds: unique(query.relationshipTypeIds),
      capabilityIds: unique(query.capabilityIds),
      mcpVersions: unique(query.protocolRequirements?.mcp),
      crpVersions: unique(query.protocolRequirements?.crp),
      registration: unique(query.registrationStatuses) ?? DEFAULT_REGISTRATION,
      verificationStates: unique(query.verificationStates),
      operation: unique(query.operation),
      definitionCategory: query.definitionCategory,
      verifiedClaim: query.verifiedClaim,
      namespaces: unique(query.namespaces),
    };
    const queryKey = Cursor.queryKey({ ...stripUndefined(filter), sort });
    const after = cursor ? Cursor.decode(cursor, queryKey) : undefined;
    const scope = this.scope(ctx);
    const [rows, total] = await Promise.all([this.authorities.search(filter, scope, sort, pageSize, after), this.authorities.count(filter, scope)]);
    const more = rows.length > pageSize;
    const kept = more ? rows.slice(0, pageSize) : rows;
    const [verifications, overlaps] = await Promise.all([
      this.authorities.verifications(kept.map((r) => r.ref)),
      this.authorities.overlaps(kept.map((r) => r.authorityId), scope),
    ]);
    const now = new Date();
    const last = kept.at(-1);
    return {
      results: kept.map((row) => this.presenter.result(row, verifications.get(row.ref) ?? [], now)),
      // Decision 10: two active authorities in one namespace should not claim the same domain. The pair is reported once.
      ...(overlaps.length ? { warnings: AuthorityService.overlapWarnings(overlaps) } : {}),
      page: {
        pageSize,
        hasMore: more,
        ...(more && last ? { nextCursor: Cursor.encode(queryKey, AuthorityRepository.sortKey(last, sort)) } : {}),
      },
      total,
    };
  }

  /** One full CAD, current or by version, for exactly the identifier asked; never another authority (F5, CAR 13.6). */
  async get(ctx: RequestContext, authorityId: string, version?: string): Promise<{ description: AuthorityDescription; etag: string }> {
    if (version !== undefined && !VERSION.test(version)) {
      throw new NotFoundError(`Version ${version} of this authority was not published.`);
    }
    const current = this.visibleOrNotFound(ctx, await this.authorities.find(authorityId));
    let row: AuthorityRow = current;
    if (version !== undefined && Number(version) !== current.currentVersion) {
      const older = await this.authorities.find(authorityId, Number(version));
      if (!older) throw new NotFoundError(`Version ${version} of this authority was not published.`);
      row = older;
    }
    const isCurrent = row.version === current.currentVersion;
    const rows = (await this.authorities.verifications([row.ref], isCurrent ? undefined : row.version)).get(row.ref) ?? [];
    const cad = this.presenter.cad(row, rows);
    const description: AuthorityDescription = {
      cad,
      ...this.presenter.provenance(row, new Date()),
      verification: cad.verification ?? { state: "not-verified" },
      verifications: this.presenter.verificationRecords(rows),
    };
    if (Visibility.seesSettings(this.scope(ctx), row)) description.visibility = this.presenter.visibility(row);
    return { description, etag: AuthorityService.etag(row, rows) };
  }

  /** Connection details of the current version, with the latest check of each endpoint (F6, CAR 13.7). */
  async endpoints(ctx: RequestContext, authorityId: string, endpointIds?: string[]): Promise<EndpointList> {
    const row = this.visibleOrNotFound(ctx, await this.authorities.find(authorityId));
    const endpoints = this.presenter.endpoints(row, endpointIds);
    const known = new Set(endpoints.map((e) => e.endpointId));
    const checks = (await this.authorities.endpointChecks(row.ref)).filter((c) => known.has(c.endpointId));
    return {
      authorityId: row.authorityId,
      endpoints,
      retrievedAt: new Date().toISOString(),
      cadVersion: String(row.version),
      checks: checks.map((c) => this.presenter.check(c)),
    };
  }

  /** Published versions, newest first (F14). */
  async versions(ctx: RequestContext, authorityId: string, page: PageRequest): Promise<VersionPage> {
    const row = this.visibleOrNotFound(ctx, await this.authorities.find(authorityId));
    const queryKey = Cursor.queryKey({ versionsOf: authorityId });
    const after = page.cursor ? Cursor.decode(page.cursor, queryKey) : undefined;
    const [rows, total] = await Promise.all([
      this.authorities.versions(row.ref, page.limit, after ? Number(after[0]) : undefined),
      this.authorities.versionCount(row.ref),
    ]);
    return toPage(rows, page.limit, { queryKey, keyOf: (v) => [v.version], map: (v) => this.presenter.versionEntry(v), total });
  }

  /** What a published version changed against the one before it (F14); the first version changes nothing. */
  async versionChanges(ctx: RequestContext, authorityId: string, version: string): Promise<VersionChanges> {
    const missing = `Version ${version} of this authority was not published.`;
    if (!VERSION.test(version)) throw new NotFoundError(missing);
    const current = this.visibleOrNotFound(ctx, await this.authorities.find(authorityId));
    const number = Number(version);
    const [row, previous] = await Promise.all([
      number === current.currentVersion ? current : this.authorities.find(authorityId, number),
      number > 1 ? this.authorities.find(authorityId, number - 1) : undefined,
    ]);
    if (!row) throw new NotFoundError(missing);
    if (!previous) return { version, changes: [] };
    return { version, previousVersion: String(previous.version), changes: cadChanges(previous.cad, row.cad) };
  }

  /** One line per pair of authorities and domain, whichever of the two the page holds. */
  static overlapWarnings(overlaps: Overlap[]): string[] {
    const lines = overlaps.map((o) => {
      const [first, second] = [o.authorityId, o.otherAuthorityId].sort();
      return `${first} and ${second} both claim the domain ${o.domainId} in the namespace ${o.namespace}.`;
    });
    return [...new Set(lines)];
  }

  /**
   * Changes whenever what a read returns changes: the version, the authority's status or visibility (its last change
   * time), or the verifications in force, which change without touching the authority. "<version>.<ms>.<digest>".
   */
  static etag(row: Pick<AuthorityRow, "version" | "updatedAt">, verifications: Pick<VerificationRow, "id">[]): string {
    const ids = verifications.map((v) => v.id).sort().join(",");
    const digest = createHash("sha256").update(ids).digest("hex").slice(0, 12);
    return `"${row.version}.${row.updatedAt.getTime()}.${digest}"`;
  }
}

function unique<T>(values: T[] | undefined): T[] | undefined {
  return values?.length ? [...new Set(values)] : undefined;
}

function stripUndefined(value: object): object {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined));
}
