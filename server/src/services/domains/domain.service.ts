import type { DomainEntry, DomainPage, PageRequest } from "../../lib/contract-types.js";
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
    const [rows, total] = await Promise.all([this.domains.list(this.scope(ctx), page.limit, after), this.domains.count()]);
    return toPage(rows, page.limit, { queryKey, keyOf: (d) => [d.sortName, d.id], map: (d) => DomainService.entry(d), total });
  }

  private static entry(row: DomainRow): DomainEntry {
    const entry: DomainEntry = { id: row.id, name: row.name, authorityCount: row.authorityCount };
    if (row.description) entry.description = row.description;
    return entry;
  }
}
