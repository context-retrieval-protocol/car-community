import type { NamespaceInput, PageRequest } from "../../lib/contract-types.js";
import { BaseController } from "../../lib/http/base-controller.js";
import { Reply } from "../../lib/http/reply.js";
import type { NamespaceService } from "../../services/namespaces/namespace.service.js";

export class NamespacesController extends BaseController<NamespaceService> {
  constructor(service: NamespaceService) {
    super(service);
  }

  list = this.action((ctx, input) => this.service.list(ctx, input.query as PageRequest));

  add = this.action(async (ctx, input) => Reply.created(await this.service.add(ctx, input.body as NamespaceInput)));

  check = this.action((ctx, input) => this.service.check(ctx, String(input.params.namespace)));
}
