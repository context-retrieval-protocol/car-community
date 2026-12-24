import type { InformationDomain, PageRequest } from "../../lib/contract-types.js";
import { BaseController } from "../../lib/http/base-controller.js";
import type { DomainService } from "../../services/domains/domain.service.js";

export class DomainsController extends BaseController<DomainService> {
  constructor(service: DomainService) {
    super(service);
  }

  list = this.action((ctx, input) => this.service.list(ctx, input.query as PageRequest));

  put = this.action((ctx, input) => this.service.put(ctx, String(input.params.domainId), input.body as InformationDomain));
}
