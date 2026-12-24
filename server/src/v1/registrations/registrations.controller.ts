import type { RegistrationRequest } from "../../lib/contract-types.js";
import { BaseController } from "../../lib/http/base-controller.js";
import { Reply } from "../../lib/http/reply.js";
import type { RegistrationService } from "../../services/drafts/registration.service.js";

export class RegistrationsController extends BaseController<RegistrationService> {
  constructor(service: RegistrationService) {
    super(service);
  }

  /** The answer's status says the result: 200 accepted, 202 pending review, 422 rejected. */
  submit = this.action(async (ctx, input) => {
    const { status, body } = await this.service.submit(ctx, input.body as RegistrationRequest);
    return Reply.json(body, status);
  });
}
