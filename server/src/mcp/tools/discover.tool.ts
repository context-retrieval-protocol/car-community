import type { AuthoritySearch } from "../../lib/contract-types.js";
import type { Contracts } from "../../lib/contracts.js";
import type { RequestContext } from "../../lib/request-context.js";
import type { AuthorityService } from "../../services/authorities/authority.service.js";
import { BaseTool } from "../base-tool.js";

type DiscoverInput = Omit<AuthoritySearch, "q" | "sort"> & { query?: string };

/** ca_discover: the same search as GET /v1/authorities, sorted by name (tools take no sort). */
export class DiscoverTool extends BaseTool<DiscoverInput> {
  readonly name = "ca_discover";

  constructor(
    contracts: Contracts,
    private readonly authorities: AuthorityService,
  ) {
    super(contracts);
  }

  protected run(ctx: RequestContext, { query, ...rest }: DiscoverInput) {
    return this.authorities.list(ctx, { ...rest, ...(query === undefined ? {} : { q: query }), sort: "name" });
  }
}
