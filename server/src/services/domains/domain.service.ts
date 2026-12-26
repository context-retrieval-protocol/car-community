import type { DomainEntry, DomainPage, InformationDomain, PageRequest } from "../../lib/contract-types.js";
import { BadRequestError } from "../../lib/errors.js";
import { Cursor, toPage } from "../../lib/cursor.js";
import type { RequestContext } from "../../lib/request-context.js";
import type { DomainRepository, DomainRow } from "../../repositories/domain.repository.js";
import { BaseService, type ServiceDependencies } from "../base.service.js";

/** Domains, each with the number of active and deprecated authorities the caller can see (F7). */
export class DomainService extends BaseService {
  constructor(
    deps: ServiceDependencies,
    private readonly domains: DomainRepository,
  ) {
    super(deps);
  }

  async list(ctx: RequestContext, page: PageRequest): Promise<DomainPage> {
    const queryKey = Cursor.queryKey({ domains: true });
    const after = page.cursor ? Cursor.decode(page.cursor, queryKey) : undefined;
    const [rows, total] = await Promise.all([this.domains.list(this.scope(ctx), page.limit, after), this.domains.count(this.scope(ctx))]);
    return toPage(rows, page.limit, { queryKey, keyOf: (d) => [d.sortName, d.id], map: (d) => DomainService.entry(d), total });
  }

  /** Adds a domain, or changes its name and description (F26). Its identifier never changes, so authorities keep pointing at it. */
  async put(ctx: RequestContext, domainId: string, input: InformationDomain): Promise<InformationDomain> {
    if (input.id !== domainId) throw new BadRequestError("The domain's id in the address and in the body must be the same.", undefined, "id-mismatch");
    const domain = { id: domainId, name: input.name.trim(), description: input.description.trim() };
    return this.change(ctx, async (tx) => {
      await this.domains.in(tx).upsert(domain);
      return { result: domain, audit: { action: "domain.saved", subject: domainId, detail: { name: domain.name } } };
    });
  }

  private static entry(row: DomainRow): DomainEntry {
    return { id: row.id, name: row.name, description: row.description, authorityCount: row.authorityCount };
  }
}
