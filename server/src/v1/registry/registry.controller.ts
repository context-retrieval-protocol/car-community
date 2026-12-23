import { BaseController } from "../../lib/http/base-controller.js";
import type { RegistryInfoService } from "../../services/registry/registry-info.service.js";

export class RegistryController extends BaseController<RegistryInfoService> {
  constructor(service: RegistryInfoService) {
    super(service);
  }

  describe = this.action(async () => this.service.describe());
}
