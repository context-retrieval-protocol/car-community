import type { AuthoritySearch, PageRequest, Status } from "../../lib/contract-types.js";
import { BaseController } from "../../lib/http/base-controller.js";
import { Reply } from "../../lib/http/reply.js";
import { AuthorityService } from "../../services/authorities/authority.service.js";
import type { StatusService } from "../../services/authorities/status.service.js";

export class AuthoritiesController extends BaseController<AuthorityService> {
  constructor(
    service: AuthorityService,
    private readonly status: StatusService,
  ) {
    super(service);
  }

  list = this.action((ctx, input) => this.service.list(ctx, AuthorityService.fromRest(input.query as AuthoritySearch)));

  get = this.action(async (ctx, input) => {
    const { description, etag } = await this.service.get(ctx, String(input.params.authorityId), input.query.version as string | undefined);
    return Reply.ok(description, { ETag: etag });
  });

  endpoints = this.action((ctx, input) =>
    this.service.endpoints(ctx, String(input.params.authorityId), input.query.endpointId as string[] | undefined),
  );

  versions = this.action((ctx, input) => this.service.versions(ctx, String(input.params.authorityId), input.query as PageRequest));

  versionChanges = this.action((ctx, input) => this.service.versionChanges(ctx, String(input.params.authorityId), String(input.params.version)));

  setStatus = this.action(async (ctx, input) => {
    const { cad, etag } = await this.status.set(ctx, String(input.params.authorityId), input.headers["if-match"] as string | undefined, input.body as Status);
    return Reply.ok(cad, { ETag: etag });
  });
}
