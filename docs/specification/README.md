# Specification

What this implementation is built to. The code follows these documents; when they change, the code changes, not the other way round.

| Document | Holds |
|---|---|
| [implementation-specification.md](implementation-specification.md) | Scope, answers to the draft's open questions, numbered implementation decisions, lifecycle, functional (F1 to F26) and non-functional (N1 to N16) requirements, portal pages, technology, data model, build order |
| [api.md](api.md) | The REST and MCP interfaces in prose, CAD fields and a worked example |
| [`contracts/car-openapi.yaml`](../../contracts/car-openapi.yaml) | The REST contract (OpenAPI 3.1) |
| [`contracts/car-mcp-tools.json`](../../contracts/car-mcp-tools.json) | The four MCP tools |

Both implement the [CAR specification](https://claude.ai/artifact/SahgnYeytaaCGc11rqkCtM) as updated on 2026-12-23, whose JSON Schemas (CAD and registry interface, schema version 0.10, moved to Working Draft 0.12's version 0.12 on 2026-12-28) are in [`contracts/schemas`](../../contracts/schemas/). It replaced [Working Draft 0.3](https://github.com/context-retrieval-protocol/car-specification), which published no schemas.
