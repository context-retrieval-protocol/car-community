import type { Cad } from "../../lib/contract-types.js";
import type { DbClient } from "../../lib/db.js";
import { ChecksFailedError, ConflictError, ForbiddenError, PreconditionFailedError } from "../../lib/errors.js";
import type { RequestContext } from "../../lib/request-context.js";
import type { DraftRepository, DraftRow, DraftTransition } from "../../repositories/draft.repository.js";
import type { AuditEntry } from "../audit/audit-writer.js";
import type { AuthorityService } from "../authorities/authority.service.js";
import type { Publication } from "../authorities/publication.js";
import { BaseService, type ServiceDependencies } from "../base.service.js";
import { DraftAccess, EDITABLE } from "./draft-access.js";
import type { DraftChecks } from "./draft-checks.js";
import type { Draft, DraftPresenter } from "./draft-presenter.js";

/** Whether submissions wait for a reviewer (F26: an administrator setting, on by default). */
export interface ReviewPolicy {
  reviewRequired(): Promise<boolean>;
}

/**
 * Review and publication (F13, F14). A publisher submits a draft that passes every check; with review on it waits for
 * a reviewer, who approves it (publishing the next version) or returns it with a note. Nobody approves their own
 * submission. With review off, a draft that passes every check is published on submission. Every step names the
 * revision it read (If-Match), so two people acting on one draft at once cannot both succeed.
 */
export class ReviewService extends BaseService {
  constructor(
    deps: ServiceDependencies,
    private readonly drafts: DraftRepository,
    private readonly checks: DraftChecks,
    private readonly publication: Publication,
    private readonly policy: ReviewPolicy,
    private readonly presenter: DraftPresenter,
    private readonly authorities: AuthorityService,
  ) {
    super(deps);
  }

  /** Submits a draft: it waits for review, or is published at once when review is off. Fails with every failed check. */
  async submit(ctx: RequestContext, id: string, ifMatch: string | undefined): Promise<{ draft: Draft; etag: string }> {
    const revision = DraftAccess.revisionOf(ifMatch);
    const row = DraftAccess.visible(ctx, await this.drafts.find(id));
    if (!EDITABLE.includes(row.state)) throw new ConflictError("This draft is already in review or published.", "draft-not-editable");
    if (!(await this.publication.wouldChange(row))) {
      throw new ConflictError("This draft changes nothing in the published version.", "no-change");
    }
    const checks = await this.passingChecks(ctx, row);
    const submitted = { submittedBy: ctx.caller.actor, submittedByName: ctx.caller.displayName, submittedAt: new Date(), reviewNote: null, checks };
    const reviewRequired = await this.policy.reviewRequired();
    const saved = await this.change(ctx, async (tx) => {
      if (reviewRequired) {
        const moved = await this.move(tx, row, revision, { state: "in_review", ...submitted });
        return { result: moved, audit: { action: "draft.submitted", subject: row.authorityId, detail: { draftId: id } } };
      }
      const { moved, audit } = await this.publish(tx, ctx, row, revision, submitted, { subject: ctx.caller.actor, name: ctx.caller.displayName });
      return { result: moved, audit };
    });
    return { draft: await this.presenter.entry(saved), etag: DraftAccess.etag(saved) };
  }

  /** Approves a submission and publishes it as the next version. Its checks run again first. */
  async approve(ctx: RequestContext, id: string, ifMatch: string | undefined, note?: string): Promise<Cad> {
    const revision = DraftAccess.revisionOf(ifMatch);
    const row = this.inReview(ctx, await this.drafts.find(id));
    if (row.submittedBy === ctx.caller.actor) {
      throw new ForbiddenError("You submitted this change, so another reviewer must approve it.", "own-submission");
    }
    const checks = await this.passingChecks(ctx, row, { reviewing: true });
    await this.change(ctx, async (tx) => {
      const { audit } = await this.publish(tx, ctx, row, revision, { reviewNote: note?.trim() || null, checks }, {
        subject: row.submittedBy ?? ctx.caller.actor,
        name: row.submittedByName ?? row.submittedBy ?? ctx.caller.displayName,
      });
      return { result: undefined, audit };
    });
    return (await this.authorities.get(ctx, row.authorityId)).description.cad;
  }

  /** Returns a submission to its publisher with a note saying what to change. */
  async return(ctx: RequestContext, id: string, ifMatch: string | undefined, note: string): Promise<{ draft: Draft; etag: string }> {
    const revision = DraftAccess.revisionOf(ifMatch);
    const row = this.inReview(ctx, await this.drafts.find(id));
    const saved = await this.change(ctx, async (tx) => {
      const moved = await this.move(tx, row, revision, { state: "returned", reviewNote: note.trim() });
      return { result: moved, audit: { action: "draft.returned", subject: row.authorityId, detail: { draftId: id } } };
    });
    return { draft: await this.presenter.entry(saved), etag: DraftAccess.etag(saved) };
  }

  private inReview(ctx: RequestContext, found: DraftRow | undefined): DraftRow {
    const row = DraftAccess.visible(ctx, found);
    if (row.state !== "in_review") throw new ConflictError("This draft is not waiting for review.", "not-in-review");
    return row;
  }

  /** Runs the six checks; any failure stops the step, with the results kept on the draft for the publisher to see. */
  private async passingChecks(ctx: RequestContext, row: DraftRow, options: { reviewing?: boolean } = {}): Promise<DraftRow["checks"]> {
    const checks = await this.checks.run(ctx, row, options);
    if (!checks.every((c) => c.passed)) {
      await this.drafts.recordChecks(row.id, checks);
      throw new ChecksFailedError(checks.filter((c) => !c.passed), "The draft does not pass every check yet.");
    }
    return checks;
  }

  /**
   * Moves the draft on if it is still at the revision the caller read (its If-Match); 412 when someone saved or acted
   * on it since. Every change to a draft takes a new revision, so this also holds the state the step started from.
   */
  private async move(tx: DbClient, row: DraftRow, revision: number, change: DraftTransition): Promise<DraftRow> {
    if (!(await this.drafts.in(tx).transition(row.id, revision, change))) throw new PreconditionFailedError();
    return (await this.drafts.in(tx).find(row.id)) as DraftRow;
  }

  /**
   * Publishes the draft as the next version. A draft that changes a published authority must still start from its
   * current version: one published in between (by another route, such as an import) would otherwise be overwritten.
   */
  private async publish(
    tx: DbClient,
    ctx: RequestContext,
    row: DraftRow,
    revision: number,
    change: Omit<DraftTransition, "state">,
    /** Who the version is published by: its submitter, whoever approves it. */
    publisher: { subject: string; name: string },
  ): Promise<{ moved: DraftRow; audit: AuditEntry }> {
    const current = (await this.publication.nextVersion(row.authorityId, tx)) - 1;
    if (current !== (row.baseVersion ?? 0)) {
      throw new ConflictError(`Version ${current} was published after this draft started. Start a new draft from it.`, "base-changed");
    }
    const moved = await this.move(tx, row, revision, { state: "published", ...change });
    const outcome = await this.publication.publish(tx, {
      authorityId: row.authorityId,
      cad: row.cad,
      visibilityLevel: row.visibilityLevel,
      visibilityGroups: row.visibilityGroups,
      publishedBy: publisher.subject,
      publishedByName: publisher.name,
    });
    return {
      moved,
      audit: {
        action: "authority.published",
        subject: row.authorityId,
        detail: {
          draftId: row.id,
          version: outcome.version,
          changedFields: outcome.changedFields,
          droppedVerifications: outcome.droppedClaims,
          approvedBy: ctx.caller.actor,
        },
      },
    };
  }
}
