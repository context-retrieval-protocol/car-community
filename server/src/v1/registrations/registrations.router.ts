import { BaseRouter, type RouterDependencies } from "../../lib/http/base-router.js";
import type { RegistrationsController } from "./registrations.controller.js";

/** /v1/registrations: the specification's registration request (CAR 13.9.5), a submission in one call. */
export class RegistrationsRouter extends BaseRouter {
  constructor(deps: RouterDependencies, controller: RegistrationsController) {
    super(deps);
    this.operation("submitRegistration", controller.submit);
  }
}
