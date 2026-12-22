# Configuration

The registry reads its configuration from environment variables when it starts. A missing or malformed value stops it at start with a message naming the variable. Settings that administrators change while the registry runs (review policy, anonymous discovery, endpoint checks) are kept in the database, not here. Each instance reads them again at most every five seconds.

| Variable | Default | Meaning |
|---|---|---|
| `DATABASE_URL` | required | PostgreSQL connection for the service, as a login role that is a member of `car_app` |
| `DATABASE_MIGRATION_URL` | none | PostgreSQL connection as the database owner. Needed only to run migrations. |
| `DATABASE_POOL_MAX` | `10` | Connections the service keeps open |
| `PORT` | `8480` | HTTP port |
| `PUBLIC_URL` | `http://localhost:8480` | Address the registry is reached at, used in links it returns |
| `REGISTRY_ID` | `localhost` | Name the registry gives itself in descriptions it returns |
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

`.env.example` holds values for the local Docker Compose stack.
