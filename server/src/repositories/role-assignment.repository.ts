import type { Role } from "../lib/caller.js";
import { BaseRepository } from "./base.repository.js";

export interface RoleAssignmentRow {
  id: string;
  group: string;
  role: Role;
  namespace: string | null;
}

const COLUMNS = { id: true, group: true, role: true, namespace: true } as const;

/** Which group holds which role (F23), and for publishers under which namespace (F24). */
export class RoleAssignmentRepository extends BaseRepository {
  /** A page in group order, after the given (group, id) key. */
  async list(limit: number, after?: (string | number)[]): Promise<RoleAssignmentRow[]> {
    const where = after
      ? { OR: [{ group: { gt: String(after[0]) } }, { group: String(after[0]), id: { gt: String(after[1]) } }] }
      : {};
    return this.client.roleAssignment.findMany({
      where,
      select: COLUMNS,
      orderBy: [{ group: "asc" }, { id: "asc" }],
      take: BaseRepository.fetchSize(limit),
    });
  }

  async count(): Promise<number> {
    return this.client.roleAssignment.count();
  }

  /** Every assignment held by any of these groups. */
  async forGroups(groups: readonly string[]): Promise<RoleAssignmentRow[]> {
    if (groups.length === 0) return [];
    return this.client.roleAssignment.findMany({ where: { group: { in: [...groups] } }, select: COLUMNS });
  }

  async find(id: string): Promise<RoleAssignmentRow | undefined> {
    return (await this.client.roleAssignment.findUnique({ where: { id }, select: COLUMNS })) ?? undefined;
  }

  async findSame(group: string, role: Role, namespace: string | null): Promise<RoleAssignmentRow | undefined> {
    return (await this.client.roleAssignment.findFirst({ where: { group, role, namespace }, select: COLUMNS })) ?? undefined;
  }

  async countWithRole(role: Role): Promise<number> {
    return this.client.roleAssignment.count({ where: { role } });
  }

  async create(assignment: { group: string; role: Role; namespace: string | null }): Promise<RoleAssignmentRow> {
    return this.client.roleAssignment.create({ data: assignment, select: COLUMNS });
  }

  /** Serializes changes to role assignments for the rest of the transaction, so checks such as the last administrator hold. */
  async lockForChange(): Promise<void> {
    await this.client.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"car.role_assignments"}))`;
  }

  async delete(id: string): Promise<void> {
    await this.client.roleAssignment.delete({ where: { id } });
  }
}
