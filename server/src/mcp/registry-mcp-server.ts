import { toNodeHandler, type NodeMcpRequestHandler } from "@modelcontextprotocol/node";
import {
  createMcpHandler,
  ProtocolError,
  ProtocolErrorCode,
  Server,
  type AuthInfo,
  type McpHttpHandler,
  type McpRequestContext,
  type Tool,
} from "@modelcontextprotocol/server";
import type { Logger } from "pino";
import { InternalError } from "../lib/errors.js";
import type { RequestContext } from "../lib/request-context.js";
import { SERVICE_INFO } from "../lib/service-info.js";
import { UNTRUSTED_NOTICE, type BaseTool } from "./base-tool.js";

/** N14: the current MCP revision and the one before it. The first 2025-era entry is what the 2025 handshake offers. */
export const MCP_PROTOCOL_VERSIONS = ["2026-07-28", "2025-11-25"];

/** Where the registry's RequestContext rides into the SDK: the pass-through authentication slot of each request. */
const CONTEXT_KEY = "carRequestContext";

/**
 * The registry's MCP server (CAR draft 13, 17.1): the four read-only tools over Streamable HTTP, built with the
 * official SDK. It serves MCP 2026-07-28 (no sessions, server/discover, Mcp-Method and Mcp-Name headers) and, through
 * the SDK's stateless fallback, the 2025 revisions before it (N14). Each request gets its own server instance, so the
 * service keeps no MCP state between requests (N3).
 */
export class RegistryMcpServer {
  private readonly handler: McpHttpHandler;
  private readonly byName: Map<string, BaseTool>;

  constructor(
    private readonly tools: BaseTool[],
    log: Logger,
  ) {
    this.byName = new Map(tools.map((t) => [t.name, t]));
    this.handler = createMcpHandler((ctx) => this.serverFor(ctx), {
      legacy: "stateless",
      // The tools answer at once; no progress or streaming is needed.
      responseMode: "json",
      onerror: (err) => log.warn({ err }, "MCP request rejected"),
      logger: { debug: (...args) => log.debug({ args }, "MCP"), warn: (...args) => log.warn({ args }, "MCP") },
    });
  }

  /** The authentication info to attach to a request, carrying the registry's context for the tools. */
  static authInfoFor(ctx: RequestContext): AuthInfo {
    return { token: "", clientId: ctx.caller.actor, scopes: [], extra: { [CONTEXT_KEY]: ctx } };
  }

  /** A Node handler for (req, res, parsedBody). */
  nodeHandler(): NodeMcpRequestHandler {
    return toNodeHandler(this.handler);
  }

  async close(): Promise<void> {
    await this.handler.close();
  }

  private serverFor(mcp: McpRequestContext): Server {
    const ctx = mcp.authInfo?.extra?.[CONTEXT_KEY] as RequestContext | undefined;
    // Every request passes through the registry's routes first; a request without a context is a wiring fault.
    if (!ctx) throw new InternalError();
    const server = new Server(
      { name: SERVICE_INFO.name, title: SERVICE_INFO.title, version: SERVICE_INFO.version },
      { capabilities: { tools: {} }, instructions: UNTRUSTED_NOTICE, supportedProtocolVersions: MCP_PROTOCOL_VERSIONS },
    );
    // Tools in the contract's fixed order, described exactly as the contract describes them.
    server.setRequestHandler("tools/list", async () => ({ tools: this.tools.map((t) => t.definition() as unknown as Tool) }));
    server.setRequestHandler("tools/call", async (request) => {
      const tool = this.byName.get(request.params.name);
      if (!tool) throw new ProtocolError(ProtocolErrorCode.InvalidParams, `Unknown tool: ${request.params.name}`);
      return tool.call(ctx, request.params.arguments ?? {});
    });
    return server;
  }
}
