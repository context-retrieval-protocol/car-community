import { createHash, randomBytes } from "node:crypto";
import type { CallerIdentity } from "../../lib/caller.js";
import { type Claims, hasRequiredClaims, identityFromClaims } from "../../lib/auth/identity.js";
import { OidcProvider } from "../../lib/auth/oidc-provider.js";
import type { SessionLookup } from "../../lib/auth/oidc-authenticator.js";
import { addressUnder } from "../../lib/public-address.js";
import type { SessionRepository } from "../../repositories/session.repository.js";

export interface SignInSettings {
  publicUrl: string;
  scopes: string;
  groupsClaim: string;
  sessionTtlHours: number;
  /** Claim values the ID token must carry; a sign-in without them starts no session. */
  requiredClaims?: Readonly<Record<string, string>>;
  /**
   * Called once a session is saved, with the key it is stored under and the provider's ID token claims: for a
   * registry that keeps more about a session than this one does (the provider's session id, for sign-out).
   */
  onSessionStarted?: (session: { tokenHash: string; claims: Claims }) => Promise<void>;
}

/** A sign-in started at most this long ago may still finish. */
const SIGN_IN_WINDOW_MS = 10 * 60 * 1000;

/**
 * Portal sign-in with the organization's OpenID Connect provider: authorization code with PKCE (N5). The registry
 * keeps a server-side session; the browser holds only a random token in an HttpOnly cookie, and the registry keeps
 * only that token's hash with the person's name, email and groups (N10).
 */
export class SignInService implements SessionLookup {
  constructor(
    private readonly provider: OidcProvider,
    private readonly sessions: SessionRepository,
    private readonly settings: SignInSettings,
    private readonly now: () => Date = () => new Date(),
  ) {}

  get sessionMaxAgeMs(): number {
    return this.settings.sessionTtlHours * 60 * 60 * 1000;
  }

  /** Begins a sign-in and returns the provider address to send the browser to. */
  async start(returnTo: string | undefined): Promise<URL> {
    const state = OidcProvider.randomState();
    const nonce = OidcProvider.randomNonce();
    const codeVerifier = OidcProvider.randomCodeVerifier();
    const expires = new Date(this.now().getTime() + SIGN_IN_WINDOW_MS);
    await this.sessions.saveSignInRequest(state, { codeVerifier, nonce, returnTo: SignInService.safeReturnTo(returnTo) }, expires);
    return this.provider.authorizationUrl({ redirectUri: this.redirectUri, state, nonce, codeVerifier }, this.settings.scopes);
  }

  /**
   * Finishes a sign-in from the query string of the provider's callback. Returns the new session's token and the portal page to
   * go back to, or undefined when the sign-in is unknown, used or expired, or the provider refused it.
   */
  async finish(query: string): Promise<{ token: string; returnTo: string } | undefined> {
    // The registered redirect address, as the provider expects it back, whatever host the request came through.
    const callbackUrl = new URL(this.redirectUri);
    callbackUrl.search = query;
    const state = callbackUrl.searchParams.get("state");
    if (!state) return undefined;
    const request = await this.sessions.takeSignInRequest(state, this.now());
    if (!request) return undefined;
    const claims = await this.provider.finish(callbackUrl, { state, nonce: request.nonce, codeVerifier: request.codeVerifier });
    if (!hasRequiredClaims(claims, this.settings.requiredClaims)) return undefined;
    const identity = identityFromClaims(claims, this.settings.groupsClaim);
    const token = randomBytes(32).toString("base64url");
    const tokenHash = SignInService.hash(token);
    await this.sessions.create(tokenHash, {
      subject: identity.subject,
      name: identity.name ?? null,
      email: identity.email ?? null,
      groups: identity.groups,
      expiresAt: new Date(this.now().getTime() + this.sessionMaxAgeMs),
    });
    await this.settings.onSessionStarted?.({ tokenHash, claims });
    return { token, returnTo: request.returnTo };
  }

  async identityForSession(token: string): Promise<CallerIdentity | undefined> {
    const row = await this.sessions.findLive(SignInService.hash(token), this.now());
    if (!row) return undefined;
    const identity: CallerIdentity = { subject: row.subject, groups: row.groups, session: { startedAt: row.createdAt, expiresAt: row.expiresAt } };
    if (row.name) identity.name = row.name;
    if (row.email) identity.email = row.email;
    return identity;
  }

  /** Ends the session, and returns the provider's sign-out address when it offers one. */
  async end(token: string | undefined): Promise<URL | undefined> {
    if (token) await this.sessions.delete(SignInService.hash(token));
    return this.provider.signOutUrl(addressUnder(this.settings.publicUrl, "").href);
  }

  async pruneExpired(): Promise<number> {
    return this.sessions.pruneExpired(this.now());
  }

  /** A portal page, by its path inside the portal (/authorities/x), as a path from the host's root: under PUBLIC_URL's path. */
  pagePath(path: string): string {
    const address = addressUnder(this.settings.publicUrl, path);
    return address.pathname + address.search;
  }

  private get redirectUri(): string {
    return addressUnder(this.settings.publicUrl, "auth/callback").href;
  }

  /** Only a path on this registry: never another site, so sign-in cannot be used to send someone elsewhere. */
  static safeReturnTo(returnTo: string | undefined): string {
    if (!returnTo || !returnTo.startsWith("/") || returnTo.startsWith("//") || returnTo.includes("\\")) return "/";
    return [...returnTo].some((ch) => ch.charCodeAt(0) < 0x20) ? "/" : returnTo;
  }

  private static hash(token: string): string {
    return createHash("sha256").update(token).digest("hex");
  }
}
