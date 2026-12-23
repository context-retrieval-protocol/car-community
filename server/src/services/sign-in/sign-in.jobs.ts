import { defineJob } from "../../jobs/job-registry.js";
import type { SignInService } from "./sign-in.service.js";

/** Removes expired portal sessions and abandoned sign-ins every hour. */
export function sessionPruneJob(signIn: SignInService) {
  return defineJob({
    name: "sessions:prune",
    schedule: "17 * * * *",
    run: async () => {
      await signIn.pruneExpired();
    },
  });
}
