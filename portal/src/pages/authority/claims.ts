import { countOf } from "@/lib/format";
import { CLAIM, DECLARED_CLAIMS } from "@/lib/registry-labels";
import type { AuthorityDescription, Cad, Verification, VerificationClaim } from "@/services/registry.service";

export interface ClaimRow {
  claim: VerificationClaim;
  label: string;
  /** What the publisher declares; the identifier is shown in code type. */
  declared: { text: string; code?: boolean };
  /** The newest verification this registry recorded for the claim, if any. */
  verification?: Verification;
}

function declared(authority: Cad, claim: VerificationClaim): ClaimRow["declared"] {
  switch (claim) {
    case "publisher-identity":
      return { text: authority.publisher?.name ?? "Not declared" };
    case "endpoint-control":
      return { text: countOf(authority.mcpEndpoints.length, "endpoint", "endpoints") };
    case "authority-scope":
      return { text: authority.scope.description };
    case "authority-identity":
      return { text: authority.authorityId, code: true };
    case "registration-ownership":
      return { text: "This registration" };
  }
}

/** Declared next to verified, claim by claim. Registration ownership is listed only once it is verified. */
export function claimRows({ cad: authority, verifications = [] }: Pick<AuthorityDescription, "cad" | "verifications">): ClaimRow[] {
  const newest = new Map<VerificationClaim, Verification>();
  for (const verification of verifications) {
    const current = newest.get(verification.claim);
    if (!current || current.verifiedAt < verification.verifiedAt) newest.set(verification.claim, verification);
  }
  const claims = newest.has("registration-ownership") ? [...DECLARED_CLAIMS, "registration-ownership" as const] : DECLARED_CLAIMS;
  return claims.map((claim) => ({ claim, label: CLAIM[claim], declared: declared(authority, claim), verification: newest.get(claim) }));
}
