import { BaseRouter, type RouterDependencies } from "../../lib/http/base-router.js";
import type { DraftsController } from "./drafts.controller.js";

/** /v1/drafts: preparing a new authority or a change, and checking it. Submission and review are added with step 10. */
export class DraftsRouter extends BaseRouter {
  constructor(deps: RouterDependencies, controller: DraftsController) {
    super(deps);
    this.operation("listDrafts", controller.list)
      .operation("createDraft", controller.create)
      .operation("getDraft", controller.get)
      .operation("saveDraft", controller.save)
      .operation("deleteDraft", controller.delete)
      .operation("checkDraft", controller.check);
  }
}
