import { Prisma } from "../../generated/prisma/client.js";
import type { Reach } from "../../lib/caller.js";
import type { VisibilityScope } from "../../services/visibility.js";

/**
 * The SQL form of Visibility.canSee, for queries that filter many authorities at once. Both forms implement the
 * same rule (services/visibility.ts); tests check them against each other.
 */
export function visibleTo(scope: VisibilityScope, alias: string): Prisma.Sql {
  const rule = reachAndLevels(scope, alias);
  if (!scope.alwaysSees?.length) return rule;
  return Prisma.sql`(${Prisma.raw(alias)}.authority_id = ANY(${[...scope.alwaysSees]}::text[]) OR ${rule})`;
}

function reachAndLevels(scope: VisibilityScope, alias: string): Prisma.Sql {
  const a = Prisma.raw(alias);
  const reach = scope.reach ? inReach(scope.reach, a) : undefined;
  if (scope.all) return reach ?? Prisma.sql`TRUE`;
  const parts: Prisma.Sql[] = [Prisma.sql`${a}.visibility_level = 'public'`];
  if (scope.namespaces.length) parts.push(Prisma.sql`${a}.namespace = ANY(${[...scope.namespaces]}::text[])`);
  if (scope.signedIn) {
    parts.push(Prisma.sql`${a}.visibility_level = 'signed-in'`);
    if (scope.groups.length) {
      parts.push(Prisma.sql`(${a}.visibility_level = 'groups' AND ${a}.visibility_groups && ${[...scope.groups]}::text[])`);
    }
  }
  const levels = Prisma.sql`(${Prisma.join(parts, " OR ")})`;
  return reach ? Prisma.sql`(${reach} AND ${levels})` : levels;
}

/** The SQL form of the reach check: under a named namespace, named, or in a named domain by its current version. */
function inReach(reach: Reach, a: Prisma.Sql): Prisma.Sql {
  const parts: Prisma.Sql[] = [];
  if (reach.namespaces.length) parts.push(Prisma.sql`${a}.namespace = ANY(${[...reach.namespaces]}::text[])`);
  if (reach.authorities.length) parts.push(Prisma.sql`${a}.authority_id = ANY(${[...reach.authorities]}::text[])`);
  if (reach.domains.length) {
    parts.push(Prisma.sql`EXISTS (SELECT 1 FROM authority_versions rv, jsonb_array_elements(CASE WHEN jsonb_typeof(rv.cad -> 'domains') = 'array' THEN rv.cad -> 'domains' ELSE '[]'::jsonb END) d
      WHERE rv.authority_ref = ${a}.id AND rv.version = ${a}.current_version AND d ->> 'id' = ANY(${[...reach.domains]}::text[]))`);
  }
  return parts.length ? Prisma.sql`(${Prisma.join(parts, " OR ")})` : Prisma.sql`FALSE`;
}

/** The current version of each authority, joined as v to authorities a. */
export const CURRENT_VERSION_JOIN = Prisma.sql`JOIN authority_versions v ON v.authority_ref = a.id AND v.version = a.current_version`;
