import { defineJob } from "../../jobs/job-registry.js";
import { Caller } from "../../lib/caller.js";
import { logger } from "../../lib/logger.js";
import type { RequestContext } from "../../lib/request-context.js";
import type { NamespaceService } from "./namespace.service.js";

/** Every day at 03:00: checks every verified namespace's DNS record again, and alerts administrators for each one gone (F18). */
export function namespaceRecheckJob(namespaces: NamespaceService) {
  return defineJob({
    name: "namespaces:recheck",
    schedule: "0 3 * * *",
    async run(_payload, helpers) {
      const ctx: RequestContext = { requestId: "namespaces:recheck", caller: Caller.system("namespace-recheck"), log: logger("jobs") };
      const { checked, failed } = await namespaces.recheckVerified(ctx);
      helpers.logger.info(`Rechecked ${checked} namespaces; ${failed.length} failed`);
    },
  });
}
