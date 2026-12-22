import { makeWorkerUtils } from "graphile-worker";
import { describe, expect, it } from "vitest";
import { defineJob, JobRegistry } from "../../src/jobs/job-registry.js";
import { silentLog } from "../support/fixtures.js";
import { TEST_ENV } from "../support/env.js";

describe("Job worker", () => {
  it("runs a queued job as the application role", async () => {
    let resolveRan: (payload: unknown) => void = () => undefined;
    const ran = new Promise((resolve) => (resolveRan = resolve));
    const registry = new JobRegistry().register(defineJob<{ n: number }>({ name: "test:ping", run: async (payload) => resolveRan(payload) }));

    const runner = await registry.start({ connectionString: TEST_ENV.DATABASE_URL ?? "", concurrency: 1, log: silentLog });
    const utils = await makeWorkerUtils({ connectionString: TEST_ENV.DATABASE_URL });
    try {
      await utils.addJob("test:ping", { n: 7 });
      expect(await ran).toEqual({ n: 7 });
    } finally {
      await utils.release();
      await runner.stop();
    }
  });
});
