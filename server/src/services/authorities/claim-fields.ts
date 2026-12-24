import type { Verification } from "../../lib/contract-types.js";

export type Claim = Verification["claim"];

/**
 * The CAD fields each claim is about (F21, decision 21). A new version that changes one of them drops the claim's
 * verification until a reviewer records it again. Registration ownership is about the registration, not the CAD, so
 * no new version drops it; the identifier never changes, so authority identity follows the name.
 */
export const CLAIM_FIELDS: Record<Claim, string[]> = {
  "publisher-identity": ["publisher"],
  "endpoint-control": ["mcpEndpoints"],
  "authority-scope": ["scope", "domains"],
  "authority-identity": ["authorityId", "name"],
  "registration-ownership": [],
};

/** The claims a new version's changed top-level fields touch. */
export function claimsTouched(changedFields: string[]): Claim[] {
  const changed = new Set(changedFields);
  return (Object.keys(CLAIM_FIELDS) as Claim[]).filter((claim) => CLAIM_FIELDS[claim].some((field) => changed.has(field)));
}
