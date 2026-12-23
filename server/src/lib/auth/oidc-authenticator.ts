import type { Request } from "express";
import { Caller, type CallerIdentity, roleForScopes } from "../caller.js";
import { ForbiddenError, UnauthorizedError } from "../errors.js";
import type { Authenticator } from "./authenticator.js";
import type { TokenVerifier } from "./bearer-token-verifier.js";
import type { SessionCookie } from "./session-cookie.js";

/** Finds the person a portal session belongs to. */
export interface SessionLookup {
  identityForSession(token: string): Promise<CallerIdentity | undefined>;
}

/** Gives a signed-in identity the roles its groups hold. */
export interface RoleLookup {
  callerFor(identity: CallerIdentity): Promise<Caller>;
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Signs in agents by bearer token and people by portal session (N5). A bearer token that is not valid is refused;
 * a session that has expired leaves the caller anonymous, so the portal can offer sign-in again.
 *
 * A session cookie travels with every request the browser makes, so a change made with it must come from the
 * portal's own pages: its Origin must be one of the registry's own.
 */
export class OidcAuthenticator implements Authenticator {
  private readonly origins: Set<string>;

  constructor(
    private readonly deps: { tokens: TokenVerifier; sessions: SessionLookup; roles: RoleLookup; cookie: SessionCookie },
    origins: string[],
  ) {
    this.origins = new Set(origins);
  }

  async authenticate(req: Request): Promise<Caller> {
    const authorization = req.get("authorization");
    if (authorization !== undefined) return this.fromBearer(authorization);

    const token = this.deps.cookie.read(req);
    if (!token) return Caller.anonymous();
    const identity = await this.deps.sessions.identityForSession(token);
    if (!identity) return Caller.anonymous();
    if (!SAFE_METHODS.has(req.method) && !this.origins.has(req.get("origin") ?? "")) {
      throw new ForbiddenError("This change must come from the registry's own pages.", "cross-site-request");
    }
    return this.deps.roles.callerFor(identity);
  }

  private async fromBearer(authorization: string): Promise<Caller> {
    const match = /^Bearer\s+(\S+)$/i.exec(authorization);
    if (!match) throw new UnauthorizedError("Send the access token as Authorization: Bearer <token>.", "invalid-token");
    let verified;
    try {
      verified = await this.deps.tokens.verify(match[1] as string);
    } catch {
      throw new UnauthorizedError("The access token is not valid for this registry.", "invalid-token");
    }
    const caller = await this.deps.roles.callerFor(verified.identity);
    return caller.limitedTo(roleForScopes(verified.scopes));
  }
}
