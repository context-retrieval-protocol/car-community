import { BaseRouter, type RouterDependencies } from "../../lib/http/base-router.js";
import type { AuthoritiesController } from "./authorities.controller.js";

/** Discovery, /v1/authorities and what hangs under one authority, and each authority's status and verifications. */
export class AuthoritiesRouter extends BaseRouter {
  constructor(deps: RouterDependencies, controller: AuthoritiesController) {
    super(deps);
    this.operation("listAuthorities", controller.list)
      .operation("getAuthority", controller.get)
      .operation("getEndpoints", controller.endpoints)
      .operation("listVersions", controller.versions)
      .operation("getVersionChanges", controller.versionChanges)
      .operation("setStatus", controller.setStatus)
      .operation("recordVerification", controller.recordVerification)
      .operation("revokeVerification", controller.revokeVerification)
      .operation("checkEndpoints", controller.checkEndpoints);
  }
}
