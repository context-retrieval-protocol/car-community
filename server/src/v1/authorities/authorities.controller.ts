import type { AuthoritySearch, PageRequest } from "../../lib/contract-types.js";
import { BaseController } from "../../lib/http/base-controller.js";
import { Reply } from "../../lib/http/reply.js";
import type { AuthorityService } from "../../services/authorities/authority.service.js";

export class AuthoritiesController extends BaseController<AuthorityService> {
  constructor(service: AuthorityService) {
    super(service);
  }

  list = this.action((ctx, input) => this.service.list(ctx, input.query as AuthoritySearch));

  get = this.action(async (ctx, input) => {
    const { cad, etag } = await this.service.get(ctx, String(input.params.authorityId), input.query.version as string | undefined);
    return Reply.ok(cad, { ETag: etag });
  });

  endpoints = this.action((ctx, input) => this.service.endpoints(ctx, String(input.params.authorityId)));

  versions = this.action((ctx, input) => this.service.versions(ctx, String(input.params.authorityId), input.query as PageRequest));
}
