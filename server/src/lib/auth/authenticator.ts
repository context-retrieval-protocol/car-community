import type { Request, RequestHandler } from "express";
import { Caller } from "../caller.js";

/**
 * Turns a request into a Caller. Sign-in (plan step 6) adds an authenticator for OpenID Connect sessions and OAuth
 * bearer tokens; until then every caller is anonymous. A failed sign-in throws an UnauthorizedError.
 */
export interface Authenticator {
  authenticate(req: Request): Promise<Caller>;
}

/** Treats every request as anonymous. */
export class AnonymousAuthenticator implements Authenticator {
  async authenticate(): Promise<Caller> {
    return Caller.anonymous();
  }
}

/** Sets the request's caller. Runs after the context middleware and before any API route. */
export function authenticate(authenticator: Authenticator): RequestHandler {
  return async (req, _res, next) => {
    try {
      const caller = await authenticator.authenticate(req);
      req.context = { ...req.context, caller };
      next();
    } catch (error) {
      next(error);
    }
  };
}
