import { pino, type Logger } from "pino";
import { config } from "../config/config.js";

let root: Logger | undefined;

/** Structured JSON logs to stdout (N13). One root logger; areas take a child with their name. */
export function logger(area?: string): Logger {
  root ??= pino({
    level: config().LOG_LEVEL,
    base: { service: config().OTEL_SERVICE_NAME },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: { paths: ["req.headers.authorization", "req.headers.cookie"], remove: true },
  });
  return area ? root.child({ area }) : root;
}
