import { BaseRouter, type RouterDependencies } from "../../lib/http/base-router.js";
import type { DomainsController } from "./domains.controller.js";

/** /v1/domains. Administration of domains (putDomain) joins in plan step 13. */
export class DomainsRouter extends BaseRouter {
  constructor(deps: RouterDependencies, controller: DomainsController) {
    super(deps);
    this.operation("listDomains", controller.list);
  }
}
