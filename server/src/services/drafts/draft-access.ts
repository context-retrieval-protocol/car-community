import { BadRequestError, NotFoundError } from "../../lib/errors.js";
import type { RequestContext } from "../../lib/request-context.js";
import { type DraftRow, type DraftState, namespaceOf } from "../../repositories/draft.repository.js";

/** States in which the publisher may still change or discard a draft. */
export const EDITABLE: DraftState[] = ["draft", "returned"];

/** Who may work on a draft, and its ETag: rules shared by drafts, review and registration requests. */
export const DraftAccess = {
  /** The draft, if the caller may work on it; one it may not see is not found (F17). Reviewers see every draft. */
  visible(ctx: RequestContext, row: DraftRow | undefined): DraftRow {
    const namespace = row ? namespaceOf(row.authorityId) : "";
    if (!row || !(ctx.caller.mayReviewUnder(namespace) || ctx.caller.mayPublishUnder(namespace))) {
      throw new NotFoundError("No draft has this id.");
    }
    return row;
  },

  /** Changes on every save and every step in review. */
  etag(row: Pick<DraftRow, "revision">): string {
    return `"${row.revision}"`;
  },

  /** The revision an If-Match header names; 400 without one, since every change to a draft is conditional. */
  revisionOf(ifMatch: string | undefined): number {
    const match = /^(?:W\/)?"(\d+)"$/.exec(ifMatch?.trim() ?? "");
    if (!match) throw new BadRequestError("Send If-Match with the ETag of the draft you read.", undefined, "if-match-required");
    return Number(match[1]);
  },
};
