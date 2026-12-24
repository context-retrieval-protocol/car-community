import { BaseRouter, type RouterDependencies } from "../../lib/http/base-router.js";
import type { DomainsController } from "./domains.controller.js";

/** /v1/domains: domains, and their administration. */
export class DomainsRouter extends BaseRouter {
  constructor(deps: RouterDependencies, controller: DomainsController) {
    super(deps);
    this.operation("listDomains", controller.list).operation("putDomain", controller.put);
  }
}
