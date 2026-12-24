import type { EndpointList } from "../../lib/contract-types.js";
import { ConflictError, ForbiddenError } from "../../lib/errors.js";
import type { EndpointProbe } from "../../lib/net/endpoint-probe.js";
import type { RequestContext } from "../../lib/request-context.js";
import type { AuthorityRepository, AuthorityRow, AuthorityWriter } from "../../repositories/authority.repository.js";
import { BaseService, type ServiceDependencies } from "../base.service.js";
import type { AuthorityService } from "./authority.service.js";

/** Whether the registry checks endpoints by itself (F26: an administrator setting, on by default). */
export interface EndpointCheckPolicy {
  endpointChecksEnabled(): Promise<boolean>;
}

/** How many authorities the hourly run checks at once. */
const CONCURRENCY = 4;

/**
 * Endpoint checks (F22, CAR 18.2): whether each published endpoint answers, through the safe fetcher. They run when a
 * publisher asks and every hour, and keep the newest result per endpoint. A result is shown and nothing more: it never
 * changes an authority's status, availability or verifications.
 */
export class EndpointCheckService extends BaseService {
  constructor(
    deps: ServiceDependencies,
    private readonly authorities: AuthorityRepository,
    private readonly writer: AuthorityWriter,
    private readonly probe: EndpointProbe,
    private readonly policy: EndpointCheckPolicy,
    private readonly reads: AuthorityService,
    private readonly now: () => Date = () => new Date(),
  ) {
    super(deps);
  }

  /** Checks the endpoints now, all or those named, for a publisher of the authority's namespace; answers them with their checks. */
  async checkNow(ctx: RequestContext, authorityId: string, endpointIds?: string[]): Promise<EndpointList> {
    const row = this.visibleOrNotFound(ctx, await this.authorities.find(authorityId));
    if (!ctx.caller.mayPublishUnder(row.namespace)) throw new ForbiddenError(`You may not publish under ${row.namespace}.`, "namespace-not-allowed");
    if (row.registration === "withdrawn") throw new ConflictError("A withdrawn authority offers no endpoints to check.", "withdrawn");
    await this.check(row, endpointIds);
    return this.reads.endpoints(ctx, authorityId, endpointIds);
  }

  /** The hourly run: every authority still offered for connection, a few at a time. Off when the setting is off. */
  async runScheduled(): Promise<{ authorities: number; skipped: boolean }> {
    if (!(await this.policy.endpointChecksEnabled())) return { authorities: 0, skipped: true };
    const ids = await this.authorities.checkableIds();
    for (let i = 0; i < ids.length; i += CONCURRENCY) {
      await Promise.all(
        ids.slice(i, i + CONCURRENCY).map(async (id) => {
          const row = await this.authorities.find(id);
          if (row && row.registration !== "withdrawn") await this.check(row);
        }),
      );
    }
    return { authorities: ids.length, skipped: false };
  }

  /** Probes the authority's current endpoints, all or those named, and keeps the results. */
  private async check(row: AuthorityRow, endpointIds?: string[]): Promise<void> {
    const listed = (row.cad.mcpEndpoints ?? []) as { endpointId: string; uri: string }[];
    const chosen = endpointIds?.length ? listed.filter((e) => endpointIds.includes(e.endpointId)) : listed;
    const at = this.now();
    const results = await Promise.all(
      chosen.map(async (endpoint) => {
        const probe = await this.probe.probe(endpoint.uri);
        return { endpointId: endpoint.endpointId, reachable: probe.answered, detail: probe.detail };
      }),
    );
    await this.writer.recordEndpointChecks(row.ref, results, at, !endpointIds?.length);
  }
}
