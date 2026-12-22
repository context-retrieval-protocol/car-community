import { BaseRouter, type RouterDependencies } from "../../lib/http/base-router.js";
import type { RoleAssignmentsController } from "./role-assignments.controller.js";

/** /v1/role-assignments: which groups hold which roles (F23, F26). */
export class RoleAssignmentsRouter extends BaseRouter {
  constructor(deps: RouterDependencies, controller: RoleAssignmentsController) {
    super(deps);
    this.operation("listRoles", controller.list).operation("assignRole", controller.assign).operation("removeRole", controller.remove);
  }
}
