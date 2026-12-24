import type { PageRequest } from "../../lib/contract-types.js";
import { BaseController } from "../../lib/http/base-controller.js";
import { Reply } from "../../lib/http/reply.js";
import type { DraftInput, DraftService } from "../../services/drafts/draft.service.js";
import type { DraftState } from "../../repositories/draft.repository.js";
import type { ReviewService } from "../../services/drafts/review.service.js";
import type { components } from "../../generated/contract.js";

type ReviewNote = components["schemas"]["ReviewNote"];
type ReturnNote = components["schemas"]["ReturnNote"];

export class DraftsController extends BaseController<DraftService> {
  constructor(
    service: DraftService,
    private readonly review: ReviewService,
  ) {
    super(service);
  }

  list = this.action((ctx, input) => this.service.list(ctx, input.query as PageRequest & { state?: DraftState; authorityId?: string }));

  create = this.action(async (ctx, input) => {
    const { draft, etag } = await this.service.create(ctx, input.body as DraftInput);
    return Reply.created(draft, `/v1/drafts/${draft.id}`, { ETag: etag });
  });

  get = this.action(async (ctx, input) => {
    const { draft, etag } = await this.service.get(ctx, String(input.params.draftId));
    return Reply.ok(draft, { ETag: etag });
  });

  save = this.action(async (ctx, input) => {
    const { draft, etag } = await this.service.save(ctx, String(input.params.draftId), DraftsController.ifMatch(input.headers), input.body as DraftInput);
    return Reply.ok(draft, { ETag: etag });
  });

  delete = this.action(async (ctx, input) => {
    await this.service.delete(ctx, String(input.params.draftId));
    return Reply.noContent();
  });

  check = this.action((ctx, input) => this.service.check(ctx, String(input.params.draftId)));

  submit = this.action(async (ctx, input) => {
    const { draft, etag } = await this.review.submit(ctx, String(input.params.draftId), DraftsController.ifMatch(input.headers));
    return Reply.ok(draft, { ETag: etag });
  });

  approve = this.action((ctx, input) =>
    this.review.approve(ctx, String(input.params.draftId), DraftsController.ifMatch(input.headers), (input.body as ReviewNote | undefined)?.note),
  );

  return = this.action(async (ctx, input) => {
    const { draft, etag } = await this.review.return(ctx, String(input.params.draftId), DraftsController.ifMatch(input.headers), (input.body as ReturnNote).note);
    return Reply.ok(draft, { ETag: etag });
  });

  private static ifMatch(headers: Record<string, unknown>): string | undefined {
    return headers["if-match"] as string | undefined;
  }
}
