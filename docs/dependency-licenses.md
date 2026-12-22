# Dependency license inventory

Third-party components included in or required by this implementation, with their licenses. Every license is compatible with the Apache License 2.0. Update this file in the same pull request that adds, removes or upgrades a direct dependency.

## Included in the registry image

| Component | Version | License | Source |
|---|---|---|---|
| @hono/node-server (used by @modelcontextprotocol/node) | 2.1.13 | MIT | https://github.com/honojs/node-server |
| @modelcontextprotocol/node | 2.1.3 | Apache-2.0 | https://github.com/modelcontextprotocol/typescript-sdk |
| @modelcontextprotocol/server (and @modelcontextprotocol/core) | 2.6.0 | Apache-2.0 | https://github.com/modelcontextprotocol/typescript-sdk |
| @opentelemetry/api | 1.10.0 | Apache-2.0 | https://github.com/open-telemetry/opentelemetry-js |
| @opentelemetry/auto-instrumentations-node | 0.85.0 | Apache-2.0 | https://github.com/open-telemetry/opentelemetry-js-contrib |
| @opentelemetry/instrumentation | 0.303.0 | Apache-2.0 | https://github.com/open-telemetry/opentelemetry-js |
| @opentelemetry/sdk-node | 0.303.0 | Apache-2.0 | https://github.com/open-telemetry/opentelemetry-js |
| @prisma/adapter-pg | 7.10.1 | Apache-2.0 | https://github.com/prisma/prisma |
| @prisma/client | 7.10.1 | Apache-2.0 | https://github.com/prisma/prisma |
| ajv | 8.20.0 | MIT | https://github.com/ajv-validator/ajv |
| ajv-formats | 3.0.1 | MIT | https://github.com/ajv-validator/ajv-formats |
| cors | 2.8.6 | MIT | https://github.com/expressjs/cors |
| dotenv | 18.0.10 | BSD-2-Clause | https://github.com/motdotla/dotenv |
| express | 5.3.0 | MIT | https://github.com/expressjs/express |
| graphile-worker | 0.18.1 | MIT | https://github.com/graphile/worker |
| helmet | 9.0.0 | MIT | https://github.com/helmetjs/helmet |
| hono (used by @modelcontextprotocol/node) | 4.13.27 | MIT | https://github.com/honojs/hono |
| pg | 8.23.1 | MIT | https://github.com/brianc/node-postgres |
| pino | 10.4.0 | MIT | https://github.com/pinojs/pino |
| pino-http | 11.0.0 | MIT | https://github.com/pinojs/pino-http |
| prisma (migrations) | 7.10.1 | Apache-2.0 | https://github.com/prisma/prisma |
| rate-limiter-flexible | 11.9.0 | ISC | https://github.com/animir/node-rate-limiter-flexible |
| react | 19.3.1 | MIT | https://github.com/facebook/react |
| react-dom | 19.3.1 | MIT | https://github.com/facebook/react |
| yaml | 2.9.1 | ISC | https://github.com/eemeli/yaml |
| zod | 4.6.7 | MIT | https://github.com/colinhacks/zod |
| Node.js (base image `node:24-bookworm-slim`) | 24 | MIT and others | https://github.com/nodejs/node |

`package.json` pins two transitive dependencies of the Prisma CLI to patched versions through `overrides`: `effect` 3.22.6 (MIT) and `mysql2` 3.27.0 (MIT), which fix published advisories in the versions Prisma 7.10.1 asks for.

## Used only to develop, test or build

| Component | Version | License | Source |
|---|---|---|---|
| @eslint/js, eslint | 10.x | MIT | https://github.com/eslint/eslint |
| @modelcontextprotocol/client | 2.6.0 | Apache-2.0 | https://github.com/modelcontextprotocol/typescript-sdk |
| @types/* (cors, express, node, pg, react, react-dom, supertest) | various | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @vitejs/plugin-react | 6.3.1 | MIT | https://github.com/vitejs/vite-plugin-react |
| globals | 17.15.1 | MIT | https://github.com/sindresorhus/globals |
| openapi-typescript | 7.13.0 | MIT | https://github.com/openapi-ts/openapi-typescript |
| supertest | 7.3.2 | MIT | https://github.com/ladjs/supertest |
| tsx | 4.23.16 | MIT | https://github.com/privatenumber/tsx |
| typescript | 6.0.3 | Apache-2.0 | https://github.com/microsoft/TypeScript |
| typescript-eslint | 8.77.0 | MIT | https://github.com/typescript-eslint/typescript-eslint |
| vite | 8.4.5 | MIT | https://github.com/vitejs/vite |
| vitest | 5.1.2 | MIT | https://github.com/vitest-dev/vitest |

## Run alongside the registry in the local Docker Compose stack

| Component | Version | License | Source |
|---|---|---|---|
| PostgreSQL (`postgres:17`) | 17 | PostgreSQL License | https://www.postgresql.org |
| Keycloak (`quay.io/keycloak/keycloak:26.4`), local sign-in only | 26.4 | Apache-2.0 | https://github.com/keycloak/keycloak |
