import { BaseRouter, type RouterDependencies } from "../../lib/http/base-router.js";
import type { AuditController } from "./audit.controller.js";

/** /v1/audit-events: the audit log, for administrators. */
export class AuditRouter extends BaseRouter {
  constructor(deps: RouterDependencies, controller: AuditController) {
    super(deps);
    this.operation("listAuditEvents", controller.list);
  }
}
