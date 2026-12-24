import { logger } from "./lib/logger.js";
import { startRegistry } from "./start.js";

/** `node dist/main.js`: starts the registry service and stops it cleanly on SIGTERM or SIGINT. */
startRegistry()
  .then((registry) => {
    const log = logger("main");
    const shutdown = async (signal: string) => {
      log.info({ signal }, "Shutting down");
      await registry.stop();
      process.exit(0);
    };
    process.once("SIGTERM", () => void shutdown("SIGTERM"));
    process.once("SIGINT", () => void shutdown("SIGINT"));
  })
  .catch((err: unknown) => {
    logger("main").fatal({ err }, "Registry failed to start");
    process.exit(1);
  });
