import pg from "pg";
import type { Router } from "express";
import type { Config } from "./config/config.js";
import type { PrismaClient } from "./generated/prisma/client.js";
import { HealthController } from "./health/health.controller.js";
import { HealthService, type HealthProbe } from "./health/health.service.js";
import { JobRegistry } from "./jobs/job-registry.js";
import { AnonymousAuthenticator, type Authenticator } from "./lib/auth/authenticator.js";
import { Contracts } from "./lib/contracts.js";
import { createDb } from "./lib/db.js";
import type { BaseRouter, RouterDependencies } from "./lib/http/base-router.js";
import { logger } from "./lib/logger.js";
import { mcpRouter } from "./mcp/mcp.router.js";
import { RegistryMcpServer } from "./mcp/registry-mcp-server.js";
import { DescribeTool } from "./mcp/tools/describe.tool.js";
import { DiscoverTool } from "./mcp/tools/discover.tool.js";
import { EndpointsTool } from "./mcp/tools/endpoints.tool.js";
import { ListDomainsTool } from "./mcp/tools/list-domains.tool.js";
import { AuditEventRepository } from "./repositories/audit-event.repository.js";
import { AuthorityRepository, AuthorityWriter } from "./repositories/authority.repository.js";
import { DomainRepository } from "./repositories/domain.repository.js";
import { NamespaceRepository } from "./repositories/namespace.repository.js";
import { RateLimitRepository } from "./repositories/rate-limit.repository.js";
import { SettingsRepository } from "./repositories/settings.repository.js";
import { AuditWriter } from "./services/audit/audit-writer.js";
import { AuthorityService } from "./services/authorities/authority.service.js";
import { CadPresenter } from "./services/authorities/cad-presenter.js";
import type { ServiceDependencies } from "./services/base.service.js";
import { DomainService } from "./services/domains/domain.service.js";
import { rateLimitPruneJob } from "./services/rate-limit/rate-limit.jobs.js";
import { RateLimiter } from "./services/rate-limit/rate-limiter.js";
import { SeedImportService } from "./services/seed/seed-import.service.js";
import { SettingsService } from "./services/settings/settings.service.js";
import { AuthoritiesController } from "./v1/authorities/authorities.controller.js";
import { AuthoritiesRouter } from "./v1/authorities/authorities.router.js";
import { DomainsController } from "./v1/domains/domains.controller.js";
import { DomainsRouter } from "./v1/domains/domains.router.js";

/**
 * The composition root: builds every repository, service, controller and router once, from the configuration. Tests
 * build their own with a test database. Nothing else constructs these classes.
 */
export interface Container {
  config: Config;
  db: PrismaClient;
  contracts: Contracts;
  jobs: JobRegistry;
  authenticator: Authenticator;
  rateLimiter: RateLimiter;
  health: HealthController;
  services: {
    authorities: AuthorityService;
    domains: DomainService;
    settings: SettingsService;
    seed: SeedImportService;
  };
  /** Routers for the contract's /v1 operations. */
  v1Routers: BaseRouter[];
  mcp: RegistryMcpServer;
  /** The MCP endpoint: /mcp, and / on the MCP host. */
  mcpRouter: Router;
  /** Closes the database pools. */
  close(): Promise<void>;
}

export interface ContainerOptions {
  db?: PrismaClient;
  probes?: HealthProbe[];
  authenticator?: Authenticator;
  /** Count requests in this process only, instead of in the shared table. */
  inMemoryRateLimits?: boolean;
}

export function createContainer(config: Config, options: ContainerOptions = {}): Container {
  const db = options.db ?? createDb(config.DATABASE_URL, config.DATABASE_POOL_MAX);
  const deps: ServiceDependencies = { db, audit: new AuditWriter(new AuditEventRepository(db)) };
  const contracts = Contracts.instance();

  const authorityRepository = new AuthorityRepository(db);
  const settings = new SettingsService(deps, new SettingsRepository(db));
  const presenter = new CadPresenter(config.PUBLIC_URL);
  const services = {
    authorities: new AuthorityService(deps, authorityRepository, presenter),
    domains: new DomainService(deps, new DomainRepository(db)),
    settings,
    seed: new SeedImportService(deps, contracts, {
      authorities: authorityRepository,
      writer: new AuthorityWriter(db),
      domains: new DomainRepository(db),
      namespaces: new NamespaceRepository(db),
      registryId: config.REGISTRY_ID,
    }),
  };

  const rateLimitPool = options.inMemoryRateLimits ? undefined : new pg.Pool({ connectionString: config.DATABASE_URL, max: 2 });
  const routerDeps: RouterDependencies = { contracts, accessPolicy: settings };
  // The four tools in the contract's order. They call the same services as REST (F8).
  const mcp = new RegistryMcpServer(
    [
      new DiscoverTool(contracts, services.authorities),
      new DescribeTool(contracts, services.authorities),
      new EndpointsTool(contracts, services.authorities),
      new ListDomainsTool(contracts, services.domains),
    ],
    logger("mcp"),
  );
  // MCP shares REST discovery's access rule: the contract's listAuthorities requirement.
  const discoveryAccess = contracts.operation("listAuthorities");
  const jobs = new JobRegistry().register(rateLimitPruneJob(new RateLimitRepository(db)));

  return {
    config,
    db,
    contracts,
    jobs,
    authenticator: options.authenticator ?? new AnonymousAuthenticator(),
    rateLimiter: new RateLimiter(rateLimitPool),
    health: new HealthController(new HealthService(deps, options.probes ?? [])),
    services,
    v1Routers: [
      new AuthoritiesRouter(routerDeps, new AuthoritiesController(services.authorities)),
      new DomainsRouter(routerDeps, new DomainsController(services.domains)),
    ],
    mcp,
    mcpRouter: mcpRouter(mcp, discoveryAccess, settings, config.MCP_HOST),
    async close() {
      await mcp.close();
      await rateLimitPool?.end();
      await db.$disconnect();
    },
  };
}
