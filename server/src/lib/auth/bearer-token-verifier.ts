import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import type { CallerIdentity } from "../caller.js";
import { identityFromClaims, scopesOf } from "./identity.js";

export interface VerifiedToken {
  identity: CallerIdentity;
  scopes: string[];
}

export interface TokenVerifier {
  /** Returns who the token was issued to, or throws when it is not a valid token for this registry. */
  verify(token: string): Promise<VerifiedToken>;
}

/**
 * Checks an OAuth 2.1 access token issued as a JWT for this registry only (N5): signed by the provider's keys,
 * from its issuer, naming this registry as audience, and not expired.
 */
export class JwtTokenVerifier implements TokenVerifier {
  private keys: JWTVerifyGetKey | undefined;

  constructor(
    private readonly settings: { issuer: string; audience: string; groupsClaim: string },
    private readonly jwksUri: () => Promise<URL>,
  ) {}

  async verify(token: string): Promise<VerifiedToken> {
    this.keys ??= createRemoteJWKSet(await this.jwksUri());
    const { payload } = await jwtVerify(token, this.keys, {
      issuer: this.settings.issuer,
      audience: this.settings.audience,
      clockTolerance: 30,
    });
    return { identity: identityFromClaims(payload, this.settings.groupsClaim), scopes: scopesOf(payload) };
  }
}
