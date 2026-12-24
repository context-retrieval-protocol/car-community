import type { Verification } from "../../lib/contract-types.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../lib/errors.js";
import type { RequestContext } from "../../lib/request-context.js";
import type { AuthorityRepository, AuthorityWriter } from "../../repositories/authority.repository.js";
import { BaseService, type ServiceDependencies } from "../base.service.js";
import type { CadPresenter } from "./cad-presenter.js";

export type VerificationInput = { claim: Verification["claim"]; basis: string; expiresAt?: string };

/** The name a verification is recorded under: this registry's, from its settings. */
export interface VerifierName {
  verifierName(): Promise<string>;
}

/**
 * Verifications (F19, CAR 15.2): a reviewer records that one claim of an authority was checked, with its basis and an
 * optional expiry, against the current version. Recording a claim again replaces the earlier record. A verification can
 * be revoked, expires on its date, and is dropped when a new version changes what the claim is about (claim-fields.ts).
 * It says nothing about the quality of the authority's information, only that the one claim was checked.
 */
export class VerificationService extends BaseService {
  constructor(
    deps: ServiceDependencies,
    private readonly authorities: AuthorityRepository,
    private readonly writer: AuthorityWriter,
    private readonly presenter: CadPresenter,
    private readonly verifier: VerifierName,
    private readonly now: () => Date = () => new Date(),
  ) {
    super(deps);
  }

  async record(ctx: RequestContext, authorityId: string, input: VerificationInput): Promise<Verification> {
    const row = this.visibleOrNotFound(ctx, await this.authorities.find(authorityId));
    if (row.registration === "withdrawn") throw new ConflictError("A withdrawn authority is not verified.", "withdrawn");
    const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
    if (expiresAt && expiresAt <= this.now()) throw new BadRequestError("A verification cannot expire in the past.", undefined, "expiry-past");
    const verifiedBy = await this.verifier.verifierName();
    const recorded = await this.change(ctx, async (tx) => {
      const created = await this.writer.in(tx).recordVerification(row.ref, {
        claim: input.claim,
        basis: input.basis.trim(),
        verifiedBy,
        expiresAt,
        cadVersion: row.currentVersion,
        recordedBy: ctx.caller.actor,
      });
      return {
        result: created,
        audit: { action: "verification.recorded", subject: authorityId, detail: { verificationId: created.id, claim: input.claim, cadVersion: row.currentVersion } },
      };
    });
    return this.presenter.verificationRecords([recorded])[0] as Verification;
  }

  async revoke(ctx: RequestContext, authorityId: string, verificationId: string): Promise<void> {
    const row = this.visibleOrNotFound(ctx, await this.authorities.find(authorityId));
    await this.change(ctx, async (tx) => {
      if (!(await this.writer.in(tx).revokeVerification(row.ref, verificationId, ctx.caller.actor))) {
        throw new NotFoundError("No verification in force has this id on this authority.");
      }
      return { result: undefined, audit: { action: "verification.revoked", subject: authorityId, detail: { verificationId } } };
    });
  }
}
