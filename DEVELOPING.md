# Developing CAR Community

How the code is organized and how to work on it. For running the registry, see [README.md](README.md); for contributing rules (DCO sign-off, licensing), see [CONTRIBUTING.md](CONTRIBUTING.md).

## Prerequisites

- Node.js 24 (`.nvmrc`) and npm 11
- Docker, for PostgreSQL and Keycloak

## First run

```bash
npm ci
docker compose -f docker/docker-compose.yml up -d postgres keycloak
cp .env.example server/.env
npm run migrate:dev --workspace server
npm run dev --workspace server        # http://localhost:8480
npm run dev --workspace portal        # http://localhost:5173, proxies the API
```

## Checks before a pull request

```bash
npm run lint
npm run typecheck
npm test            # unit and integration tests; integration tests need the compose PostgreSQL
npm run build
```

Integration tests rebuild the `car_test` database with the real migrations at the start of every run. Point them elsewhere with `TEST_DATABASE_URL` (the application role) and `TEST_DATABASE_MIGRATION_URL` (the owner).

Every new test must be seen failing with the code it covers reverted, before it counts.

## Layout

```
contracts/   car-openapi.yaml and car-mcp-tools.json: the single source of truth for every interface
server/
  prisma/              schema.prisma and SQL migrations
  src/config/          configuration from the environment, checked at start
  src/lib/             shared parts: contracts, errors, caller, cursor, db, logger
  src/lib/http/        base router, validation, authorization, base controller, replies, problem handler
  src/v1/<area>/       one folder per API area: <area>.router.ts and <area>.controller.ts
  src/services/        base service and one folder per area: all rules live here
  src/repositories/    base repository and one repository per table: all queries live here
  src/mcp/             base tool and the four MCP tools
  src/jobs/            job registry and scheduled jobs
  src/health/          /healthz and /readyz
  tests/unit, tests/integration, tests/support
portal/      the web portal (React, Vite, shadcn/ui)
docker/      Dockerfile and the local Compose stack
```

## How a request is handled

Every REST request passes the same layers. Each layer has one base class, so no area repeats the plumbing.

| Layer | Base | Does |
|---|---|---|
| Router | `BaseRouter` | Mounts a contract operation by `operationId`. Method, path, minimum role and request schemas come from `contracts/car-openapi.yaml`. |
| Authorization | `authorize()` | Enforces the operation's minimum role (its OAuth scope in the contract). Anonymous callers pass only where the contract allows it and anonymous discovery is on. |
| Validation | `validate()` | Checks path, query, headers and body with Ajv (JSON Schema 2020-12) against the contract, fills defaults, and puts the result on `req.validated`. No area writes request schemas. |
| Controller | `BaseController` | Thin: one `action()` per operation reads `req.validated`, calls one service method, and returns the result or a `Reply`. |
| Service | `BaseService` | All rules. Every change goes through `change()`, which commits the change and its audit record in one transaction. |
| Repository | `BaseRepository` | All queries. `in(tx)` binds a repository to the service's transaction. |

Failures are `RegistryError` subclasses (`src/lib/errors.ts`), sent as RFC 9457 `application/problem+json` by the problem handler. Services throw them; nothing else chooses status codes. Hidden and missing records both answer `NotFoundError`.

MCP tools extend `BaseTool`, which checks input and output against `contracts/car-mcp-tools.json` and calls the same services as REST.

Scheduled and queued work is declared with `defineJob` and registered in the `JobRegistry` in `src/container.ts`.

## Adding an area

1. Add a repository per new table in `src/repositories`, extending `BaseRepository`.
2. Add a service in `src/services/<area>`, extending `BaseService`. Put every rule there.
3. Add `src/v1/<area>/<area>.controller.ts` (extends `BaseController`) and `<area>.router.ts` (extends `BaseRouter`), mounting each contract operation by `operationId`.
4. Wire them in `src/container.ts`.
5. Add an HTTP test for every operation through the real router, and a contract test of its responses.

## Database

- `server/prisma/schema.prisma` describes the tables; migrations are SQL files in `server/prisma/migrations`. Create one with `npx prisma migrate dev --create-only --name <name>` in `server/`, then add any rule Prisma cannot express (partial indexes, checks, grants) to the SQL.
- Migrations run as the database owner. The service runs as a login role that is a member of `car_app`, which cannot change or remove audit events (N9).
- graphile-worker's job tables live in the `graphile_worker` schema and belong to the service's role.

## Contracts

Never edit `contracts/` by hand. Take a new version with `npm run contracts:sync -- <folder>`.
