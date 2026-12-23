# One image runs the registry service, the job worker and the database migrations (N16).
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY portal/package.json portal/
RUN npm ci
COPY tsconfig.base.json ./
COPY contracts contracts
COPY scripts scripts
COPY examples examples
COPY server server
COPY portal portal
RUN npm run build --workspace server && npm run build --workspace portal && npm prune --omit=dev

FROM node:24-bookworm-slim
ARG REVISION=unknown
LABEL org.opencontainers.image.title="Context Authority Registry (community)" \
      org.opencontainers.image.source="https://github.com/context-retrieval-protocol/car-community" \
      org.opencontainers.image.licenses="Apache-2.0" \
      org.opencontainers.image.revision="${REVISION}"
ENV NODE_ENV=production \
    PORT=8480 \
    PORTAL_DIST=/app/portal/dist \
    CONTRACTS_DIR=/app/contracts \
    EXAMPLES_DIR=/app/examples
WORKDIR /app/server
COPY --from=build /app/node_modules /app/node_modules
COPY --from=build /app/contracts /app/contracts
COPY --from=build /app/examples /app/examples
COPY --from=build /app/portal/dist /app/portal/dist
COPY --from=build /app/server/node_modules ./node_modules
COPY --from=build /app/server/package.json /app/server/prisma.config.ts ./
COPY --from=build /app/server/prisma ./prisma
COPY --from=build /app/server/dist ./dist
USER node
EXPOSE 8480
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/readyz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Service by default. Worker: node dist/worker.js. Migrations: node dist/scripts/migrate.js.
# Example content: node dist/scripts/seed-examples.js. Smoke test of a deployment: node dist/scripts/smoke-test.js --help
CMD ["node", "--import", "./dist/telemetry.js", "dist/main.js"]
