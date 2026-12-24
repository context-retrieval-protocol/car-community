import { afterEach, describe, expect, it } from "vitest";
import { loadConfig, type RunningRegistry, startRegistry, startWorker } from "../../src/index.js";
import type { Authenticator } from "../../src/lib/auth/authenticator.js";
import { Caller } from "../../src/lib/caller.js";

/** Signs every request in as an administrator, so a test can see that the container used it. */
const everyoneAdministrator: Authenticator = {
  authenticate: async () => Caller.signedIn({ subject: "embedder", groups: [] }, ["administrator"], []),
};

/** The test configuration, on a port the system chooses (an embedding program may pass 0; the environment may not). */
const settings = (env: Record<string, string> = {}) => ({ ...loadConfig({ ...process.env, ...env }), PORT: 0 });

describe("the server's public interface", () => {
  let running: RunningRegistry | undefined;
  afterEach(async () => {
    await running?.stop();
    running = undefined;
  });

  it("startRegistry serves on the port it reports, and stop() closes it", async () => {
    running = await startRegistry({ config: settings() });
    const base = `http://127.0.0.1:${running.port}`;
    expect((await fetch(`${base}/healthz`)).status).toBe(200);
    expect(await (await fetch(`${base}/readyz`)).json()).toEqual({ status: "ok", checks: { database: "ok" } });

    const stopped = running;
    running = undefined;
    await stopped.stop();
    await expect(fetch(`${base}/healthz`)).rejects.toThrow();
  });

  it("startRegistry builds the container with the caller's options and keeps its own job probe", async () => {
    running = await startRegistry({
      config: settings({ RUN_JOBS_IN_PROCESS: "true" }),
      container: { authenticator: everyoneAdministrator, probes: [{ name: "upstream", healthy: () => false }] },
    });
    // The caller's authenticator is used: settings are for administrators only.
    expect((await fetch(`http://127.0.0.1:${running.port}/v1/settings`)).status).toBe(200);
    const res = await fetch(`http://127.0.0.1:${running.port}/readyz`);
    expect(res.status).toBe(503);
    expect(((await res.json()) as { checks: unknown }).checks).toEqual({ database: "ok", upstream: "failed", jobs: "ok" });
  });

  it("startWorker runs the job worker until stop()", async () => {
    const worker = await startWorker({ config: settings() });
    await worker.stop();
    await expect(worker.done).resolves.toBeUndefined();
  });
});
