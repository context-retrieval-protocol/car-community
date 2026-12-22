import type { Contracts } from "../../lib/contracts.js";
import type { RequestContext } from "../../lib/request-context.js";
import type { AuthorityService } from "../../services/authorities/authority.service.js";
import { BaseTool } from "../base-tool.js";

/** ca_endpoints: the same connection details as GET /v1/authorities/{authorityId}/endpoints. */
export class EndpointsTool extends BaseTool<{ authorityId: string }> {
  readonly name = "ca_endpoints";

  constructor(
    contracts: Contracts,
    private readonly authorities: AuthorityService,
  ) {
    super(contracts);
  }

  protected run(ctx: RequestContext, input: { authorityId: string }) {
    return this.authorities.endpoints(ctx, input.authorityId);
  }
}
