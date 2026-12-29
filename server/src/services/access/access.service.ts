import { Caller, type CallerIdentity, type Role } from "../../lib/caller.js";
import type { PageRequest, RoleAssignment, RoleAssignmentInput, RoleAssignmentPage } from "../../lib/contract-types.js";
import { Cursor, toPage } from "../../lib/cursor.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../lib/errors.js";
import type { RequestContext } from "../../lib/request-context.js";
import type { NamespaceRepository } from "../../repositories/namespace.repository.js";
import type { RoleAssignmentRepository, RoleAssignmentRow } from "../../repositories/role-assignment.repository.js";
import { BaseService, type ServiceDependencies } from "../base.service.js";

/** Turns a signed-in identity into a caller with the roles its groups hold. The authenticator depends on this alone. */
export interface RoleSource {
  callerFor(identity: CallerIdentity): Promise<Caller>;
}

/**
 * Roles come from groups in the organization's identity provider (F23): an administrator gives a group a role, and
 * everyone in the group holds it. A publisher role applies to one namespace (F24); the other roles to the whole
 * registry. The registry always keeps at least one administrator group.
 */
export class AccessService extends BaseService implements RoleSource {
  constructor(
    deps: ServiceDependencies,
    private readonly assignments: RoleAssignmentRepository,
    private readonly namespaces: NamespaceRepository,
  ) {
    super(deps);
  }

  async callerFor(identity: CallerIdentity): Promise<Caller> {
    const held = await this.assignments.forGroups(identity.groups);
    const namespaces = held.filter((a) => a.role === "publisher" && a.namespace).map((a) => a.namespace as string);
    return Caller.signedIn(identity, held.map((a) => a.role), namespaces, held.map((a) => ({ role: a.role, group: a.group, ...(a.namespace ? { namespace: a.namespace } : {}) })));
  }

  async list(_ctx: RequestContext, page: PageRequest): Promise<RoleAssignmentPage> {
    const queryKey = Cursor.queryKey({ roleAssignments: true });
    const after = page.cursor ? Cursor.decode(page.cursor, queryKey) : undefined;
    const [rows, total] = await Promise.all([this.assignments.list(page.limit, after), this.assignments.count()]);
    return toPage(rows, page.limit, { queryKey, keyOf: (a) => [a.group, a.id], map: AccessService.entry, total });
  }

  async assign(ctx: RequestContext, input: RoleAssignmentInput): Promise<RoleAssignment> {
    const group = input.group.trim();
    if (!group) throw new BadRequestError("Name the group that gets the role.", undefined, "group-required");
    const namespace = input.namespace ?? null;
    if (input.role === "publisher" && !namespace) {
      throw new BadRequestError("A publisher role applies to one namespace: name it.", undefined, "namespace-required");
    }
    if (input.role !== "publisher" && namespace) {
      throw new BadRequestError(`The ${input.role} role applies to the whole registry, not to one namespace.`, undefined, "namespace-not-allowed");
    }
    return this.change(ctx, async (tx) => {
      const assignments = this.assignments.in(tx);
      await assignments.lockForChange();
      if (namespace && !(await this.namespaces.in(tx).exists(namespace))) {
        throw new BadRequestError(`The namespace ${namespace} is not registered.`, undefined, "unknown-namespace");
      }
      if (await assignments.findSame(group, input.role, namespace)) {
        throw new ConflictError("This group already holds this role.", "assignment-exists");
      }
      const row = await assignments.create({ group, role: input.role, namespace });
      return { result: AccessService.entry(row), audit: { action: "role.assigned", subject: group, detail: AccessService.detail(row) } };
    });
  }

  async remove(ctx: RequestContext, assignmentId: string): Promise<void> {
    await this.change(ctx, async (tx) => {
      const assignments = this.assignments.in(tx);
      await assignments.lockForChange();
      const row = await assignments.find(assignmentId);
      if (!row) throw new NotFoundError("No role assignment has this id.");
      if (row.role === "administrator" && (await assignments.countWithRole("administrator")) <= 1) {
        throw new ConflictError("This is the last administrator group. Give another group the administrator role first.", "last-administrator");
      }
      await assignments.delete(assignmentId);
      return { result: undefined, audit: { action: "role.removed", subject: row.group, detail: AccessService.detail(row) } };
    });
  }

  /**
   * Gives the group the administrator role when no group holds it, so the first administrator can sign in and
   * assign the rest. Returns true when it did.
   */
  async ensureInitialAdministrator(ctx: RequestContext, group: string): Promise<boolean> {
    return this.change(ctx, async (tx) => {
      const assignments = this.assignments.in(tx);
      await assignments.lockForChange();
      if ((await assignments.countWithRole("administrator")) > 0) {
        return { result: false, audit: undefined };
      }
      const row = await assignments.create({ group, role: "administrator", namespace: null });
      return { result: true, audit: { action: "role.assigned", subject: group, detail: AccessService.detail(row) } };
    });
  }

  private static entry(row: RoleAssignmentRow): RoleAssignment {
    return { id: row.id, group: row.group, role: row.role, ...(row.namespace ? { namespace: row.namespace } : {}) };
  }

  private static detail(row: RoleAssignmentRow): { id: string; role: Role; namespace?: string } {
    return { id: row.id, role: row.role, ...(row.namespace ? { namespace: row.namespace } : {}) };
  }
}
