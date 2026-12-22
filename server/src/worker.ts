import { config } from "./config/config.js";
import { createContainer } from "./container.js";
import { logger } from "./lib/logger.js";

/** Runs only the job worker, for deployments that set RUN_JOBS_IN_PROCESS=false on the service. */
async function worker(): Promise<void> {
  const settings = config();
  const container = createContainer(settings);
  const runner = await container.jobs.start({ connectionString: settings.DATABASE_URL, concurrency: 4, log: logger("jobs") });
  const stop = async () => {
    await runner.stop();
    await container.db.$disconnect();
    process.exit(0);
  };
  process.once("SIGTERM", () => void stop());
  process.once("SIGINT", () => void stop());
  await runner.promise;
}

worker().catch((err: unknown) => {
  logger("worker").fatal({ err }, "Worker failed");
  process.exit(1);
});
