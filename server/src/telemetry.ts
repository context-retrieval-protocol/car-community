// Loaded with node --import before the service starts, so instrumentation is in place before express, pg and pino
// are imported (N13). Does nothing unless OTEL_EXPORTER_OTLP_ENDPOINT is set; exporters, service name and sampling
// follow the standard OTEL_* environment variables.
import { register } from "node:module";
import { getNodeAutoInstrumentations } from "@opentelemetry/auto-instrumentations-node";
import { startNodeSdk } from "@opentelemetry/sdk-node";

if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT) {
  register("@opentelemetry/instrumentation/hook.mjs", import.meta.url);
  process.env.OTEL_SERVICE_NAME ??= "car-community";
  const sdk = startNodeSdk({
    instrumentations: getNodeAutoInstrumentations({ "@opentelemetry/instrumentation-fs": { enabled: false } }),
  });
  const stop = () => void sdk.shutdown();
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}
