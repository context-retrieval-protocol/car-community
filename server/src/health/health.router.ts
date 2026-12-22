import { Router } from "express";
import type { HealthController } from "./health.controller.js";

/** /healthz and /readyz are operational endpoints, outside the CAR contract and open to anyone. */
export function healthRouter(controller: HealthController): Router {
  return Router().get("/healthz", controller.live).get("/readyz", controller.ready);
}
