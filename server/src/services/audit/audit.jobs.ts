import { defineJob } from "../../jobs/job-registry.js";
import type { AuditEventRepository } from "../../repositories/audit-event.repository.js";

/** Every day at 04:00: removes audit events older than the retention period in settings, 7 years by default (N9). */
export function auditRetentionJob(events: AuditEventRepository) {
  return defineJob({
    name: "audit:prune",
    schedule: "0 4 * * *",
    async run(_payload, helpers) {
      const removed = await events.prune();
      helpers.logger.info(`Removed ${removed} audit events older than the retention period`);
    },
  });
}
