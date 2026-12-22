import { Router } from "express";
import type { AuthController } from "./auth.controller.js";

/**
 * /auth: the portal's sign-in. Signing out is a POST, so another site cannot sign someone out with a link. Also the
 * protected resource metadata MCP clients read to find the identity provider.
 */
export function authRouter(controller: AuthController): Router {
  return Router()
    .get("/auth/session", controller.session)
    .get("/auth/sign-in", controller.start)
    .get("/auth/callback", controller.callback)
    .post("/auth/sign-out", controller.end)
    .get("/.well-known/oauth-protected-resource", controller.resourceMetadata);
}
