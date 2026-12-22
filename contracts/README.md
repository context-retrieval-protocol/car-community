# Contracts

The registry's interfaces, as published with the CAR specification. They are the single source of truth: the server's request checks, the MCP tools, the portal's API client and the contract tests all read these files. Nothing here is edited by hand. The specification they belong to is in [docs/specification](../docs/specification/).

| File | What it defines |
|---|---|
| [`car-openapi.yaml`](car-openapi.yaml) | The REST API under `/v1` (OpenAPI 3.1, JSON Schema 2020-12) |
| [`car-mcp-tools.json`](car-mcp-tools.json) | The four read-only MCP tools: `ca_discover`, `ca_describe`, `ca_endpoints`, `ca_list_domains` |

To take a new version, run:

```bash
npm run contracts:sync -- <folder holding the new files>
```

The script copies both files, checks that they parse and that every operation has an `operationId`, and lists what changed.
