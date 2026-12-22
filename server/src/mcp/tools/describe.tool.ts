import type { Contracts } from "../../lib/contracts.js";
import type { RequestContext } from "../../lib/request-context.js";
import type { AuthorityService } from "../../services/authorities/authority.service.js";
import { BaseTool } from "../base-tool.js";

/** ca_describe: the same CAD as GET /v1/authorities/{authorityId}. */
export class DescribeTool extends BaseTool<{ authorityId: string; version?: string }> {
  readonly name = "ca_describe";

  constructor(
    contracts: Contracts,
    private readonly authorities: AuthorityService,
  ) {
    super(contracts);
  }

  protected async run(ctx: RequestContext, input: { authorityId: string; version?: string }) {
    return (await this.authorities.get(ctx, input.authorityId, input.version)).cad;
  }
}
