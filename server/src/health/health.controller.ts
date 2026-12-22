import { BaseController } from "../lib/http/base-controller.js";
import { Reply } from "../lib/http/reply.js";
import type { HealthService } from "./health.service.js";

export class HealthController extends BaseController<HealthService> {
  constructor(service: HealthService) {
    super(service);
  }

  live = this.action(async () => this.service.live());

  ready = this.action(async () => {
    const report = await this.service.ready();
    return report.status === "ok" ? report : Reply.json(report, 503);
  });
}
