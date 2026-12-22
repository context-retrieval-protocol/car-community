import type { Caller } from "../lib/caller.js";

/**
 * Who may see which authority (F17). An authority is visible to anyone, to signed-in callers, or to named groups.
 * Reviewers and administrators see every authority; publishers also see those in their namespaces. Everyone else is
 * told "not found", exactly as for an authority that does not exist.
 */
export interface VisibilityScope {
  /** Sees every authority, whatever its visibility. */
  all: boolean;
  signedIn: boolean;
  groups: readonly string[];
  /** Namespaces whose authorities this caller publishes, and so always sees. */
  namespaces: readonly string[];
}

export interface VisibleThing {
  namespace: string;
  visibilityLevel: "public" | "signed_in" | "groups";
  visibilityGroups: readonly string[];
}

export const Visibility = {
  scopeOf(caller: Caller): VisibilityScope {
    return {
      all: caller.hasRole("reviewer"),
      signedIn: !caller.isAnonymous,
      groups: caller.groups,
      namespaces: caller.publisherNamespaces,
    };
  },

  canSee(scope: VisibilityScope, thing: VisibleThing): boolean {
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
    return scope.all || scope.namespaces.includes(thing.namespace);
  },
};
