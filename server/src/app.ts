import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import cors from "cors";
import express, { type Express, type RequestHandler } from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import type { Container } from "./container.js";
import { healthRouter } from "./health/health.router.js";
import { authenticate } from "./lib/auth/authenticator.js";
import { basePathOf } from "./lib/http/base-controller.js";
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
  // Who is calling, then whether they are over their limit (N8), for every request to REST, MCP or portal sign-in.
  const isApi = (req: express.Request) =>
    req.path.startsWith("/v1/") ||
    req.path === "/v1" ||
    req.path === "/mcp" ||
    req.path.startsWith("/auth/") ||
    (config.MCP_HOST !== undefined && req.hostname === config.MCP_HOST);
  apiFront(app, container, isApi);

  app.use(healthRouter(container.health));
  app.use(container.authRouter);
  for (const router of container.v1Routers) app.use(router.router);
  app.use(container.mcpRouter);
  app.use("/v1", notFoundHandler());

  const portal = resolve(config.PORTAL_DIST);
  if (existsSync(resolve(portal, "index.html"))) {
    app.use(express.static(portal, { index: false, maxAge: "1h" }));
    // Portal pages are client-side routes: every other GET for a page answers with the portal's shell, which names
    // where the registry is served from, so the portal's files, links and API calls stay there.
    app.get(/^\/(?!v1\/|mcp|healthz|readyz|auth\/|\.well-known\/).*/, (req, res, next) => {
      if (!req.accepts("html")) return next();
      readFile(resolve(portal, "index.html"), "utf8").then((shell) => {
        res.set("Cache-Control", "no-cache").type("html").send(withBase(shell, basePathOf(res)));
      }, next);
    });
  }

  app.use(notFoundHandler());
  app.use(problemHandler({ resourceMetadataUrl: container.resourceMetadataUrl }));
  return app;
}

/**
 * What every request passes first: security headers, CORS, the request's context and log line, the address it is
 * served under, and, for API requests, who is calling and their rate limit; then the JSON body.
 */
export function apiFront(app: Express, container: Container, isApi: (req: express.Request) => boolean): void {
  const { config } = container;
  app.disable("x-powered-by");
  app.set("trust proxy", config.TRUST_PROXY);

  app.use(helmet());
  app.use(cors({ origin: config.CORS_ORIGINS.length ? config.CORS_ORIGINS : false, exposedHeaders: ["ETag", "Location", "X-Request-Id", "Retry-After"] }));
  app.use(requestContext());
  // Where this registry is served from: the path it is mounted at, or else the path of PUBLIC_URL (behind a proxy
  // that strips it). Addresses the registry answers with stay under it.
  const publicPath = new URL(config.PUBLIC_URL).pathname.replace(/\/+$/, "");
  app.use((req, res, next) => {
    res.locals.basePath = req.baseUrl || publicPath;
    next();
  });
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
  const forApi = (handler: RequestHandler): RequestHandler => (req, res, next) => (isApi(req) ? handler(req, res, next) : next());
  app.use(forApi(authenticate(container.authenticator)), forApi(rateLimit(container.rateLimiter)));
  app.use(express.json({ limit: BODY_LIMIT, type: ["application/json", "application/*+json"] }));
}

/** The portal's shell with a <base href> for the path it is served under; the portal's addresses are relative to it. */
export function withBase(shell: string, path: string): string {
  const href = `${path.split("/").map(encodeURIComponent).join("/")}/`.replace(/^(?!\/)/, "/");
  return shell.replace(/<head>/i, () => `<head>\n    <base href="${href.replaceAll('"', "&quot;")}" />`);
}
