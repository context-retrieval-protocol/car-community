import { defineJob } from "../../jobs/job-registry.js";
import type { RateLimitRepository } from "../../repositories/rate-limit.repository.js";

/** Removes ended rate-limit windows every five minutes, so the table stays small. */
export function rateLimitPruneJob(repository: RateLimitRepository) {
  return defineJob({
    name: "rate-limits:prune",
    schedule: "*/5 * * * *",
    run: async () => {
      await repository.pruneExpired();
    },
  });
}
