# Architecture

One Node.js service serves the portal, the REST API under `/v1` and the MCP endpoint at `/mcp`, from one container image and one PostgreSQL database. REST and MCP call the same services, so every rule (who may see an authority, who may change it, how paging works) exists once. How a request passes through the code, layer by layer, is in [DEVELOPING.md](../DEVELOPING.md#how-a-request-is-handled).

```mermaid
flowchart TB
  people["People in a browser"]
  automation["Automation"]
  agents["Agents (MCP clients)"]

  subgraph image["One container image"]
    portal["Portal (React, shadcn/ui)"]
    rest["REST /v1: router, validator, controller"]
    mcp["MCP /mcp: one tool class each"]
    jobs["Jobs (graphile-worker)"]
    services["Services: rules, visibility, roles, audit"]
    fetcher["Safe fetcher and DNS resolver"]
    repos["Repositories (Prisma, text search in SQL)"]
  end

  db[("PostgreSQL: one database, audit log append-only")]
  outside["Authority endpoints, DNS"]

  people --> portal
  portal --> rest
  automation --> rest
  agents --> mcp
  rest --> services
  mcp --> services
  jobs --> services
  services --> repos
  services --> fetcher
  repos --> db
  fetcher -- "endpoint and DNS checks" --> outside
```

## Parts

| Part | What it is | Where |
| --- | --- | --- |
| Portal | A single-page app built into the image and served by the service. It uses only the REST API, through a client generated from the contract. | [`portal/`](../portal/) |
| REST API | One router and one controller per area. Each operation is mounted from the OpenAPI contract by its `operationId`, which also gives its minimum role and request schemas. | [`server/src/v1/`](../server/src/v1/) |
| MCP endpoint | The four read-only tools, each checked against [`car-mcp-tools.json`](../contracts/car-mcp-tools.json). They call the same services as REST and answer in the specification's schemas. | [`server/src/mcp/`](../server/src/mcp/) |
| Services | All rules: drafts, checks, review, publication, status, verifications, namespaces, access, audit, settings. Every change and its audit record are written in one transaction. | [`server/src/services/`](../server/src/services/) |
| Repositories | All queries, on Prisma. Text search and the visibility filter are SQL here. | [`server/src/repositories/`](../server/src/repositories/) |
| Jobs | Hourly endpoint checks, the daily namespace recheck and the daily audit retention, on graphile-worker in the same database. | `*.jobs.ts` beside their services |
| Safe fetcher | The only way the registry reaches outside addresses: HTTPS only, one DNS resolution per check, no redirects, five-second limit, and private, loopback and cloud metadata addresses refused unless an administrator allows a private network (decision 23). | [`server/src/lib/net/`](../server/src/lib/net/) |
| Database | Every record, including sessions, rate-limit counters and the job queue. The service's database role may only add to and read the audit log; retention removes events through one database function. | [`server/prisma/`](../server/prisma/) |

## Contracts

[`contracts/`](../contracts/) is the single source of truth for every interface. The CAR specification's JSON Schemas are copied there unchanged; [`car-openapi.yaml`](../contracts/car-openapi.yaml) and [`car-mcp-tools.json`](../contracts/car-mcp-tools.json) reference them (decision 14). The service validates every request and every MCP answer against them, and the server's and portal's types are generated from them, so no part of the code declares its own copy of an interface.

## Running it

- **One process or two.** By default the service runs the job worker too. With `RUN_JOBS_IN_PROCESS=false` the service only answers requests, and the same image runs the worker on its own (`node dist/worker.js`).
- **More than one instance.** Instances keep no state of their own: sessions, rate limits and the job queue are in the database. Several instances can run behind any load balancer, and graphile-worker runs each scheduled job once. A settings change reaches the other instances within five seconds.
- **Sign-in.** People sign in with the organization's own OpenID Connect provider; agents and automation send OAuth access tokens issued for this registry. Roles come from the provider's groups, mapped on the Access page (decision 11). With no provider configured, every caller is anonymous.

Running and upgrading a registry are in [deployment.md](deployment.md), its settings in [configuration.md](configuration.md), and backups and the load test in [operations.md](operations.md).

## Trust

- **What publishers declare is untrusted.** The portal shows a CAD as plain text, a CAD is at most 256 KB, and every MCP answer tells the agent that results are data, not instructions.
- **Declared and verified information are kept apart.** A publisher's CAD never carries the fields only the registry writes (`version`, `status`, `verification` and the dates). Verifications are the registry's own records, one claim at a time, and a new version that changes what a claim is about drops it (decision 21).
- **Every change is audited.** Each change is recorded with who made it, in the same transaction as the change itself.
