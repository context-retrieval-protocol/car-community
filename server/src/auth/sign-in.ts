import type { Router } from "express";
import type { PrismaClient } from "../generated/prisma/client.js";
import { JwtTokenVerifier } from "../lib/auth/bearer-token-verifier.js";
import type { Claims } from "../lib/auth/identity.js";
import { OidcAuthenticator, type RoleLookup } from "../lib/auth/oidc-authenticator.js";
import { OidcProvider } from "../lib/auth/oidc-provider.js";
import { SessionCookie } from "../lib/auth/session-cookie.js";
import { addressUnder } from "../lib/public-address.js";
import { SessionRepository } from "../repositories/session.repository.js";
import { SignInService } from "../services/sign-in/sign-in.service.js";
import { AuthController, type PortalAbout } from "./auth.controller.js";
import { authRouter } from "./auth.router.js";

/** One registry's sign-in with one OpenID Connect provider. */
export interface SignInOptions {
  /** The registry's public address; it may carry a path (https://host/teams/a), which every sign-in address keeps. */
  publicUrl: string;
  issuer: string;
  clientId: string;
  /** Only for a confidential client; a public client signs in with PKCE alone. */
  clientSecret?: string;
  /** The audience agents' bearer tokens must name. Defaults to publicUrl. */
  audience?: string;
  scopes: string;
  /** The claim, or comma-separated claims, that list a person's groups. */
  groupsClaim: string;
  sessionTtlHours: number;
  /** Origins whose pages may make changes with the session cookie. publicUrl's own is always one. */
  origins?: string[];
  /**
   * Claim values every ID token and bearer token must carry (see hasRequiredClaims): for a provider shared by many
   * organizations, the organization's own claim. None by default.
   */
  requiredClaims?: Readonly<Record<string, string>>;
  /** See SignInSettings.onSessionStarted. */
  onSessionStarted?: (session: { tokenHash: string; claims: Claims }) => Promise<void>;
  /**
   * The organization's name and the provider's, which /auth/session tells signed-in people (never anonymous visitors).
   * Called on every request for the session, so a host may read them live.
   */
  about?: () => PortalAbout | Promise<PortalAbout>;
}

/** The parts sign-in is made of: what the container and the HTTP application use. */
export interface SignIn {
  service: SignInService;
  cookie: SessionCookie;
  /** Accepts the portal's session cookie and bearer tokens from this provider for this audience. */
  authenticator: OidcAuthenticator;
  /** /auth/* and the protected resource metadata. */
  router: Router;
  resource: { resource: string; issuer: string };
  /** Where 401 answers point MCP clients (RFC 9728). */
  resourceMetadataUrl: string;
}

/**
 * Builds sign-in with one provider: portal sessions, bearer tokens for this registry's audience, and the
 * authenticator that accepts both. The container builds one from the configuration; a host serving several
 * registries from one process builds one per registry.
 */
export function createSignIn(options: SignInOptions, db: PrismaClient, roles: RoleLookup): SignIn {
  const provider = new OidcProvider({
    issuer: options.issuer,
    clientId: options.clientId,
    ...(options.clientSecret ? { clientSecret: options.clientSecret } : {}),
  });
  const audience = options.audience ?? options.publicUrl;
  const cookie = new SessionCookie(options.publicUrl);
  const service = new SignInService(provider, new SessionRepository(db), {
    publicUrl: options.publicUrl,
    scopes: options.scopes,
    groupsClaim: options.groupsClaim,
    sessionTtlHours: options.sessionTtlHours,
    ...(options.requiredClaims ? { requiredClaims: options.requiredClaims } : {}),
    ...(options.onSessionStarted ? { onSessionStarted: options.onSessionStarted } : {}),
  });
  const tokens = new JwtTokenVerifier(
    { issuer: options.issuer, audience, groupsClaim: options.groupsClaim, ...(options.requiredClaims ? { requiredClaims: options.requiredClaims } : {}) },
    () => provider.jwksUri(),
  );
  // Changes made with the session cookie must come from the registry's own pages (and the development server's).
  const origins = [new URL(options.publicUrl).origin, ...(options.origins ?? [])];
  const authenticator = new OidcAuthenticator({ tokens, sessions: service, roles, cookie }, origins);
  const resource = { resource: audience, issuer: options.issuer };
  return {
    service,
    cookie,
    authenticator,
    router: authRouter(new AuthController(service, cookie, resource, options.about)),
    resource,
    resourceMetadataUrl: addressUnder(options.publicUrl, ".well-known/oauth-protected-resource").href,
  };
}
