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

## Namespaces

Authorities are registered under a namespace, a domain name: `urn:car:<namespace>:<name>`. The name is 1 to 64 letters of either case, digits, hyphens and underscores, not beginning or ending with a hyphen (`urn:car:rkito.com:7dfF8O6mC0Sy4-tmOzjyx-steering`). An administrator adds it on the Namespaces page (or `POST /v1/namespaces`) and gets a TXT record to publish with the DNS provider: `_car.<namespace>` with the value `car-verify=<16 characters>`. **Check record** (`POST /v1/namespaces/{namespace}/check`) looks the record up through the registry's DNS resolver, so the registry needs outbound DNS. Each lookup takes at most five seconds, with one retry. A found record verifies the namespace. A verified namespace whose record is gone is marked failed; the record is shown again until it is found. A failed lookup changes nothing. Every day at 03:00 (the database's clock) the registry checks every verified namespace again; for each one marked failed, administrators are alerted (see Alerts).

## Endpoint checks

A draft's endpoint check sends one HTTPS request to each endpoint the publisher lists, so the registry needs outbound HTTPS. It refuses, without connecting, any name that resolves to a private, loopback, link-local (cloud metadata) or reserved address, follows no redirect and waits five seconds at most.

The same check runs at the top of every hour for every authority that is not withdrawn, four at a time, and when a publisher presses **Check now** on the Endpoints page (`POST /v1/authorities/{authorityId}/endpoint-checks`). The newest result of each endpoint is kept and shown; it never changes an authority's status, availability or verifications. Administrators turn the hourly run off with the endpoint-checks setting, and may let checks reach private networks of their own (an internal gateway's range, for example) on the Settings page; loopback and cloud metadata addresses are never reached. Scheduled work runs in the job worker (`RUN_JOBS_IN_PROCESS`): with more than one instance, graphile-worker runs each scheduled job once.

## Audit retention

Audit events are kept for seven years unless an administrator changes the period on the Settings page (N9). Every day at 04:00 the job worker calls `car_prune_audit_events()`, which removes the older ones; the application's own database role cannot change or remove an event in any other way.

## Alerts

When a verified namespace fails its daily check, the registry records an audit event (`alert.namespace-failed`), logs a warning and, when `SMTP_URL` is set, emails the addresses in `ALERT_EMAILS` (decision 22). Without a mail server the alert is still recorded and logged. An email that cannot be sent is logged and never undoes the record.

## Sign-in and roles

People sign in to the portal with the organization's OpenID Connect provider; agents and automation send OAuth access tokens issued for this registry. The registry stores no passwords or API keys, and keeps only each person's name, email and group names. Sign-in is off until `OIDC_ISSUER` is set ([configuration.md](configuration.md#sign-in)).

At the provider:

1. Register a client for the portal, using the authorization code flow with PKCE. Its redirect address is `<PUBLIC_URL>/auth/callback`; its address after sign-out is `<PUBLIC_URL>/`.
2. Put the person's groups in a claim (`groups` unless `OIDC_GROUPS_CLAIM` says otherwise), in the ID token and the access token.
3. Give access tokens for agents this registry as audience (`OIDC_AUDIENCE`, by default `PUBLIC_URL`), and offer the scopes `car.read`, `car.publish`, `car.review` and `car.admin`.

Roles come from groups. An administrator gives a group a role on the Access page (or `POST /v1/role-assignments`); a publisher role applies to one namespace. Set `INITIAL_ADMINISTRATOR_GROUP` for the first start: while no group is administrator, that group becomes one, and the audit log records it as `system:start`. The registry always keeps one administrator group.

An agent holds the role of its groups, but never more than its token's scopes allow, and the scopes never give more than the role. A token that is not valid for this registry is refused with 401, whose `WWW-Authenticate` header points to `/.well-known/oauth-protected-resource`; MCP clients read the provider's address there.

Portal sessions last `SESSION_TTL_HOURS`. The session cookie is HttpOnly and SameSite=Lax, and over HTTPS also Secure with the `__Host-` prefix. A change made with it is accepted only from the registry's own pages (its `Origin` is `PUBLIC_URL` or one of `CORS_ORIGINS`). Signing out ends the registry's session and, when the provider offers it, the provider's too.

## MCP endpoint

Agents connect to `/mcp` over Streamable HTTP. With `MCP_HOST` set, the same endpoint also answers at the root of that hostname, so agents can be given `https://mcp.example.org/`. The server speaks MCP 2026-07-28 and, for older clients, 2025-11-25 without sessions. It keeps no state between requests, so it scales with the service. It follows the same access rule as REST discovery: readers, or anyone while anonymous discovery is on. Agents sign in with a bearer token, as for REST.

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

The service serves the built portal from `/`, or from the path it is served under (the folder in `PORTAL_DIST`; the image sets it). Any address that is not `/v1`, `/mcp`, `/auth`, `/.well-known`, `/healthz` or `/readyz` and asks for HTML gets the portal's page, which then shows the right screen, so portal addresses can be bookmarked and shared. The portal reads the same REST API as everyone else, with the same sign-in, visibility and rate limits. The licenses of the fonts it carries are served at `/licenses/`.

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

## Under a path

The registry can be served under a path of a host, such as `https://example.org/registry/`, beside other sites. Set `PUBLIC_URL` to that address, path included, and have the proxy strip the path before passing requests on (a program that builds on the server can instead mount `createApp` under the path; the registry then reads the path from the mount).

- The portal's page carries a `<base href>` naming the path, and the portal's files, pages, API calls and sign-in stay under it.
- Sign-in comes back to `<PUBLIC_URL>/auth/callback`: register that address with the provider, and `<PUBLIC_URL>/` as the address to return to after signing out.
- The session cookie is named after the path (`__Host-car_session-registry`), so registries under different paths of one host keep separate sessions.
- The smoke test takes the address with its path, and finds `/mcp` under it unless `--mcp` says otherwise.

```caddyfile
example.org {
	handle_path /registry/* {
		reverse_proxy registry:8480
	}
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
| The registry is ready | `readyz` under the registry's address answers 200 |
| The portal loads | The registry's address is the portal's page, and every script and stylesheet it names comes back as a script or stylesheet |
| REST discovery answers | `GET /v1/authorities` answers 200 without sign-in, with a body the contract allows |
| An MCP client calls ca_discover | The official MCP client connects on the current protocol revision, is offered every tool of the contract and calls `ca_discover` without an error |
| An alias redirects | Each `--alias` answers with a permanent redirect to the same path and query on the registry |

Every check runs even when an earlier one fails; the command exits 1 if any failed. Discovery must be open to anonymous callers on the target. On a registry whose discovery needs a token, put an access token in `CAR_SMOKE_BEARER` (`docker run -e CAR_SMOKE_BEARER ...`): every request to the registry and the MCP endpoint then carries it, and none to an alias. It is read from the environment so that it never appears on a command line. From a checkout, `npm run smoke:dev --workspace server -- <url> ...` runs the same checks.

## Health

| Path | Answers 200 when |
|---|---|
| `/healthz` | The process is running |
| `/readyz` | The database answers and, when it runs in the process, the job worker is running. Otherwise 503. |

The image's health check calls `/readyz`.

## Local stack

`docker/docker-compose.yml` runs PostgreSQL, Keycloak, the migrations and the registry for development. Its passwords are for local use only. The registry in this stack has sign-in off: inside the Compose network it would reach Keycloak by another name than the browser does, and the issuer would not match. To sign in locally, run the registry on the host as [DEVELOPING.md](../DEVELOPING.md) describes.
