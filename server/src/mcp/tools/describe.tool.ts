import type { DescriptionResponse } from "../../lib/contract-types.js";
import type { Contracts } from "../../lib/contracts.js";
import type { RequestContext } from "../../lib/request-context.js";
import type { AuthorityService } from "../../services/authorities/authority.service.js";
import { BaseTool } from "../base-tool.js";

type DescribeInput = { authorityId: string; version?: string };

/** ca_describe (CAR ca.describe): the same CAD as GET /v1/authorities/{authorityId}, in the description response form. */
export class DescribeTool extends BaseTool<DescribeInput, DescriptionResponse> {
  readonly name = "ca_describe";

  constructor(
    contracts: Contracts,
    private readonly authorities: AuthorityService,
  ) {
    super(contracts);
  }

  protected async run(ctx: RequestContext, input: DescribeInput): Promise<DescriptionResponse> {
    const { cad, sourceRegistry, retrievedAt, verification } = (await this.authorities.get(ctx, input.authorityId, input.version)).description;
    return { cad, sourceRegistry, retrievedAt, ...(verification ? { verification } : {}) };
  }
}
