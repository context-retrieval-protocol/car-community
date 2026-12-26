import type { Caller, Reach } from "../lib/caller.js";

/**
 * Who may see which authority (F17). An authority is visible to anyone, to signed-in callers, or to named groups.
 * Reviewers and administrators see every authority; publishers also see those in their namespaces. Everyone else is
 * told "not found", exactly as for an authority that does not exist.
 *
 * A caller with a reach (an API client a host issued) sees nothing outside it, whatever its role or the authority's
 * visibility: the reach is checked first. A caller may also see some authorities whatever its reach, role or their
 * visibility (alwaysSees): a host's authorities meant for everyone.
 */
export interface VisibilityScope {
  /** Sees every authority, whatever its visibility. */
  all: boolean;
  signedIn: boolean;
  groups: readonly string[];
  /** Namespaces whose authorities this caller publishes, and so always sees. */
  namespaces: readonly string[];
  /** The authorities the caller is limited to; undefined for no limit. */
  reach?: Reach;
  /** Authorities seen whatever the reach, role or visibility level. */
  alwaysSees?: readonly string[];
}

export interface VisibleThing {
  /** Needed for a scope with a reach; a thing without it is outside every reach. */
  authorityId?: string;
  namespace: string;
  visibilityLevel: "public" | "signed_in" | "groups";
  visibilityGroups: readonly string[];
  /** The CAD of the current version, whose domains a reach may name. */
  cad?: unknown;
}

/** The Information Domain identifiers a CAD names. */
export function domainsOf(cad: unknown): string[] {
  const domains = (cad as { domains?: unknown } | null | undefined)?.domains;
  if (!Array.isArray(domains)) return [];
  return domains.map((d) => (d as { id?: unknown } | null)?.id).filter((id): id is string => typeof id === "string");
}

function inReach(reach: Reach | undefined, thing: VisibleThing): boolean {
  if (!reach) return true;
  if (reach.namespaces.includes(thing.namespace)) return true;
  if (thing.authorityId !== undefined && reach.authorities.includes(thing.authorityId)) return true;
  return domainsOf(thing.cad).some((d) => reach.domains.includes(d));
}

export const Visibility = {
  scopeOf(caller: Caller): VisibilityScope {
    return {
      all: caller.hasRole("reviewer"),
      signedIn: !caller.isAnonymous,
      groups: caller.groups,
      namespaces: caller.publisherNamespaces,
      ...(caller.reach ? { reach: caller.reach } : {}),
      ...(caller.alwaysSees?.length ? { alwaysSees: caller.alwaysSees } : {}),
    };
  },

  canSee(scope: VisibilityScope, thing: VisibleThing): boolean {
    if (thing.authorityId !== undefined && scope.alwaysSees?.includes(thing.authorityId)) return true;
    if (!inReach(scope.reach, thing)) return false;
    if (scope.all || scope.namespaces.includes(thing.namespace)) return true;
    switch (thing.visibilityLevel) {
      case "public":
        return true;
      case "signed_in":
        return scope.signedIn;
      case "groups":
        return scope.signedIn && thing.visibilityGroups.some((g) => scope.groups.includes(g));
    }
  },

  /** Whether the caller may see the authority's visibility setting itself (Cad.visibility). */
  seesSettings(scope: VisibilityScope, thing: Pick<VisibleThing, "namespace">): boolean {
    if (scope.reach && !scope.reach.namespaces.includes(thing.namespace)) return false;
    return scope.all || scope.namespaces.includes(thing.namespace);
  },
};
