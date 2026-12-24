import { BaseRouter, type RouterDependencies } from "../../lib/http/base-router.js";
import type { SettingsController } from "./settings.controller.js";

/** /v1/settings: the registry's name and policies, for administrators. */
export class SettingsRouter extends BaseRouter {
  constructor(deps: RouterDependencies, controller: SettingsController) {
    super(deps);
    this.operation("getSettings", controller.get).operation("putSettings", controller.put);
  }
}
