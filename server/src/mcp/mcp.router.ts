import { Router, type Request } from "express";
import type { AccessPolicy } from "../lib/http/access-policy.js";
import { authorize, type AccessRequirement } from "../lib/http/authorize.js";
import { RegistryMcpServer } from "./registry-mcp-server.js";

/**
 * Mounts the MCP endpoint at /mcp, and at / on the dedicated MCP host when one is configured. Access follows the same
 * rule as REST discovery (F8): readers, or anyone while anonymous discovery is on. Authentication and rate limits
 * run before this, as for every API request.
 */
export function mcpRouter(server: RegistryMcpServer, access: AccessRequirement, policy: AccessPolicy, mcpHost?: string): Router {
  const handle = server.nodeHandler();
  const paths = mcpHost ? ["/mcp", "/"] : ["/mcp"];
  return Router().all(
    paths,
    (req, _res, next) => (req.path === "/" && req.hostname !== mcpHost ? next("router") : next()),
    authorize(access, policy),
    async (req, res, next) => {
      try {
        (req as Request & { auth?: unknown }).auth = RegistryMcpServer.authInfoFor(req.context);
        await handle(req as unknown as Parameters<typeof handle>[0], res, req.body);
      } catch (error) {
        next(error);
      }
    },
  );
}
