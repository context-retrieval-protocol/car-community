import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { SessionCookie } from "../lib/auth/session-cookie.js";
import { ROLE_SCOPES, ROLES, type RoleGrant } from "../lib/caller.js";
import { NotFoundError } from "../lib/errors.js";
import type { SignInService } from "../services/sign-in/sign-in.service.js";

/** What the portal needs to know about the person using it. */
export interface PortalSession {
  /** False when no identity provider is configured: the registry is read-only for everyone. */
  signInAvailable: boolean;
  signedIn: boolean;
  name?: string;
  email?: string;
  /** The highest role held, which decides the menu. */
  role?: string;
  /** Namespaces the person may publish under. */
  namespaces?: string[];
  /** The organization this registry belongs to, when the host names it. */
  organization?: string;
  /** A short name for the identity provider the person signed in with, when the host names it. */
  provider?: string;
  /** When the portal session began and when it ends (ISO 8601); a bearer token has neither. */
  signedInAt?: string;
  expiresAt?: string;
  /** Each role the person holds, and the group it comes from. */
  roleGrants?: RoleGrant[];
}

/** What a host tells signed-in people about the registry: the organization's name and the provider's. */
export interface PortalAbout {
  organization?: string;
  provider?: string;
}

type Handler = (req: Request, res: Response) => Promise<void>;

/**
 * Portal sign-in, outside the CAR contract: the browser is sent to the provider and back, and the session lives in
 * an HttpOnly cookie. Agents never use these; they send bearer tokens to /v1 and MCP.
 */
export class AuthController {
  constructor(
    private readonly signIn: SignInService | undefined,
    private readonly cookie: SessionCookie,
    /** This registry as an OAuth protected resource, and the provider that issues its tokens. */
    private readonly resource?: { resource: string; issuer: string },
    /** The organization's and the provider's names, shown to signed-in people only. */
    private readonly about?: () => PortalAbout | Promise<PortalAbout>,
  ) {}

  /** RFC 9728 metadata: where an MCP client finds the provider that issues tokens for this registry. */
  resourceMetadata = this.handle(async (_req, res) => {
    if (!this.resource) throw new NotFoundError("Sign-in is not configured on this registry.");
    res.json({
      resource: this.resource.resource,
      authorization_servers: [this.resource.issuer],
      scopes_supported: ROLES.map((r) => ROLE_SCOPES[r]),
      bearer_methods_supported: ["header"],
    });
  });

  session = this.handle(async (req, res) => {
    const { caller } = req.context;
    const body: PortalSession = { signInAvailable: this.signIn !== undefined, signedIn: !caller.isAnonymous };
    if (!caller.isAnonymous) {
      if (caller.identity?.name) body.name = caller.identity.name;
      if (caller.identity?.email) body.email = caller.identity.email;
      if (caller.highestRole) body.role = caller.highestRole;
      body.namespaces = caller.publisherNamespaces.filter((n) => !caller.barredNamespaces?.includes(n));
      const about = this.about ? await this.about() : {};
      if (about.organization) body.organization = about.organization;
      if (about.provider) body.provider = about.provider;
      const session = caller.identity?.session;
      if (session) {
        body.signedInAt = session.startedAt.toISOString();
        body.expiresAt = session.expiresAt.toISOString();
      }
      body.roleGrants = caller.roleGrants.map((g) => ({ role: g.role, group: g.group, ...(g.namespace ? { namespace: g.namespace } : {}) }));
    }
    res.set("Cache-Control", "no-store").json(body);
  });

  start = this.handle(async (req, res) => {
    const signIn = this.require(req, res);
    if (!signIn) return;
    const returnTo = typeof req.query.returnTo === "string" ? req.query.returnTo : undefined;
    res.redirect(302, (await signIn.start(returnTo)).href);
  });

  callback = this.handle(async (req, res) => {
    const signIn = this.require(req, res);
    if (!signIn) return;
    let done: Awaited<ReturnType<SignInService["finish"]>>;
    try {
      const at = req.originalUrl.indexOf("?");
      done = await signIn.finish(at >= 0 ? req.originalUrl.slice(at) : "");
    } catch (err) {
      req.context.log.warn({ err }, "Sign-in refused by the identity provider");
      done = undefined;
    }
    if (!done) return res.redirect(302, signIn.pagePath("sign-in-failed"));
    this.cookie.set(res, done.token, signIn.sessionMaxAgeMs);
    res.redirect(302, signIn.pagePath(done.returnTo));
  });

  end = this.handle(async (req, res) => {
    const signOutUrl = this.signIn ? await this.signIn.end(this.cookie.read(req)) : undefined;
    this.cookie.clear(res);
    res.set("Cache-Control", "no-store").json(signOutUrl ? { signOutUrl: signOutUrl.href } : {});
  });

  /** Without sign-in, back to the portal's first page, where this registry is mounted. */
  private require(req: Request, res: Response): SignInService | undefined {
    if (!this.signIn) res.redirect(302, `${req.baseUrl}/`);
    return this.signIn;
  }

  private handle(run: Handler): RequestHandler {
    return (req: Request, res: Response, next: NextFunction) => {
      run(req, res).catch(next);
    };
  }
}
