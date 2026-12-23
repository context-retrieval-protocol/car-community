import type { EndpointResponse } from "../../lib/contract-types.js";
import type { Contracts } from "../../lib/contracts.js";
import type { RequestContext } from "../../lib/request-context.js";
import type { AuthorityService } from "../../services/authorities/authority.service.js";
import { BaseTool } from "../base-tool.js";

type EndpointsInput = { authorityId: string; endpointIds?: string[] };

/** ca_endpoints (CAR ca.endpoints): the same connection details as GET /v1/authorities/{authorityId}/endpoints. */
export class EndpointsTool extends BaseTool<EndpointsInput, EndpointResponse> {
  readonly name = "ca_endpoints";

  constructor(
    contracts: Contracts,
    private readonly authorities: AuthorityService,
  ) {
    super(contracts);
  }

  protected async run(ctx: RequestContext, input: EndpointsInput): Promise<EndpointResponse> {
    const { authorityId, endpoints, retrievedAt } = await this.authorities.endpoints(ctx, input.authorityId, input.endpointIds);
    return { authorityId, endpoints, retrievedAt };
  }
}
