import type { PageRequest, RoleAssignmentInput } from "../../lib/contract-types.js";
import { BaseController } from "../../lib/http/base-controller.js";
import { Reply } from "../../lib/http/reply.js";
import type { AccessService } from "../../services/access/access.service.js";

export class RoleAssignmentsController extends BaseController<AccessService> {
  constructor(service: AccessService) {
    super(service);
  }

  list = this.action((ctx, input) => this.service.list(ctx, input.query as PageRequest));

  assign = this.action(async (ctx, input) => Reply.created(await this.service.assign(ctx, input.body as RoleAssignmentInput)));

  remove = this.action(async (ctx, input) => {
    await this.service.remove(ctx, String(input.params.assignmentId));
    return Reply.noContent();
  });
}
