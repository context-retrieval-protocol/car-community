import * as client from "openid-client";
import type { Claims } from "./identity.js";

export interface OidcSettings {
  issuer: string;
  clientId: string;
  clientSecret?: string;
}

export interface AuthorizationRequest {
  redirectUri: string;
  state: string;
  nonce: string;
  codeVerifier: string;
}

/**
 * The organization's OpenID Connect provider (N5). Its metadata is read once, on first use, so the registry starts
 * even while the provider is briefly unreachable. Plain http is allowed only for a provider on localhost.
 */
export class OidcProvider {
  private configuration: Promise<client.Configuration> | undefined;

  constructor(private readonly settings: OidcSettings) {}

  get issuer(): string {
    return this.settings.issuer;
  }

  async authorizationUrl(request: AuthorizationRequest, scope: string): Promise<URL> {
    const config = await this.config();
    return client.buildAuthorizationUrl(config, {
      redirect_uri: request.redirectUri,
      scope,
      state: request.state,
      nonce: request.nonce,
      code_challenge: await client.calculatePKCECodeChallenge(request.codeVerifier),
      code_challenge_method: "S256",
    });
  }

  /** Exchanges the code in the callback address for tokens, checks the ID token, and returns its claims. */
  async finish(callbackUrl: URL, expected: { state: string; nonce: string; codeVerifier: string }): Promise<Claims> {
    const tokens = await client.authorizationCodeGrant(await this.config(), callbackUrl, {
      pkceCodeVerifier: expected.codeVerifier,
      expectedState: expected.state,
      expectedNonce: expected.nonce,
      idTokenExpected: true,
    });
    const claims = tokens.claims();
    if (!claims) throw new Error("The provider returned no ID token.");
    return claims as Claims;
  }

  /** Where to send the browser to end the provider's session too, when the provider offers it. */
  async signOutUrl(postSignOutUri: string): Promise<URL | undefined> {
    const config = await this.config();
    if (!config.serverMetadata().end_session_endpoint) return undefined;
    return client.buildEndSessionUrl(config, { post_logout_redirect_uri: postSignOutUri, client_id: this.settings.clientId });
  }

  async jwksUri(): Promise<URL> {
    const uri = (await this.config()).serverMetadata().jwks_uri;
    if (!uri) throw new Error("The identity provider publishes no signing keys (jwks_uri).");
    return new URL(uri);
  }

  static randomState(): string {
    return client.randomState();
  }

  static randomNonce(): string {
    return client.randomNonce();
  }

  static randomCodeVerifier(): string {
    return client.randomPKCECodeVerifier();
  }

  private config(): Promise<client.Configuration> {
    this.configuration ??= this.discover().catch((error: unknown) => {
      // Try again on the next request instead of remembering the failure.
      this.configuration = undefined;
      throw error;
    });
    return this.configuration;
  }

  private async discover(): Promise<client.Configuration> {
    const issuer = new URL(this.settings.issuer);
    const local = issuer.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(issuer.hostname);
    const auth = this.settings.clientSecret ? client.ClientSecretPost(this.settings.clientSecret) : client.None();
    return client.discovery(issuer, this.settings.clientId, undefined, auth, local ? { execute: [client.allowInsecureRequests] } : undefined);
  }
}
