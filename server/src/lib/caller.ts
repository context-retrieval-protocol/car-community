/**
 * Who is calling: signed in through the portal or with a bearer token, or anonymous for every request without
 * either. Services receive the caller through the RequestContext and never read headers.
 */

export const ROLES = ["reader", "publisher", "reviewer", "administrator"] as const;
export type Role = (typeof ROLES)[number];

/** Roles are ordered: each one includes the rights of the roles before it ("Minimum role" in the contract). */
const RANK: Record<Role, number> = { reader: 1, publisher: 2, reviewer: 3, administrator: 4 };

/** The OAuth scope that carries each role in a bearer token (docs/specification/api.md). */
export const ROLE_SCOPES: Record<Role, string> = {
  reader: "car.read",
  publisher: "car.publish",
  reviewer: "car.review",
  administrator: "car.admin",
};

/** The highest role a token's scopes allow, or undefined when it carries none of the registry's scopes. */
export function roleForScopes(scopes: Iterable<string>): Role | undefined {
  const granted = new Set(scopes);
  let best: Role | undefined;
  for (const role of ROLES) if (granted.has(ROLE_SCOPES[role]) && (!best || RANK[role] > RANK[best])) best = role;
  return best;
}

export interface CallerIdentity {
  /** Stable subject from the identity provider. */
  subject: string;
  name?: string;
  email?: string;
  /** Group names from the identity provider (N10: the only personal data kept besides name and email). */
  groups: string[];
  /** When the portal session began and when it ends. Only a portal session has one; a bearer token has none. */
  session?: { startedAt: Date; expiresAt: Date };
}

/** A role a caller holds, and the group whose role assignment gives it; a publisher role names its namespace. */
export interface RoleGrant {
  role: Role;
  group: string;
  namespace?: string;
}

/**
 * The authorities a caller is limited to, whatever its role: those under the namespaces, those in the domains and
 * those named. A host that issues its own API clients sets it; a caller without a reach is not limited. A reach with
 * all three lists empty reaches nothing.
 */
export interface Reach {
  namespaces: readonly string[];
  /** Information Domain identifiers, matched against the authority's current version. */
  domains: readonly string[];
  /** Authority identifiers. */
  authorities: readonly string[];
}

/** The provider and organization a caller's CADs must name (Caller.declaring). */
export interface Declaration {
  providerId: string;
  organizationId: string;
}

export class Caller {
  private constructor(
    readonly identity: CallerIdentity | undefined,
    /** Roles granted through role assignments. */
    readonly roles: ReadonlySet<Role>,
    /** Namespaces this caller may publish under (F24). */
    readonly publisherNamespaces: readonly string[],
    /** The role assignments that give the roles: which group each role comes from. Empty for none. */
    readonly roleGrants: readonly RoleGrant[],
    /** The authorities this caller is limited to; undefined for no limit. */
    readonly reach?: Reach,
    /** Authorities this caller sees whatever its reach, its role or their visibility level; undefined for none. */
    readonly alwaysSees?: readonly string[],
    /** Namespaces this caller may never publish under, whatever its role or reach; undefined for none. */
    readonly barredNamespaces?: readonly string[],
    /** Under these namespaces, the only identifiers this caller may publish; undefined for no such limit. */
    readonly namedOnly?: Readonly<Record<string, readonly string[]>>,
    /** Who every CAD this caller publishes must name as its provider and organization; undefined for no such rule. */
    readonly declares?: Declaration,
    /** Under these namespaces, prefixes of further identifiers this caller may publish (CAR 9.4); undefined for none. */
    readonly prefixedOnly?: Readonly<Record<string, readonly string[]>>,
  ) {}

  /** The same caller limited to a reach. Publishing, review and every read keep within it. */
  within(reach: Reach): Caller {
    const copy = (list: readonly string[]) => Object.freeze([...new Set(list)]);
    const frozen: Reach = Object.freeze({ namespaces: copy(reach.namespaces), domains: copy(reach.domains), authorities: copy(reach.authorities) });
    return new Caller(this.identity, this.roles, this.publisherNamespaces, this.roleGrants, frozen, this.alwaysSees, this.barredNamespaces, this.namedOnly, this.declares, this.prefixedOnly);
  }

  /**
   * The same caller also seeing these authorities, whatever its reach, its role or their visibility level: a host
   * that lets some authorities be found by everyone sets it. Seeing is all it gives: publishing, review and the
   * authority's settings keep to the caller's role and reach.
   */
  alsoSeeing(authorityIds: readonly string[]): Caller {
    const sees = Object.freeze([...new Set([...(this.alwaysSees ?? []), ...authorityIds])]);
    return new Caller(this.identity, this.roles, this.publisherNamespaces, this.roleGrants, this.reach, sees, this.barredNamespaces, this.namedOnly, this.declares, this.prefixedOnly);
  }

  /**
   * The same caller never publishing under these namespaces, even as an administrator: a host whose namespace is
   * held for someone else (a provider publishing for the organization) sets it. Reading and review are unchanged.
   */
  notPublishingUnder(namespaces: readonly string[]): Caller {
    if (!namespaces.length) return this;
    const barred = Object.freeze([...new Set([...(this.barredNamespaces ?? []), ...namespaces])]);
    return new Caller(this.identity, this.roles, this.publisherNamespaces, this.roleGrants, this.reach, this.alwaysSees, barred, this.namedOnly, this.declares, this.prefixedOnly);
  }

  /**
   * The same caller publishing under this namespace only the identifiers given, and those that begin with one of the
   * prefixes (CAR 9.4: exact, case-sensitive, and longer than the prefix): a host that holds a namespace for someone who
   * may use only part of it (a provider's names for one organization) sets it.
   */
  onlyNamesUnder(namespace: string, authorityIds: readonly string[], prefixes: readonly string[] = []): Caller {
    const named = Object.freeze({ ...this.namedOnly, [namespace]: Object.freeze([...new Set(authorityIds)]) });
    const prefixed = Object.freeze({ ...this.prefixedOnly, [namespace]: Object.freeze([...new Set(prefixes)]) });
    return new Caller(this.identity, this.roles, this.publisherNamespaces, this.roleGrants, this.reach, this.alwaysSees, this.barredNamespaces, named, this.declares, prefixed);
  }

  /**
   * The same caller publishing only CADs that name this provider (CAR 8.5) and, when they name an organization, this
   * one (CAR 9.5): a host that lets a CA Provider publish for an organization sets it. The registry fills in nothing.
   */
  declaring(declaration: Declaration): Caller {
    const frozen = Object.freeze({ ...declaration });
    return new Caller(this.identity, this.roles, this.publisherNamespaces, this.roleGrants, this.reach, this.alwaysSees, this.barredNamespaces, this.namedOnly, frozen, this.prefixedOnly);
  }

  /** What a CAD must declare for this caller to publish it, as [JSON Pointer, problem] pairs; none when it may. */
  declarationProblems(cad: Record<string, unknown>): [string, string][] {
    const rule = this.declares;
    if (!rule) return [];
    const problems: [string, string][] = [];
    const provider = cad.provider as { providerId?: unknown } | undefined;
    if (provider?.providerId !== rule.providerId) problems.push(["/cad/provider/providerId", `must be ${rule.providerId}`]);
    const organization = cad.organization as { organizationId?: unknown } | undefined;
    if (organization !== undefined && organization?.organizationId !== rule.organizationId) {
      problems.push(["/cad/organization/organizationId", `must be ${rule.organizationId}`]);
    }
    return problems;
  }

  /**
   * True when no reach limits the caller, or the reach names this namespace. Whether an authority is in reach is
   * decided with its visibility (services/visibility.ts).
   */
  reachesNamespace(namespace: string): boolean {
    return !this.reach || this.reach.namespaces.includes(namespace);
  }

  /**
   * The namespaces whose drafts and namespace entries the caller may list, or undefined for every one: a reviewer
   * lists all, anyone else those it publishes under, and a caller with a reach no more than the namespaces it names.
   */
  listedNamespaces(): readonly string[] | undefined {
    const own = this.hasRole("reviewer") ? undefined : this.publisherNamespaces;
    const reach = this.reach?.namespaces;
    if (!reach) return own;
    return own ? own.filter((n) => reach.includes(n)) : reach;
  }

  static anonymous(): Caller {
    return new Caller(undefined, new Set(), [], []);
  }

  /** Work the registry does itself, such as the seed import, recorded in the audit log as system:<name>. */
  static system(name: string): Caller {
    return new Caller({ subject: `system:${name}`, groups: [] }, new Set(["administrator"]), [], []);
  }

  /** A signed-in caller. Grants name the group each role comes from (the portal's Account panel shows them). */
  static signedIn(identity: CallerIdentity, roles: Iterable<Role>, publisherNamespaces: Iterable<string> = [], grants: readonly RoleGrant[] = []): Caller {
    const frozen = Object.freeze(grants.map((g) => Object.freeze({ role: g.role, group: g.group, ...(g.namespace ? { namespace: g.namespace } : {}) })));
    return new Caller(identity, new Set(roles), [...new Set(publisherNamespaces)], frozen);
  }

  get isAnonymous(): boolean {
    return this.identity === undefined;
  }

  /** The name the audit log records for this caller. */
  get actor(): string {
    return this.identity?.subject ?? "anonymous";
  }

  /** The name pages show for this caller: the identity provider's name, else the email, else the subject. */
  get displayName(): string {
    return this.identity?.name ?? this.identity?.email ?? this.actor;
  }

  get groups(): readonly string[] {
    return this.identity?.groups ?? [];
  }

  /** The highest role held, or undefined for none. */
  get highestRole(): Role | undefined {
    let best: Role | undefined;
    for (const role of this.roles) if (!best || RANK[role] > RANK[best]) best = role;
    return best;
  }

  /** True when the caller holds this role or a higher one. */
  hasRole(minimum: Role): boolean {
    const best = this.highestRole;
    return best !== undefined && RANK[best] >= RANK[minimum];
  }

  /**
   * The same caller with no role above the given one: a bearer token's scopes never exceed the caller's role, and its
   * role never exceeds the token's scopes. With no maximum the caller keeps no role at all.
   */
  limitedTo(maximum: Role | undefined): Caller {
    const roles = maximum ? [...this.roles].filter((r) => RANK[r] <= RANK[maximum]) : [];
    const best = this.highestRole;
    // A higher role includes the lower ones, so the cap itself is held whenever the caller held anything above it.
    if (maximum && best && RANK[best] > RANK[maximum]) roles.push(maximum);
    const capped = new Set(roles);
    const namespaces = maximum && RANK[maximum] >= RANK.publisher ? this.publisherNamespaces : [];
    return new Caller(this.identity, capped, namespaces, this.roleGrants, this.reach, this.alwaysSees, this.barredNamespaces, this.namedOnly, this.declares, this.prefixedOnly);
  }

  /**
   * Publishing under a namespace needs the right to it and, for a caller with a reach, that namespace in the reach;
   * a barred namespace is refused to everyone.
   */
  mayPublishUnder(namespace: string): boolean {
    if (this.barredNamespaces?.includes(namespace)) return false;
    return (this.hasRole("administrator") || this.publisherNamespaces.includes(namespace)) && this.reachesNamespace(namespace);
  }

  /** Publishing this identifier: publishing under its namespace, and, where only some names are allowed there, this one. */
  mayPublish(authorityId: string): boolean {
    const namespace = authorityId.split(":")[2] ?? "";
    if (!this.mayPublishUnder(namespace)) return false;
    const named = this.namedOnly?.[namespace];
    if (!named) return true;
    const prefixes = this.prefixedOnly?.[namespace] ?? [];
    return named.includes(authorityId) || prefixes.some((p) => authorityId.length > p.length && authorityId.startsWith(p));
  }

  /** Reviewing the drafts under a namespace: a reviewer, within its reach. */
  mayReviewUnder(namespace: string): boolean {
    return this.hasRole("reviewer") && this.reachesNamespace(namespace);
  }
}
