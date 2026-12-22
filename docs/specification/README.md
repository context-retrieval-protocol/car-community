# Specification

What this implementation is built to. The code follows these documents; when they change, the code changes, not the other way round.

| Document | Holds |
|---|---|
| [implementation-specification.md](implementation-specification.md) | Scope, decisions, functional (F1 to F26) and non-functional (N1 to N16) requirements, portal pages, technology, data model, build order |
| [api.md](api.md) | The REST and MCP interfaces in prose, CAD fields and a worked example |
| [`contracts/car-openapi.yaml`](../../contracts/car-openapi.yaml) | The REST contract (OpenAPI 3.1) |
| [`contracts/car-mcp-tools.json`](../../contracts/car-mcp-tools.json) | The four MCP tools |

Both implement [CAR Working Draft 0.3](https://github.com/context-retrieval-protocol/car-specification).
