import type { DomainEntry, PageResponse } from "../../lib/contract-types.js";
import type { Contracts } from "../../lib/contracts.js";
import type { RequestContext } from "../../lib/request-context.js";
import type { DomainService } from "../../services/domains/domain.service.js";
import { BaseTool } from "../base-tool.js";
import { DEFAULT_PAGE_SIZE } from "./discover.tool.js";

type ListDomainsInput = { page?: { pageSize?: number; cursor?: string } };
type ListDomainsOutput = { domains: DomainEntry[]; page: PageResponse };

/**
 * ca_list_domains (CAR ca.list_domains): the same domains as GET /v1/domains, paged as the specification pages
 * discovery (it defines no schema of its own for this operation).
 */
export class ListDomainsTool extends BaseTool<ListDomainsInput, ListDomainsOutput> {
  readonly name = "ca_list_domains";

  constructor(
    contracts: Contracts,
    private readonly domains: DomainService,
  ) {
    super(contracts);
  }

  protected async run(ctx: RequestContext, { page }: ListDomainsInput): Promise<ListDomainsOutput> {
    const pageSize = page?.pageSize ?? DEFAULT_PAGE_SIZE;
    const result = await this.domains.list(ctx, { limit: pageSize, cursor: page?.cursor });
    return {
      domains: result.items,
      page: { pageSize, hasMore: result.completeness === "partial", ...(result.nextCursor ? { nextCursor: result.nextCursor } : {}) },
    };
  }
}
