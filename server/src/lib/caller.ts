/**
 * Who is calling. Sign-in (plan step 6) fills in a signed-in caller; until then, and for every request without a
 * token, the caller is anonymous. Services receive the caller through the RequestContext and never read headers.
 */

export const ROLES = ["reader", "publisher", "reviewer", "administrator"] as const;
export type Role = (typeof ROLES)[number];

/** Roles are ordered: each one includes the rights of the roles before it ("Minimum role" in the contract). */
const RANK: Record<Role, number> = { reader: 1, publisher: 2, reviewer: 3, administrator: 4 };

export interface CallerIdentity {
  /** Stable subject from the identity provider. */
  subject: string;
  name?: string;
  email?: string;
  /** Group names from the identity provider (N10: the only personal data kept besides name and email). */
  groups: string[];
}

export class Caller {
  private constructor(
    readonly identity: CallerIdentity | undefined,
    /** Roles granted through role assignments. */
    readonly roles: ReadonlySet<Role>,
    /** Namespaces this caller may publish under (F24). */
    readonly publisherNamespaces: readonly string[],
  ) {}

  static anonymous(): Caller {
    return new Caller(undefined, new Set(), []);
  }

  /** Work the registry does itself, such as the seed import, recorded in the audit log as system:<name>. */
  static system(name: string): Caller {
    return new Caller({ subject: `system:${name}`, groups: [] }, new Set(["administrator"]), []);
  }

  static signedIn(identity: CallerIdentity, roles: Iterable<Role>, publisherNamespaces: Iterable<string> = []): Caller {
    return new Caller(identity, new Set(roles), [...new Set(publisherNamespaces)]);
  }

  get isAnonymous(): boolean {
    return this.identity === undefined;
  }

  /** The name the audit log records for this caller. */
  get actor(): string {
    return this.identity?.subject ?? "anonymous";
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

  mayPublishUnder(namespace: string): boolean {
    return this.hasRole("administrator") || this.publisherNamespaces.includes(namespace);
  }
}
