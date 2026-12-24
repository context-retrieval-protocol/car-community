import { logger } from "./lib/logger.js";
import { startWorker } from "./start.js";

/** `node dist/worker.js`: runs only the job worker, for deployments that set RUN_JOBS_IN_PROCESS=false on the service. */
startWorker()
  .then(async (worker) => {
    const stop = async () => {
      await worker.stop();
      process.exit(0);
    };
    process.once("SIGTERM", () => void stop());
    process.once("SIGINT", () => void stop());
    await worker.done;
  })
  .catch((err: unknown) => {
    logger("worker").fatal({ err }, "Worker failed");
    process.exit(1);
  });
