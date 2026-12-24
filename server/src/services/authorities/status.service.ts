import type { Cad, Status } from "../../lib/contract-types.js";
import { BadRequestError, ConflictError, ForbiddenError, PreconditionFailedError } from "../../lib/errors.js";
import type { RequestContext } from "../../lib/request-context.js";
import type { AuthorityRepository, AuthorityRow, AuthorityWriter, StatusChange } from "../../repositories/authority.repository.js";
import { BaseService, type ServiceDependencies } from "../base.service.js";
import { Visibility } from "../visibility.js";
import { AuthorityService } from "./authority.service.js";
import type { CadPresenter } from "./cad-presenter.js";
import { MAY_NAME_REPLACEMENT, NEEDS_REASON, STAY, TRANSITIONS, WITHDRAWN_OPERATION } from "./status-rules.js";

/** The day as the registry records a planned withdrawal (a date, no time). */
const today = (now: Date) => now.toISOString().slice(0, 10);

/**
 * Registration status and availability (F15, F16, CAR 14.5). Status moves by the rules in status-rules.ts, without
 * review: it does not change the description, so no new version is published. Availability is the publisher's to set
 * at any time. Withdrawal is permanent: the record and its versions stay, its endpoints are no longer offered, and its
 * identifier is never registered again. Each change names the ETag the caller read.
 */
export class StatusService extends BaseService {
  constructor(
    deps: ServiceDependencies,
    private readonly authorities: AuthorityRepository,
    private readonly writer: AuthorityWriter,
    private readonly presenter: CadPresenter,
    private readonly now: () => Date = () => new Date(),
  ) {
    super(deps);
  }

  async set(ctx: RequestContext, authorityId: string, ifMatch: string | undefined, input: Status): Promise<{ cad: Cad; etag: string }> {
    const readAt = StatusService.readAtOf(ifMatch);
    const row = this.visibleOrNotFound(ctx, await this.authorities.find(authorityId));
    if (!ctx.caller.mayPublishUnder(row.namespace)) throw new ForbiddenError(`You may not publish under ${row.namespace}.`, "namespace-not-allowed");
    const change = await this.decide(ctx, row, input);

    await this.change(ctx, async (tx) => {
      if (!(await this.writer.in(tx).changeStatus(row.ref, readAt, change))) throw new PreconditionFailedError();
      const from = { registration: row.registration, operation: row.operation };
      const to = { ...from, ...change, plannedWithdrawal: input.plannedWithdrawal ?? null };
      return { result: undefined, audit: { action: "authority.status-changed", subject: authorityId, detail: { from, to } } };
    });
    const updated = (await this.authorities.find(authorityId)) as AuthorityRow;
    const verifications = (await this.authorities.verifications([updated.ref])).get(updated.ref) ?? [];
    return { cad: this.presenter.cad(updated, verifications), etag: AuthorityService.etag(updated, verifications) };
  }

  /** The change to make, once every rule holds: who may make it, what it needs, and what it may name. */
  private async decide(ctx: RequestContext, row: AuthorityRow, input: Status): Promise<StatusChange> {
    const from = row.registration;
    const to = input.registration;
    if (from === "withdrawn") throw new ConflictError("A withdrawn authority stays withdrawn.", "withdrawn");
    const needed = from === to ? STAY[from] : TRANSITIONS[from][to];
    if (!needed) throw new ConflictError(`An authority cannot move from ${from} to ${to}.`, "transition-not-allowed");
    if (!ctx.caller.hasRole(needed)) {
      throw new ForbiddenError(from === to ? `Only an administrator changes a ${from} authority.` : `Only an administrator moves an authority from ${from} to ${to}.`, "transition-not-allowed");
    }

    const reason = input.statusDescription?.trim() || null;
    if (NEEDS_REASON.includes(to) && !reason) throw new BadRequestError(`Say why the authority is ${to}: agents and people are shown the reason.`, undefined, "reason-required");
    if (input.replacedBy && !MAY_NAME_REPLACEMENT.includes(to)) {
      throw new BadRequestError("Only a deprecated or withdrawn authority names a replacement.", undefined, "replacement-not-allowed");
    }
    if (input.plannedWithdrawal && to !== "deprecated") {
      throw new BadRequestError("Only a deprecated authority plans a withdrawal date.", undefined, "planned-withdrawal-not-allowed");
    }
    if (input.plannedWithdrawal && input.plannedWithdrawal < today(this.now())) {
      throw new BadRequestError("A planned withdrawal date cannot be in the past.", undefined, "planned-withdrawal-past");
    }
    if (input.replacedBy) await this.checkReplacement(ctx, row, input.replacedBy);

    return {
      registration: to,
      operation: to === "withdrawn" ? WITHDRAWN_OPERATION : input.operation,
      statusReason: reason,
      replacedBy: input.replacedBy ?? null,
      plannedWithdrawal: input.plannedWithdrawal ? new Date(`${input.plannedWithdrawal}T00:00:00Z`) : null,
    };
  }

  /** A replacement is another authority the caller can see that is not withdrawn itself. */
  private async checkReplacement(ctx: RequestContext, row: AuthorityRow, replacedBy: string): Promise<void> {
    if (replacedBy === row.authorityId) throw new BadRequestError("An authority cannot replace itself.", undefined, "invalid-replacement");
    const replacement = await this.authorities.find(replacedBy);
    if (!replacement || !Visibility.canSee(this.scope(ctx), replacement)) {
      throw new BadRequestError("No authority you can see has this identifier.", undefined, "invalid-replacement");
    }
    if (replacement.registration === "withdrawn") throw new BadRequestError("A withdrawn authority cannot be the replacement.", undefined, "invalid-replacement");
  }

  /** The last change time an authority's ETag ("<version>.<milliseconds>.<digest>") names; 400 without one. */
  private static readAtOf(ifMatch: string | undefined): Date {
    const match = /^(?:W\/)?"\d+\.(\d+)(?:\.[0-9a-f]+)?"$/.exec(ifMatch?.trim() ?? "");
    if (!match) throw new BadRequestError("Send If-Match with the ETag of the authority you read.", undefined, "if-match-required");
    return new Date(Number(match[1]));
  }
}
