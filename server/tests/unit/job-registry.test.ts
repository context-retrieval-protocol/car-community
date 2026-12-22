import { parseCrontab, type JobHelpers } from "graphile-worker";
import { describe, expect, it, vi } from "vitest";
import { defineJob, JobRegistry } from "../../src/jobs/job-registry.js";

describe("JobRegistry", () => {
  const hourly = defineJob<{ id: string }>({ name: "endpoint-checks:run", schedule: "0 * * * *", run: vi.fn(async () => undefined) });
  const queued = defineJob({ name: "namespace:recheck", run: async () => undefined });

  it("lists registered jobs and builds the crontab from scheduled ones", () => {
    const registry = new JobRegistry().register(hourly, queued);
    expect(registry.names()).toEqual(["endpoint-checks:run", "namespace:recheck"]);
    expect(registry.crontab()).toBe("0 * * * * endpoint-checks:run");
  });

  it("builds a crontab graphile-worker accepts", () => {
    const crontab = new JobRegistry().register(hourly, queued).crontab();
    expect(parseCrontab(crontab).map((item) => item.task)).toEqual(["endpoint-checks:run"]);
  });

  it("refuses names graphile-worker cannot schedule", () => {
    expect(() => new JobRegistry().register(defineJob({ name: "rate-limits.prune", schedule: "* * * * *", run: async () => undefined }))).toThrow(/not valid/);
  });

  it("refuses the same job twice", () => {
    expect(() => new JobRegistry().register(hourly, hourly)).toThrow(/registered twice/);
  });

  it("hands each task's payload to its job", async () => {
    const tasks = new JobRegistry().register(hourly).taskList();
    await tasks["endpoint-checks:run"]?.({ id: "x" }, {} as JobHelpers);
    expect(hourly.run).toHaveBeenCalledWith({ id: "x" }, {});
  });
});
