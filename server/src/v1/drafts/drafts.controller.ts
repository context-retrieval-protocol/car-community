import type { PageRequest } from "../../lib/contract-types.js";
import { BaseController } from "../../lib/http/base-controller.js";
import { Reply } from "../../lib/http/reply.js";
import type { DraftInput, DraftService } from "../../services/drafts/draft.service.js";
import type { DraftState } from "../../repositories/draft.repository.js";

export class DraftsController extends BaseController<DraftService> {
  constructor(service: DraftService) {
    super(service);
  }

  list = this.action((ctx, input) => this.service.list(ctx, input.query as PageRequest & { state?: DraftState }));

  create = this.action(async (ctx, input) => {
    const { draft, etag } = await this.service.create(ctx, input.body as DraftInput);
    return Reply.created(draft, `/v1/drafts/${draft.id}`, { ETag: etag });
  });

  get = this.action(async (ctx, input) => {
    const { draft, etag } = await this.service.get(ctx, String(input.params.draftId));
    return Reply.ok(draft, { ETag: etag });
  });

  save = this.action(async (ctx, input) => {
    const ifMatch = input.headers["if-match"] as string | undefined;
    const { draft, etag } = await this.service.save(ctx, String(input.params.draftId), ifMatch, input.body as DraftInput);
    return Reply.ok(draft, { ETag: etag });
  });

  delete = this.action(async (ctx, input) => {
    await this.service.delete(ctx, String(input.params.draftId));
    return Reply.noContent();
  });

  check = this.action((ctx, input) => this.service.check(ctx, String(input.params.draftId)));
}
