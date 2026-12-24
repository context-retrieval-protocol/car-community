import pg from "pg";
import type { Router } from "express";
import type { Config } from "./config/config.js";
import type { PrismaClient } from "./generated/prisma/client.js";
import { AuthController } from "./auth/auth.controller.js";
import { authRouter } from "./auth/auth.router.js";
import { HealthController } from "./health/health.controller.js";
import { HealthService, type HealthProbe } from "./health/health.service.js";
import { JobRegistry } from "./jobs/job-registry.js";
import { AnonymousAuthenticator, type Authenticator } from "./lib/auth/authenticator.js";
import { JwtTokenVerifier } from "./lib/auth/bearer-token-verifier.js";
import { OidcAuthenticator } from "./lib/auth/oidc-authenticator.js";
import { OidcProvider } from "./lib/auth/oidc-provider.js";
import { SessionCookie } from "./lib/auth/session-cookie.js";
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
import { RoleAssignmentRepository } from "./repositories/role-assignment.repository.js";
import { SessionRepository } from "./repositories/session.repository.js";
import { SettingsRepository } from "./repositories/settings.repository.js";
import { AccessService } from "./services/access/access.service.js";
import { AuditWriter } from "./services/audit/audit-writer.js";
import { AuthorityService } from "./services/authorities/authority.service.js";
import { CadPresenter } from "./services/authorities/cad-presenter.js";
import type { ServiceDependencies } from "./services/base.service.js";
import { DomainService } from "./services/domains/domain.service.js";
import { NamespaceService } from "./services/namespaces/namespace.service.js";
import { DraftChecks } from "./services/drafts/draft-checks.js";
import { DraftService } from "./services/drafts/draft.service.js";
import { DraftPresenter } from "./services/drafts/draft-presenter.js";
import { ReviewService } from "./services/drafts/review.service.js";
import { RegistrationService } from "./services/drafts/registration.service.js";
import { Publication } from "./services/authorities/publication.js";
import { StatusService } from "./services/authorities/status.service.js";
import { VerificationService } from "./services/authorities/verification.service.js";
import { EndpointCheckService } from "./services/authorities/endpoint-check.service.js";
import { endpointCheckJob } from "./services/authorities/endpoint-check.jobs.js";
import { namespaceRecheckJob } from "./services/namespaces/namespace.jobs.js";
import { AlertService } from "./services/alerts/alert.service.js";
import { AuditService } from "./services/audit/audit.service.js";
import { auditRetentionJob } from "./services/audit/audit.jobs.js";
import { AuditController } from "./v1/audit/audit.controller.js";
import { AuditRouter } from "./v1/audit/audit.router.js";
import { SettingsController } from "./v1/settings/settings.controller.js";
import { SettingsRouter } from "./v1/settings/settings.router.js";
import { type Mailer, NoMailer, SmtpMailer } from "./lib/mail/mailer.js";
import { RegistrationsController } from "./v1/registrations/registrations.controller.js";
import { RegistrationsRouter } from "./v1/registrations/registrations.router.js";
import { DraftRepository } from "./repositories/draft.repository.js";
import { type EndpointProbe, SafeEndpointProbe } from "./lib/net/endpoint-probe.js";
import { DraftsController } from "./v1/drafts/drafts.controller.js";
import { DraftsRouter } from "./v1/drafts/drafts.router.js";
import { DnsTxtResolver, type TxtResolver } from "./lib/dns/txt-resolver.js";
import { NamespacesController } from "./v1/namespaces/namespaces.controller.js";
import { NamespacesRouter } from "./v1/namespaces/namespaces.router.js";
import { RegistryInfoService } from "./services/registry/registry-info.service.js";
import { rateLimitPruneJob } from "./services/rate-limit/rate-limit.jobs.js";
import { RateLimiter } from "./services/rate-limit/rate-limiter.js";
import { SeedImportService } from "./services/seed/seed-import.service.js";
import { SettingsService } from "./services/settings/settings.service.js";
import { sessionPruneJob } from "./services/sign-in/sign-in.jobs.js";
import { SignInService } from "./services/sign-in/sign-in.service.js";
import { RoleAssignmentsController } from "./v1/access/role-assignments.controller.js";
import { RoleAssignmentsRouter } from "./v1/access/role-assignments.router.js";
import { AuthoritiesController } from "./v1/authorities/authorities.controller.js";
import { AuthoritiesRouter } from "./v1/authorities/authorities.router.js";
import { DomainsController } from "./v1/domains/domains.controller.js";
import { DomainsRouter } from "./v1/domains/domains.router.js";
import { RegistryController } from "./v1/registry/registry.controller.js";
import { RegistryRouter } from "./v1/registry/registry.router.js";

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
    access: AccessService;
    /** Present when an identity provider is configured. */
    signIn: SignInService | undefined;
    authorities: AuthorityService;
    domains: DomainService;
    namespaces: NamespaceService;
    drafts: DraftService;
    review: ReviewService;
    status: StatusService;
    verifications: VerificationService;
    endpointChecks: EndpointCheckService;
    audit: AuditService;
    registrations: RegistrationService;
    settings: SettingsService;
    seed: SeedImportService;
  };
  /** Routers for the contract's /v1 operations. */
  v1Routers: BaseRouter[];
  mcp: RegistryMcpServer;
  /** The MCP endpoint: /mcp, and / on the MCP host. */
  mcpRouter: Router;
  /** The portal's sign-in (/auth) and, with sign-in on, the protected resource metadata. */
  authRouter: Router;
  /** Where 401 answers point MCP clients (RFC 9728), when sign-in is on. */
  resourceMetadataUrl: string | undefined;
  /** Closes the database pools. */
  close(): Promise<void>;
}

export interface ContainerOptions {
  db?: PrismaClient;
  probes?: HealthProbe[];
  authenticator?: Authenticator;
  /** Count requests in this process only, instead of in the shared table. */
  inMemoryRateLimits?: boolean;
  /** Where namespace checks look up TXT records; the system's DNS by default. */
  txtResolver?: TxtResolver;
  /** How draft checks reach publishers' endpoints; the safe fetcher by default. */
  endpointProbe?: EndpointProbe;
  /** Where alert emails go; SMTP from the configuration by default, or none when SMTP_URL is unset. */
  mailer?: Mailer;
}

export function createContainer(config: Config, options: ContainerOptions = {}): Container {
  const db = options.db ?? createDb(config.DATABASE_URL, config.DATABASE_POOL_MAX);
  const auditEvents = new AuditEventRepository(db);
  const deps: ServiceDependencies = { db, audit: new AuditWriter(auditEvents) };
  const contracts = Contracts.instance();

  const authorityRepository = new AuthorityRepository(db);
  const settings = new SettingsService(deps, new SettingsRepository(db));
  const presenter = new CadPresenter(config.REGISTRY_ID ?? config.PUBLIC_URL);
  const draftRepository = new DraftRepository(db);
  // Endpoint checks reach public addresses, and the private networks an administrator allowed (N6).
  const endpointProbe = options.endpointProbe ?? new SafeEndpointProbe({}, () => settings.allowedPrivateNetworks());
  const mailer = options.mailer ?? (config.SMTP_URL ? new SmtpMailer(config.SMTP_URL, config.ALERT_FROM) : new NoMailer());
  const alerts = new AlertService(deps, mailer, config.ALERT_EMAILS, logger("alerts"), config.PUBLIC_URL);
  const authorityService = new AuthorityService(deps, authorityRepository, presenter);
  const publication = new Publication(authorityRepository, new AuthorityWriter(db), presenter.registryId);
  const draftPresenter = new DraftPresenter(authorityRepository);
  const status = new StatusService(deps, authorityRepository, new AuthorityWriter(db), presenter);
  const verifications = new VerificationService(deps, authorityRepository, new AuthorityWriter(db), presenter, settings);
  const draftChecks = new DraftChecks({
    contracts,
    authorities: authorityRepository,
    drafts: draftRepository,
    namespaces: new NamespaceRepository(db),
    probe: endpointProbe,
  });
  const drafts = new DraftService(deps, draftRepository, authorityRepository, draftChecks, contracts, draftPresenter);
  const review = new ReviewService(deps, draftRepository, draftChecks, publication, settings, draftPresenter, authorityService);
  const access = new AccessService(deps, new RoleAssignmentRepository(db), new NamespaceRepository(db));
  const signInParts = signIn(config, db, access);
  const services = {
    access,
    signIn: signInParts?.service,
    authorities: authorityService,
    domains: new DomainService(deps, new DomainRepository(db)),
    namespaces: new NamespaceService(deps, new NamespaceRepository(db), options.txtResolver ?? new DnsTxtResolver(), alerts),
    audit: new AuditService(deps, auditEvents),
    endpointChecks: new EndpointCheckService(deps, authorityRepository, new AuthorityWriter(db), endpointProbe, settings, authorityService),
    drafts,
    review,
    status,
    verifications,
    registrations: new RegistrationService(authorityRepository, draftRepository, drafts, review, publication),
    settings,
    seed: new SeedImportService(deps, contracts, {
      authorities: authorityRepository,
      writer: new AuthorityWriter(db),
      domains: new DomainRepository(db),
      namespaces: new NamespaceRepository(db),
      publication,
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
  if (signInParts) jobs.register(sessionPruneJob(signInParts.service));
  jobs.register(endpointCheckJob(services.endpointChecks), namespaceRecheckJob(services.namespaces), auditRetentionJob(auditEvents));

  return {
    config,
    db,
    contracts,
    jobs,
    authenticator: options.authenticator ?? signInParts?.authenticator ?? new AnonymousAuthenticator(),
    rateLimiter: new RateLimiter(rateLimitPool),
    health: new HealthController(new HealthService(deps, options.probes ?? [])),
    services,
    v1Routers: [
      new AuthoritiesRouter(routerDeps, new AuthoritiesController(services.authorities, services.status, services.verifications, services.endpointChecks)),
      new DomainsRouter(routerDeps, new DomainsController(services.domains)),
      new RoleAssignmentsRouter(routerDeps, new RoleAssignmentsController(services.access)),
      new NamespacesRouter(routerDeps, new NamespacesController(services.namespaces)),
      new DraftsRouter(routerDeps, new DraftsController(services.drafts, services.review)),
      new RegistrationsRouter(routerDeps, new RegistrationsController(services.registrations)),
      new AuditRouter(routerDeps, new AuditController(services.audit)),
      new SettingsRouter(routerDeps, new SettingsController(settings)),
      new RegistryRouter(routerDeps, new RegistryController(new RegistryInfoService(contracts, presenter.registryId))),
    ],
    mcp,
    mcpRouter: mcpRouter(mcp, discoveryAccess, settings, config.MCP_HOST),
    authRouter: authRouter(new AuthController(signInParts?.service, signInParts?.cookie ?? new SessionCookie(config.PUBLIC_URL), signInParts?.resource)),
    resourceMetadataUrl: signInParts ? new URL("/.well-known/oauth-protected-resource", config.PUBLIC_URL).href : undefined,
    async close() {
      await mcp.close();
      await rateLimitPool?.end();
      await db.$disconnect();
    },
  };
}

/**
 * Sign-in, when the configuration names an identity provider (OIDC_ISSUER): portal sessions, bearer tokens for this
 * registry's audience, and the authenticator that accepts both. Without one, every caller is anonymous.
 */
function signIn(config: Config, db: PrismaClient, roles: AccessService) {
  if (!config.OIDC_ISSUER || !config.OIDC_CLIENT_ID) return undefined;
  const provider = new OidcProvider({
    issuer: config.OIDC_ISSUER,
    clientId: config.OIDC_CLIENT_ID,
    ...(config.OIDC_CLIENT_SECRET ? { clientSecret: config.OIDC_CLIENT_SECRET } : {}),
  });
  const audience = config.OIDC_AUDIENCE ?? config.PUBLIC_URL;
  const cookie = new SessionCookie(config.PUBLIC_URL);
  const service = new SignInService(provider, new SessionRepository(db), {
    publicUrl: config.PUBLIC_URL,
    scopes: config.OIDC_SCOPES,
    groupsClaim: config.OIDC_GROUPS_CLAIM,
    sessionTtlHours: config.SESSION_TTL_HOURS,
  });
  const tokens = new JwtTokenVerifier({ issuer: config.OIDC_ISSUER, audience, groupsClaim: config.OIDC_GROUPS_CLAIM }, () => provider.jwksUri());
  // Changes made with the session cookie must come from the registry's own pages (and the development server's).
  const origins = [new URL(config.PUBLIC_URL).origin, ...config.CORS_ORIGINS];
  const authenticator = new OidcAuthenticator({ tokens, sessions: service, roles, cookie }, origins);
  return { service, cookie, authenticator, resource: { resource: audience, issuer: config.OIDC_ISSUER } };
}
