import { cadChanges } from "../../lib/cad-diff.js";
import { VisibilitySetting } from "../../lib/visibility-setting.js";
import type { components } from "../../generated/contract.js";
import type { AuthorityRepository } from "../../repositories/authority.repository.js";
import type { DraftRow } from "../../repositories/draft.repository.js";

export type Draft = components["schemas"]["Draft"];

/** A draft as the API returns it, with what it changes against the published version it started from (F14). */
export class DraftPresenter {
  constructor(private readonly authorities: AuthorityRepository) {}

  async entry(row: DraftRow): Promise<Draft> {
    const draft: Draft = {
      id: row.id,
      state: row.state,
      authorityId: row.authorityId,
      cad: row.cad as Draft["cad"],
      visibility: VisibilitySetting.fromStored(row),
      checks: row.checks,
      createdBy: row.createdBy,
      updatedAt: row.updatedAt.toISOString(),
    };
    if (row.baseVersion !== null) {
      draft.baseVersion = String(row.baseVersion);
      const base = await this.authorities.find(row.authorityId, row.baseVersion);
      if (base) draft.changes = cadChanges(base.cad, row.cad);
    }
    if (row.reviewNote) draft.reviewNote = row.reviewNote;
    if (row.registrationEvidence.length) draft.registrationEvidence = row.registrationEvidence;
    if (row.submittedBy) draft.submittedBy = row.submittedBy;
    if (row.submittedByName) draft.submittedByName = row.submittedByName;
    if (row.submittedAt) draft.submittedAt = row.submittedAt.toISOString();
    return draft;
  }
}
