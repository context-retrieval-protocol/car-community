# Deployment

The registry is one container image and one PostgreSQL database (version 15 or later). It holds no state of its own, so any number of instances can run behind a load balancer.

## Database

Create the database and a login role for the service, as the database owner:

```sql
CREATE ROLE car_app NOLOGIN;
CREATE ROLE car_service LOGIN PASSWORD '...' IN ROLE car_app;
```

Migrations grant `car_app` the rights the service needs: it may read and change every registry table, but may only add to and read the audit log (`audit_events`). They also give `car_app` the right to create schemas in the database, which the job worker's own migrations need.

## Releasing a new version

1. Run the migrations once, with both connections set:

   ```bash
   docker run --rm -e DATABASE_URL=... -e DATABASE_MIGRATION_URL=... <image> node dist/scripts/migrate.js
   ```

2. Start or replace the service containers with `DATABASE_URL` set (see [configuration.md](configuration.md)).

## Example content

`node dist/scripts/seed-examples.js` imports the example domains and authorities in `examples/` (under `.example` names, which can never be real). Use it for a demonstration or test registry, not a production one. Running it again changes only what differs.

## Anonymous discovery

Discovery needs sign-in unless anonymous discovery is on. It is off by default. Until the Settings page and API are built, an operator turns it on in the database:

```sql
UPDATE settings SET anonymous_discovery = true WHERE id = 1;
```

Running instances pick the change up within five seconds.

## MCP endpoint

Agents connect to `/mcp` over Streamable HTTP. With `MCP_HOST` set, the same endpoint also answers at the root of that hostname, so agents can be given `https://mcp.example.org/`. The server speaks MCP 2026-07-28 and, for older clients, 2025-11-25 without sessions. It keeps no state between requests, so it scales with the service. It follows the same access rule as REST discovery: readers, or anyone while anonymous discovery is on.

## Rate limits

REST and MCP requests count together. Each caller may make 60 requests a minute without sign-in and 600 signed in, counted across all instances in the `rate_limits` table. Callers without sign-in are told apart by address, so set `TRUST_PROXY` to the number of proxies in front of the registry. Responses carry `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset`; a caller over the limit gets 429 with `Retry-After`.

## Running

| Command | Runs |
|---|---|
| default (`node --import ./dist/telemetry.js dist/main.js`) | The service: portal, REST API and, unless `RUN_JOBS_IN_PROCESS=false`, the job worker |
| `node dist/worker.js` | The job worker alone |
| `node dist/scripts/migrate.js` | Database migrations |
| `node dist/scripts/seed-examples.js` | Imports the example content |

## Portal

The service serves the built portal from `/` (the folder in `PORTAL_DIST`; the image sets it). Any address that is not `/v1`, `/mcp`, `/healthz` or `/readyz` and asks for HTML gets the portal's page, which then shows the right screen, so portal addresses can be bookmarked and shared. The portal reads the same REST API as everyone else, with the same sign-in, visibility and rate limits. The licenses of the fonts it carries are served at `/licenses/`.

## Health

| Path | Answers 200 when |
|---|---|
| `/healthz` | The process is running |
| `/readyz` | The database answers and, when it runs in the process, the job worker is running. Otherwise 503. |

The image's health check calls `/readyz`.

## Local stack

`docker/docker-compose.yml` runs PostgreSQL, Keycloak, the migrations and the registry for development. Its passwords are for local use only.
