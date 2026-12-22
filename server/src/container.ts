import type { Config } from "./config/config.js";
import type { PrismaClient } from "./generated/prisma/client.js";
import { HealthController } from "./health/health.controller.js";
import { HealthService, type HealthProbe } from "./health/health.service.js";
import { JobRegistry } from "./jobs/job-registry.js";
import { Contracts } from "./lib/contracts.js";
import { createDb } from "./lib/db.js";
import type { BaseRouter } from "./lib/http/base-router.js";
import { AuditEventRepository } from "./repositories/audit-event.repository.js";
import { AuditWriter } from "./services/audit/audit-writer.js";
import type { ServiceDependencies } from "./services/base.service.js";

/**
 * The composition root: builds every repository, service, controller and router once, from the configuration. Tests
 * build their own with a test database. Nothing else constructs these classes.
 */
export interface Container {
  config: Config;
  db: PrismaClient;
  contracts: Contracts;
  jobs: JobRegistry;
  health: HealthController;
  /** Routers for the contract's /v1 operations. Filled as each plan step adds its areas. */
  v1Routers: BaseRouter[];
}

export function createContainer(config: Config, options: { db?: PrismaClient; probes?: HealthProbe[] } = {}): Container {
  const db = options.db ?? createDb(config.DATABASE_URL, config.DATABASE_POOL_MAX);
  const deps: ServiceDependencies = { db, audit: new AuditWriter(new AuditEventRepository(db)) };
  return {
    config,
    db,
    contracts: Contracts.instance(),
    jobs: new JobRegistry(),
    health: new HealthController(new HealthService(deps, options.probes ?? [])),
    v1Routers: [],
  };
}
