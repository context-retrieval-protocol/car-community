import express, { type Express } from "express";
import type { Container } from "./container.js";
import { apiFront } from "./app.js";
import type { AuthoritySearch } from "./lib/contract-types.js";
import { BaseController } from "./lib/http/base-controller.js";
import { authorize } from "./lib/http/authorize.js";
import { notFoundHandler, problemHandler } from "./lib/http/problem-handler.js";
import { validate } from "./lib/http/validate.js";
import { logger } from "./lib/logger.js";
import { mcpRouter } from "./mcp/mcp.router.js";
import { RegistryMcpServer } from "./mcp/registry-mcp-server.js";
import { DiscoverTool } from "./mcp/tools/discover.tool.js";
import { AuthorityService, type AuthoritySearchSource } from "./services/authorities/authority.service.js";

class DiscoveryController extends BaseController<AuthoritySearchSource> {
  constructor(search: AuthoritySearchSource) {
    super(search);
  }

  list = this.action((ctx, input) => this.service.list(ctx, AuthorityService.fromRest(input.query as AuthoritySearch)));
}

/**
 * An application that only finds authorities, from a search its host supplies: GET /v1/authorities and MCP's
 * ca_discover at /mcp, with the registry's own contract, access rule, sign-in and rate limits. A host serving many
 * registries uses it for a directory across them; each result names where it came from (sourceRegistry).
 */
export function createDiscoveryApp(container: Container, search: AuthoritySearchSource): Express {
  const app = express();
  apiFront(app, container, () => true);

  const { contracts } = container;
  const access = contracts.operation("listAuthorities");
  const policy = container.services.settings;
  const controller = new DiscoveryController(search);
  app.get(access.expressPath, authorize(access, policy), validate(access, contracts), controller.list);
  const mcp = new RegistryMcpServer([new DiscoverTool(contracts, search)], logger("mcp"));
  app.use(mcpRouter(mcp, access, policy));

  app.use(notFoundHandler());
  app.use(problemHandler({ resourceMetadataUrl: container.resourceMetadataUrl }));
  return app;
}
