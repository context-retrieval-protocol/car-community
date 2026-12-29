# Configuration

The registry reads its configuration from environment variables when it starts. A missing or malformed value stops it at start with a message naming the variable. Settings that administrators change while the registry runs (review policy, anonymous discovery, endpoint checks) are kept in the database, not here. Each instance reads them again at most every five seconds.

| Variable | Default | Meaning |
|---|---|---|
| `DATABASE_URL` | required | PostgreSQL connection for the service, as a login role that is a member of `car_app` |
| `DATABASE_MIGRATION_URL` | none | PostgreSQL connection as the database owner. Needed only to run migrations. |
| `DATABASE_POOL_MAX` | `10` | Connections the service keeps open |
| `PORT` | `8480` | HTTP port |
| `PUBLIC_URL` | `http://localhost:8480` | Address the registry is reached at, used in links it returns. It may carry a path (`https://example.org/registry`): see [Under a path](deployment.md#under-a-path) |
| `REGISTRY_ID` | `PUBLIC_URL` | The registry's identifier, a URI: the `sourceRegistry` of every answer it gives (CAR 13.9) |
| `TRUST_PROXY` | `0` | Number of reverse proxies in front of the registry, so caller addresses are read correctly |
| `MCP_HOST` | none | A hostname that serves MCP at its root as well as at `/mcp`, for example `mcp.contextauthorityregistry.com` |
| `CORS_ORIGINS` | empty | Comma-separated origins allowed to call the API from a browser. The portal is served by the registry itself and needs none. |
| `LOG_LEVEL` | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent`. Logs are JSON lines on standard output. |
| `RUN_JOBS_IN_PROCESS` | `true` | Run scheduled jobs inside the service. Set `false` when a separate worker process runs them. |
| `PORTAL_DIST` | `../portal/dist` | Folder of the built portal. The image sets it. |
| `CONTRACTS_DIR` | the repository's `contracts/` | Folder of the contract files. The image sets it. |
| `EXAMPLES_DIR` | the repository's `examples/` | Folder the seed import reads. The image sets it. |
| `SHADOW_DATABASE_URL` | none | Development only: an empty database Prisma uses to check that migrations match the schema |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | none | OpenTelemetry collector. When set, traces and metrics are exported over OTLP. Other standard `OTEL_*` variables apply. |
| `OTEL_SERVICE_NAME` | `car-community` | Service name in telemetry and logs |

## Sign-in

Sign-in is off until `OIDC_ISSUER` is set: every caller is then anonymous, and only discovery is possible (while anonymous discovery is on). [deployment.md](deployment.md#sign-in-and-roles) explains how to set it up.

| Variable | Default | Meaning |
|---|---|---|
| `OIDC_ISSUER` | none | The organization's OpenID Connect provider, exactly as it names itself (`iss`), for example `https://login.example.org/realms/main`. Plain `http` is accepted only on localhost. |
| `OIDC_CLIENT_ID` | none | The portal's client at the provider. Required with `OIDC_ISSUER`. |
| `OIDC_CLIENT_SECRET` | none | Only for a confidential client. A public client signs in with PKCE alone. |
| `OIDC_SCOPES` | `openid profile email` | Scopes the portal asks for. Add the provider's groups scope if it sends groups only when asked. |
| `OIDC_GROUPS_CLAIM` | `groups` | The claim that lists a person's or agent's groups. A dotted path reads a nested claim (`realm_access.roles`); several claims, comma-separated (`groups,roles`), are read together, so a provider's roles map like groups. |
| `OIDC_AUDIENCE` | `PUBLIC_URL` | The audience agents' access tokens must name. Tokens for any other audience are refused. |
| `SESSION_TTL_HOURS` | `8` | How long a portal session lasts before the person signs in again (1 to 168) |
| `INITIAL_ADMINISTRATOR_GROUP` | none | A group given the administrator role at start while no group holds it, so the first administrator can sign in and assign the rest |
| `ORGANIZATION_NAME` | none | The organization the registry belongs to, for example `Acme Corporation`. Signed-in people see it under the portal's title and in their Account panel; anonymous visitors never do. Unset: not shown. |
| `OIDC_PROVIDER_NAME` | none | A short name for the identity provider, for example `Okta`, shown as "Signed in with" in the Account panel. Unset: that row is left out. |

## Alerts

| Variable | Default | Meaning |
| --- | --- | --- |
| `SMTP_URL` | none | The mail server alert emails go through, `smtp://user:password@host:587` or `smtps://...`. Unset: alerts are recorded and logged, not emailed. |
| `ALERT_EMAILS` | none | Administrators' addresses, comma-separated. Required when `SMTP_URL` is set. |
| `ALERT_FROM` | `Context Authority Registry <no-reply@localhost>` | The sender of alert emails |

`.env.example` holds values for the local Docker Compose stack.
