import type { Server } from "node:http";
import type { Runner } from "graphile-worker";
import { createApp } from "./app.js";
import { config } from "./config/config.js";
import { createContainer } from "./container.js";
import { Caller } from "./lib/caller.js";
import { logger } from "./lib/logger.js";

/** Starts the registry service: HTTP, and the job worker unless a separate worker process runs it. */
async function main(): Promise<void> {
  const log = logger("main");
  const settings = config();
  let runner: Runner | undefined;
  let runnerFailed = false;
  const container = createContainer(settings, {
    probes: settings.RUN_JOBS_IN_PROCESS ? [{ name: "jobs", healthy: () => runner !== undefined && !runnerFailed }] : [],
  });

  // The first administrator: a group from the configuration, until an administrator has assigned roles.
  if (settings.INITIAL_ADMINISTRATOR_GROUP) {
    const ctx = { requestId: "start", caller: Caller.system("start"), log };
    if (await container.services.access.ensureInitialAdministrator(ctx, settings.INITIAL_ADMINISTRATOR_GROUP)) {
      log.info({ group: settings.INITIAL_ADMINISTRATOR_GROUP }, "Gave the initial administrator group its role");
    }
  }
  if (!settings.OIDC_ISSUER) log.info("Sign-in is off: no identity provider is configured, every caller is anonymous");

  if (settings.RUN_JOBS_IN_PROCESS) {
    runner = await container.jobs.start({ connectionString: settings.DATABASE_URL, concurrency: 2, log: logger("jobs") });
    runner.promise.catch((err: unknown) => {
      runnerFailed = true;
      log.error({ err }, "Job worker stopped");
    });
  }

  const app = createApp(container);
  const server: Server = app.listen(settings.PORT, () => log.info({ port: settings.PORT }, "Registry listening"));

  const shutdown = async (signal: string) => {
    log.info({ signal }, "Shutting down");
    server.close();
    await runner?.stop();
    await container.close();
    process.exit(0);
  };
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
  process.once("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((err: unknown) => {
  logger("main").fatal({ err }, "Registry failed to start");
  process.exit(1);
});
