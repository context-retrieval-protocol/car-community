# Contracts

The registry's interfaces. They are the single source of truth: the server's request checks, the MCP tools, the portal's API client and the contract tests all read these files.

| File | What it defines |
|---|---|
| [`schemas/`](schemas/) | The CAR specification's JSON Schemas (schema version 0.12, Working Draft 0.12): the CAD (`cad.schema.json`), the registry interface (`authority-discovery-*`, `authority-description-*`, `endpoint-retrieval-*`, `registration-*`, `error`), the registration record, and the provider provisioning schemas of section 14.11 (`metadata`, `provider-record`, `provider-registration-*`, `namespace-allocation`, `provisioning-assertion-claims`, `provisioning-token-response`), which this registry loads but uses only when its host offers provisioning. Copied unchanged from the specification; never edited by hand. |
| [`car-openapi.yaml`](car-openapi.yaml) | The REST API under `/v1` (OpenAPI 3.1, JSON Schema 2020-12). It refers to the schemas above as `./schemas/<file>#<pointer>` and adds only this registry's own operations and fields. |
| [`car-mcp-tools.json`](car-mcp-tools.json) | The four read-only MCP tools, `ca_discover`, `ca_describe`, `ca_endpoints` and `ca_list_domains`, each bound to its CAR operation and using the specification's request and response schemas. |

The service resolves each schema by its `$id`, so the files are read unchanged. The TypeScript type generator cannot follow those references, so `scripts/bundle-contracts.mjs` writes a self-contained copy for it at build time (not committed).

To take a new version of the specification's schemas, run:

```bash
npm run contracts:sync -- <folder holding the specification's *.schema.json files>
```

The script copies them into `schemas/`, checks that each has an `$id` and compiles, refuses a set that lacks a schema the contract refers to, and lists what changed. A new `$id` is a new schema version (CAR section 22): update the references in the two contract files to match.
