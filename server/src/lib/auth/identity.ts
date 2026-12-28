import type { CallerIdentity } from "../caller.js";

/** Claims as an identity provider returns them, in an ID token or an access token. */
export type Claims = Record<string, unknown>;

/**
 * Reads who someone is from their token's claims: the subject, and only the name, email and group names (N10).
 * The groups claim may be a dotted path, for providers that nest it (realm_access.roles), and may name several
 * claims, comma-separated (groups,roles): their names are put together, so a provider's roles map like groups.
 */
export function identityFromClaims(claims: Claims, groupsClaim: string): CallerIdentity {
  const subject = claims.sub;
  if (typeof subject !== "string" || subject === "") throw new Error("The token has no subject.");
  const identity: CallerIdentity = { subject, groups: groupsOf(claims, groupsClaim) };
  const name = text(claims.name) ?? text(claims.preferred_username);
  const email = text(claims.email);
  if (name) identity.name = name;
  if (email) identity.email = email;
  return identity;
}

/**
 * True when the claims hold every required value: a claim equal to it, or a list of strings that includes it. A host
 * whose provider serves many organizations requires the organization's own claim (its id there), so one organization's
 * people never sign in to another's registry.
 */
export function hasRequiredClaims(claims: Claims, required: Readonly<Record<string, string>> | undefined): boolean {
  if (!required) return true;
  return Object.entries(required).every(([name, value]) => {
    const held = claims[name];
    return held === value || (Array.isArray(held) && held.includes(value));
  });
}

/** The scopes an access token carries: the space-separated scope claim, or an scp list. */
export function scopesOf(claims: Claims): string[] {
  if (typeof claims.scope === "string") return claims.scope.split(" ").filter(Boolean);
  if (Array.isArray(claims.scp)) return claims.scp.filter((s): s is string => typeof s === "string");
  return [];
}

function groupsOf(claims: Claims, paths: string): string[] {
  const names = paths
    .split(",")
    .map((path) => path.trim())
    .filter(Boolean)
    .flatMap((path) => groupsAt(claims, path));
  return [...new Set(names)];
}

function groupsAt(claims: Claims, path: string): string[] {
  let value: unknown = claims;
  for (const part of path.split(".")) value = value && typeof value === "object" ? (value as Claims)[part] : undefined;
  if (!Array.isArray(value)) return [];
  // Some providers send full paths (/team/sub-team); a group is named by its last part.
  return value.filter((g): g is string => typeof g === "string").map((g) => g.replace(/^.*\//, "")).filter(Boolean);
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}
