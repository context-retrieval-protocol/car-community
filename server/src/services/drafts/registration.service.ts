import { DeclaredCad } from "../../lib/cad/declared-cad.js";
import { VisibilitySetting } from "../../lib/visibility-setting.js";
import type { RegistrationRequest, RegistrationResponse, Visibility } from "../../lib/contract-types.js";
import { ChecksFailedError, ConflictError, NotFoundError, PreconditionFailedError } from "../../lib/errors.js";
import type { RequestContext } from "../../lib/request-context.js";
import type { AuthorityRepository } from "../../repositories/authority.repository.js";
import type { DraftRepository } from "../../repositories/draft.repository.js";
import type { Publication } from "../authorities/publication.js";
import { DraftAccess } from "./draft-access.js";
import type { DraftInput, DraftService } from "./draft.service.js";
import type { ReviewService } from "./review.service.js";

/** Who can find an authority first registered through a registration request; the Register page starts the same way. */
export const DEFAULT_VISIBILITY: Visibility = { level: "signed-in" };

/** The HTTP status of each result: published at once, waiting for review, or refused by a check. */
const STATUS = { accepted: 200, "pending-review": 202, rejected: 422 } as const;

export interface RegistrationOutcome {
  status: (typeof STATUS)[keyof typeof STATUS];
  body: RegistrationResponse;
}

/**
 * The specification's registration request and response (CAR 13.9.5): a whole CAD, registered or updated in one call.
 * It is a submission like the portal's, through the same draft, the same six checks and the same review, so nothing
 * reaches the registry by a second route. An update names the version it replaces (expectedVersion) and replaces the
 * whole CAD; nothing is merged. Fields only the registry writes are ignored and the answer says so (decision 18).
 */
export class RegistrationService {
  constructor(
    private readonly authorities: AuthorityRepository,
    private readonly drafts: DraftRepository,
    private readonly draftService: DraftService,
    private readonly review: ReviewService,
    private readonly publication: Publication,
  ) {}

  async submit(ctx: RequestContext, request: RegistrationRequest): Promise<RegistrationOutcome> {
    const { cad, ignored } = DeclaredCad.declared(request.cad as unknown as Record<string, unknown>);
    // The identifier and the caller's right to its namespace come first, so nothing about another namespace is revealed.
    const content = this.draftService.content(ctx, { cad: cad as DraftInput["cad"], visibility: DEFAULT_VISIBILITY });
    const current = await this.authorities.find(content.authorityId);
    if (request.operation === "register" && current) {
      throw new ConflictError("This identifier is already registered. Send an update with the version you replace.", "already-registered");
    }
    if (request.operation === "update") {
      if (!current) throw new NotFoundError("No authority has this identifier. Send a register request.");
      if (request.expectedVersion !== String(current.currentVersion)) {
        throw new PreconditionFailedError(`The current version is ${current.currentVersion}, not ${request.expectedVersion}. Read it again and retry.`);
      }
    }

    const open = await this.drafts.findOpen(content.authorityId);
    if (open?.state === "in_review") throw new ConflictError("A change to this authority is already waiting for review.", "draft-in-review");
    const visibility = open ? VisibilitySetting.fromStored(open) : current ? VisibilitySetting.fromStored(current) : DEFAULT_VISIBILITY;
    const input: DraftInput = { cad: cad as DraftInput["cad"], visibility };
    const evidence = request.registrationEvidence ?? [];
    const { draft, etag } = open
      ? await this.draftService.save(ctx, open.id, DraftAccess.etag(open), input, evidence)
      : await this.draftService.create(ctx, input, evidence);

    const notes = ignored.length ? [`The registry writes ${ignored.join(", ")} itself, so the values sent were ignored.`] : [];
    try {
      const submitted = await this.review.submit(ctx, draft.id, etag);
      const published = submitted.draft.state === "published";
      const cadVersion = published ? String((await this.publication.nextVersion(content.authorityId)) - 1) : String(await this.publication.nextVersion(content.authorityId));
      const message = published ? "Registration published." : `Registration submitted for review as draft ${draft.id}. It is published as version ${cadVersion} once approved.`;
      return this.answer(published ? "accepted" : "pending-review", content.authorityId, cadVersion, [message, ...notes]);
    } catch (error) {
      if (!(error instanceof ChecksFailedError)) throw error;
      const cadVersion = String(await this.publication.nextVersion(content.authorityId));
      const response = this.answer("rejected", content.authorityId, cadVersion, [`The registration does not pass every check. Fix draft ${draft.id} and submit again.`, ...notes]);
      response.body.validationErrors = (error.errors ?? []).map((c) => ({ path: c.path ?? "", code: c.check, message: c.message ?? "fails this check" }));
      return response;
    }
  }


  private answer(result: keyof typeof STATUS, authorityId: string, cadVersion: string, messages: string[]): RegistrationOutcome {
    return { status: STATUS[result], body: { authorityId, result, cadVersion, recordedAt: new Date().toISOString(), message: messages.join(" ") } };
  }
}
