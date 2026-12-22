import { Prisma } from "../../generated/prisma/client.js";
import type { VisibilityScope } from "../../services/visibility.js";

/**
 * The SQL form of Visibility.canSee, for queries that filter many authorities at once. Both forms implement the
 * same rule (services/visibility.ts); tests check them against each other.
 */
export function visibleTo(scope: VisibilityScope, alias: string): Prisma.Sql {
  if (scope.all) return Prisma.sql`TRUE`;
  const a = Prisma.raw(alias);
  const parts: Prisma.Sql[] = [Prisma.sql`${a}.visibility_level = 'public'`];
  if (scope.namespaces.length) parts.push(Prisma.sql`${a}.namespace = ANY(${[...scope.namespaces]}::text[])`);
  if (scope.signedIn) {
    parts.push(Prisma.sql`${a}.visibility_level = 'signed-in'`);
    if (scope.groups.length) {
      parts.push(Prisma.sql`(${a}.visibility_level = 'groups' AND ${a}.visibility_groups && ${[...scope.groups]}::text[])`);
    }
  }
  return Prisma.sql`(${Prisma.join(parts, " OR ")})`;
}

/** The current version of each authority, joined as v to authorities a. */
export const CURRENT_VERSION_JOIN = Prisma.sql`JOIN authority_versions v ON v.authority_ref = a.id AND v.version = a.current_version`;
