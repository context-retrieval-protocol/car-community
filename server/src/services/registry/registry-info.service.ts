import { CAD_SCHEMA_ID } from "../../lib/cad/declared-cad.js";
import type { RegistryInfo } from "../../lib/contract-types.js";
import type { Contracts } from "../../lib/contracts.js";
import { SERVICE_INFO } from "../../lib/service-info.js";

/** The key under which each tool names its logical CAR operation (contracts/car-mcp-tools.json). */
export const OPERATION_META = "com.contextauthorityregistry/operation";

/** The REST operation that answers the same as each MCP tool (F8). */
const REST_FOR_TOOL: Record<string, string> = {
  ca_discover: "listAuthorities",
  ca_describe: "getAuthority",
  ca_endpoints: "getEndpoints",
  ca_list_domains: "listDomains",
};

/**
 * What this registry implements (CAR 13.9 and 22): the specification schema identifiers it supports and how each
 * logical CAR operation is bound to an MCP tool and a REST operation. Built from the contract files alone.
 */
export class RegistryInfoService {
  private readonly info: RegistryInfo;

  constructor(contracts: Contracts, registryId: string, options: { provisioning?: boolean } = {}) {
    this.info = {
      registryId,
      name: SERVICE_INFO.title,
      specification: { name: "CAR", schemaVersion: CAD_SCHEMA_ID.split("/").at(-2) as string },
      schemas: contracts.schemaIds(options),
      operations: contracts.allTools().map((tool) => ({
        operation: String(tool._meta?.[OPERATION_META]),
        tool: tool.name,
        restOperation: REST_FOR_TOOL[tool.name] as string,
      })),
    };
  }

  describe(): RegistryInfo {
    return this.info;
  }
}
