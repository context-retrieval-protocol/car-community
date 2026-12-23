import { existsSync } from "node:fs";
import { resolve } from "node:path";
import cors from "cors";
import express, { type Express, type RequestHandler } from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import type { Container } from "./container.js";
import { healthRouter } from "./health/health.router.js";
import { authenticate } from "./lib/auth/authenticator.js";
import { requestContext } from "./lib/http/context.js";
import { rateLimit } from "./lib/http/rate-limit.js";
import { notFoundHandler, problemHandler } from "./lib/http/problem-handler.js";
import { logger } from "./lib/logger.js";

/** Largest body accepted. A CAD may be at most 256 KB (N8); the draft envelope around it needs a little more. */
const BODY_LIMIT = "300kb";


/** Builds the HTTP application: operational endpoints, the /v1 API and the portal, in that order. */
export function createApp(container: Container): Express {
  const { config } = container;
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config.TRUST_PROXY);

  app.use(helmet());
  app.use(cors({ origin: config.CORS_ORIGINS.length ? config.CORS_ORIGINS : false, exposedHeaders: ["ETag", "Location", "X-Request-Id", "Retry-After"] }));
  app.use(requestContext());
  app.use(
    pinoHttp({
      logger: logger("http"),
      genReqId: (req) => (req as express.Request).context.requestId,
      autoLogging: { ignore: (req) => req.url === "/healthz" || req.url === "/readyz" },
      // Method, path and status only: no headers, addresses or query values in the log (N10).
      serializers: {
        req: (req: { id: string; method: string; url: string }) => ({ id: req.id, method: req.method, path: req.url.split("?")[0] }),
        res: (res: { statusCode: number }) => ({ status: res.statusCode }),
      },
    }),
  );
  // Who is calling, then whether they are over their limit (N8), for every request to REST, MCP or portal sign-in.
  const isApi = (req: express.Request) =>
    req.path.startsWith("/v1/") ||
    req.path === "/v1" ||
    req.path === "/mcp" ||
    req.path.startsWith("/auth/") ||
    (config.MCP_HOST !== undefined && req.hostname === config.MCP_HOST);
  const forApi = (handler: RequestHandler): RequestHandler => (req, res, next) => (isApi(req) ? handler(req, res, next) : next());
  app.use(forApi(authenticate(container.authenticator)), forApi(rateLimit(container.rateLimiter)));
  app.use(express.json({ limit: BODY_LIMIT, type: ["application/json", "application/*+json"] }));

  app.use(healthRouter(container.health));
  app.use(container.authRouter);
  for (const router of container.v1Routers) app.use(router.router);
  app.use(container.mcpRouter);
  app.use("/v1", notFoundHandler());

  const portal = resolve(config.PORTAL_DIST);
  if (existsSync(resolve(portal, "index.html"))) {
    app.use(express.static(portal, { index: false, maxAge: "1h" }));
    // Portal pages are client-side routes: every other GET for a page answers with the portal's shell.
    app.get(/^\/(?!v1\/|mcp|healthz|readyz|auth\/|\.well-known\/).*/, (req, res, next) => (req.accepts("html") ? res.sendFile(resolve(portal, "index.html")) : next()));
  }

  app.use(notFoundHandler());
  app.use(problemHandler({ resourceMetadataUrl: container.resourceMetadataUrl }));
  return app;
}
