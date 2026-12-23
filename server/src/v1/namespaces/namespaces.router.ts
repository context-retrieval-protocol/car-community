import { BaseRouter, type RouterDependencies } from "../../lib/http/base-router.js";
import type { NamespacesController } from "./namespaces.controller.js";

/** /v1/namespaces: namespaces and the proof of their control. */
export class NamespacesRouter extends BaseRouter {
  constructor(deps: RouterDependencies, controller: NamespacesController) {
    super(deps);
    this.operation("listNamespaces", controller.list).operation("addNamespace", controller.add).operation("checkNamespace", controller.check);
  }
}
