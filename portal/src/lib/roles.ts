/** The registry's four roles, in order: each includes the rights of the ones before it (F23). */
export const ROLES = ["reader", "publisher", "reviewer", "administrator"] as const;
export type Role = (typeof ROLES)[number];

const RANK: Record<Role, number> = { reader: 1, publisher: 2, reviewer: 3, administrator: 4 };

export const ROLE_LABELS: Record<Role, string> = {
  reader: "Reader",
  publisher: "Publisher",
  reviewer: "Reviewer",
  administrator: "Administrator",
};

/** What each role can do, as the Access board states it. */
export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  reader: "Find authorities, read descriptions and connect agents.",
  publisher: "Also create drafts, submit them and manage status, within assigned namespaces.",
  reviewer: "Also approve or return drafts, except their own, and record verifications.",
  administrator: "Also manage namespaces, domains, access and settings.",
};

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

/** True when someone holding `held` may do what needs `minimum`. */
export function hasRole(held: Role | undefined, minimum: Role): boolean {
  return held !== undefined && RANK[held] >= RANK[minimum];
}

/** True when this person may publish under the namespace: a publisher assigned to it, or an administrator (F24). */
export function mayPublishUnder(session: { role?: Role; namespaces: string[] } | undefined, namespace: string): boolean {
  if (!session) return false;
  return hasRole(session.role, "administrator") || (hasRole(session.role, "publisher") && session.namespaces.includes(namespace));
}
