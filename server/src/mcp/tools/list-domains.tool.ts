import type { PageRequest } from "../../lib/contract-types.js";
import type { Contracts } from "../../lib/contracts.js";
import type { RequestContext } from "../../lib/request-context.js";
import type { DomainService } from "../../services/domains/domain.service.js";
import { BaseTool } from "../base-tool.js";

/** ca_list_domains: the same domains as GET /v1/domains. */
export class ListDomainsTool extends BaseTool<PageRequest> {
  readonly name = "ca_list_domains";

  constructor(
    contracts: Contracts,
    private readonly domains: DomainService,
  ) {
    super(contracts);
  }

  protected run(ctx: RequestContext, input: PageRequest) {
    return this.domains.list(ctx, input);
  }
}
