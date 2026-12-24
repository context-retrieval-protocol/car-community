import { defineJob } from "../../jobs/job-registry.js";
import type { EndpointCheckService } from "./endpoint-check.service.js";

/** Every hour: checks the endpoints of every authority still offered for connection (F22). */
export function endpointCheckJob(checks: EndpointCheckService) {
  return defineJob({
    name: "endpoint-checks:run",
    schedule: "0 * * * *",
    async run(_payload, helpers) {
      const { authorities, skipped } = await checks.runScheduled();
      helpers.logger.info(skipped ? "Endpoint checks are off in the settings" : `Checked the endpoints of ${authorities} authorities`);
    },
  });
}
