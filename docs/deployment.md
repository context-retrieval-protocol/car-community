# Deployment

The registry is one container image and one PostgreSQL database (version 15 or later). It holds no state of its own, so any number of instances can run behind a load balancer.

## The image

Every merge to `main` that passes the build publishes `ghcr.io/context-retrieval-protocol/car-community:<commit>` (the full commit hash) and moves `:main` to it. Deploy by commit hash, so you know exactly what runs and can go back to the version before.

## Database

Create the database and a login role for the service, as the database owner, and make the owner a member of `car_app`:

```sql
CREATE ROLE car_app NOLOGIN;
CREATE ROLE car_service LOGIN PASSWORD '...' IN ROLE car_app;
GRANT car_app TO <owner>;
```

The migrations create the job worker's schema owned by `car_app`, which PostgreSQL 16 and later allow only to a member of that role ("must be able to SET ROLE"). A superuser owner needs no grant.

Migrations grant `car_app` the rights the service needs: it may read and change every registry table, but may only add to and read the audit log (`audit_events`). They also give `car_app` the right to create schemas in the database, which the job worker's own migrations need.

## Releasing a new version

1. Run the migrations once, with both connections set:

   ```bash
   docker run --rm -e DATABASE_URL=... -e DATABASE_MIGRATION_URL=... <image> node dist/scripts/migrate.js
   ```

2. Start or replace the service containers with `DATABASE_URL` set (see [configuration.md](configuration.md)).
3. Run the [smoke test](#smoke-test) against the public addresses.

If the new version does not come up, start the previous image again. Migrations only ever add, so the previous version runs on the migrated database.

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

## Behind a reverse proxy

Terminate TLS in a proxy and pass requests to port 8480. Set:

- `PUBLIC_URL` to the public `https://` address, so links the registry returns use it;
- `TRUST_PROXY` to the number of proxies in front of the registry (1 for a single proxy), so rate limits count callers, not the proxy;
- `MCP_HOST` to the MCP hostname when agents get one of their own, and route that hostname to the same containers.

An example for [Caddy](https://caddyserver.com/), which obtains and renews the certificates itself, with a second hostname that redirects to the first:

```caddyfile
registry.example.org, mcp.example.org {
	reverse_proxy registry:8480
}

old-name.example.org {
	redir https://registry.example.org{uri} permanent
}
```

## Telemetry

With `OTEL_EXPORTER_OTLP_ENDPOINT` set, the registry exports traces, metrics and its log lines over OTLP; the standard `OTEL_*` variables choose the protocol and exporters. The default protocol is `http/protobuf` (port 4318 on most collectors). If your collector takes no metrics, set `OTEL_METRICS_EXPORTER=none`. Log lines go to standard output either way.

## Smoke test

The image carries a read-only check of a running registry, as its users reach it from outside:

```bash
docker run --rm ghcr.io/context-retrieval-protocol/car-community:<commit> node dist/scripts/smoke-test.js \
  https://registry.example.org --mcp https://mcp.example.org/ --alias https://old-name.example.org
```

| Check | Passes when |
|---|---|
| The registry is ready | `/readyz` answers 200 |
| The portal loads | `/` is the portal's page, and every script and stylesheet it names comes back as a script or stylesheet |
| REST discovery answers | `GET /v1/authorities` answers 200 without sign-in, with a body the contract allows |
| An MCP client calls ca_discover | The official MCP client connects on the current protocol revision, is offered every tool of the contract and calls `ca_discover` without an error |
| An alias redirects | Each `--alias` answers with a permanent redirect to the same path and query on the registry |

Every check runs even when an earlier one fails; the command exits 1 if any failed. Discovery must be open to anonymous callers on the target. From a checkout, `npm run smoke:dev --workspace server -- <url> ...` runs the same checks.

## Health

| Path | Answers 200 when |
|---|---|
| `/healthz` | The process is running |
| `/readyz` | The database answers and, when it runs in the process, the job worker is running. Otherwise 503. |

The image's health check calls `/readyz`.

## Local stack

`docker/docker-compose.yml` runs PostgreSQL, Keycloak, the migrations and the registry for development. Its passwords are for local use only.
