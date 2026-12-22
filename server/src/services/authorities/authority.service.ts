import type { AuthorityPage, AuthoritySearch, Cad, EndpointList, PageRequest, VersionPage } from "../../lib/contract-types.js";
import { Cursor, toPage } from "../../lib/cursor.js";
import { BadRequestError, NotFoundError } from "../../lib/errors.js";
import type { RequestContext } from "../../lib/request-context.js";
import { AuthorityRepository, type AuthorityFilter, type AuthorityRow, type RegistrationStatus } from "../../repositories/authority.repository.js";
import { BaseService, type ServiceDependencies } from "../base.service.js";
import type { CadPresenter } from "./cad-presenter.js";

const DEFAULT_REGISTRATION: RegistrationStatus[] = ["active", "deprecated"];
const VERSION = /^[1-9][0-9]*$/;

/** Discovery of authorities (F1 to F6). REST and MCP both call this service, so their answers agree (F8). */
export class AuthorityService extends BaseService {
  constructor(
    deps: ServiceDependencies,
    private readonly authorities: AuthorityRepository,
    private readonly presenter: CadPresenter,
  ) {
    super(deps);
  }

  /** Finds authorities. Sorted by name unless asked otherwise, never ranked (F3); always says whether it is complete (F4). */
  async list(ctx: RequestContext, search: AuthoritySearch): Promise<AuthorityPage> {
    const { limit, cursor, sort, ...rest } = search;
    const filter: AuthorityFilter = {
      ...rest,
      query: rest.q,
      // Active and deprecated unless the caller asks for others (F2).
      registration: rest.registration?.length ? [...new Set(rest.registration)] : DEFAULT_REGISTRATION,
    };
    const queryKey = Cursor.queryKey({ ...filter, sort });
    const after = cursor ? Cursor.decode(cursor, queryKey) : undefined;
    const scope = this.scope(ctx);
    const [rows, total] = await Promise.all([this.authorities.search(filter, scope, sort, limit, after), this.authorities.count(filter, scope)]);
    const verifications = await this.authorities.verifications(rows.map((r) => r.ref));
    return toPage(rows, limit, {
      queryKey,
      keyOf: (row) => AuthorityRepository.sortKey(row, sort),
      map: (row) => this.presenter.summary(row, verifications.get(row.ref) ?? []),
      total,
    });
  }

  /** One full CAD, current or by version, for exactly the identifier asked; never another authority (F5). */
  async get(ctx: RequestContext, authorityId: string, version?: string): Promise<{ cad: Cad; etag: string }> {
    if (version !== undefined && !VERSION.test(version)) {
      throw new BadRequestError("The version must be a whole number above zero.", [{ check: "schema", passed: false, path: "/query/version" }]);
    }
    const current = this.visibleOrNotFound(ctx, await this.authorities.find(authorityId));
    let row: AuthorityRow = current;
    if (version !== undefined && Number(version) !== current.currentVersion) {
      const older = await this.authorities.find(authorityId, Number(version));
      if (!older) throw new NotFoundError(`Version ${version} of this authority was not published.`);
      row = older;
    }
    const isCurrent = row.version === current.currentVersion;
    const verifications = await this.authorities.verifications([row.ref], isCurrent ? undefined : row.version);
    return {
      cad: this.presenter.cad(row, verifications.get(row.ref) ?? [], this.scope(ctx)),
      etag: AuthorityService.etag(row),
    };
  }

  /** Connection details of the current version, with the latest check of each endpoint (F6). */
  async endpoints(ctx: RequestContext, authorityId: string): Promise<EndpointList> {
    const row = this.visibleOrNotFound(ctx, await this.authorities.find(authorityId));
    return this.presenter.endpointList(row, await this.authorities.endpointChecks(row.ref));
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

  /** Changes whenever the version or the authority's status or visibility changes. */
  static etag(row: Pick<AuthorityRow, "version" | "updatedAt">): string {
    return `"${row.version}.${row.updatedAt.getTime()}"`;
  }
}
