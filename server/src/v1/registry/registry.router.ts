import { BaseRouter, type RouterDependencies } from "../../lib/http/base-router.js";
import type { RegistryController } from "./registry.controller.js";

/** /v1/registry: what this registry implements. */
export class RegistryRouter extends BaseRouter {
  constructor(deps: RouterDependencies, controller: RegistryController) {
    super(deps);
    this.operation("getRegistryInfo", controller.describe);
  }
}
