import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { Express } from "express";
import { MCP_PROTOCOL_VERSIONS } from "../../src/mcp/registry-mcp-server.js";
import { AS, as } from "./test-app.js";

/** The registry's app listening on a free local port, so a real MCP client can reach /mcp. */
export class McpTestServer {
  private server: Server | undefined;
  private url: URL | undefined;

  constructor(private readonly app: Express) {}

  start(): void {
    this.server = this.app.listen(0);
    this.url = new URL(`http://127.0.0.1:${(this.server.address() as AddressInfo).port}/mcp`);
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
  }

  /** An MCP client of the official SDK, connected, optionally signed in as someone. Modern clients pin the current revision; legacy ones use the 2025 handshake. */
  async connect(caller?: Parameters<typeof as>[0], era: "modern" | "legacy" = "modern"): Promise<Client> {
    if (!this.url) throw new Error("Start the server first");
    const client = new Client({ name: "car-test", version: "1.0.0" }, era === "modern" ? { versionNegotiation: { mode: { pin: MCP_PROTOCOL_VERSIONS[0]! } } } : {});
    const headers: Record<string, string> = caller ? { [AS]: as(caller) } : {};
    await client.connect(new StreamableHTTPClientTransport(this.url, { requestInit: { headers } }));
    return client;
  }
}

/** A tool's answer as the JSON it carries in its first text block. */
export function toolJson<T = Record<string, unknown>>(result: { content: unknown[]; structuredContent?: unknown }): T {
  return (result.structuredContent ?? JSON.parse((result.content[0] as { text: string }).text)) as T;
}
