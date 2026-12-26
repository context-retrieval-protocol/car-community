import type { DiscoveryRequest, DiscoveryResponse } from "../../lib/contract-types.js";
import type { Contracts } from "../../lib/contracts.js";
import type { RequestContext } from "../../lib/request-context.js";
import type { AuthoritySearchSource } from "../../services/authorities/authority.service.js";
import { BaseTool } from "../base-tool.js";

/** The page size when a request names none. */
export const DEFAULT_PAGE_SIZE = 25;

/**
 * ca_discover (CAR ca.discover): the same search as GET /v1/authorities, sorted by name, in the specification's
 * request and response form. The input schema requires at least one criterion.
 */
export class DiscoverTool extends BaseTool<DiscoveryRequest, DiscoveryResponse> {
  readonly name = "ca_discover";

  constructor(
    contracts: Contracts,
    private readonly authorities: AuthoritySearchSource,
  ) {
    super(contracts);
  }

  protected async run(ctx: RequestContext, { page, ...criteria }: DiscoveryRequest): Promise<DiscoveryResponse> {
    const { total: _total, ...response } = await this.authorities.list(ctx, {
      ...criteria,
      sort: "name",
      pageSize: page?.pageSize ?? DEFAULT_PAGE_SIZE,
      cursor: page?.cursor,
    });
    return response;
  }
}
