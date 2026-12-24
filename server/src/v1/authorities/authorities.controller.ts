import type { AuthoritySearch, PageRequest, Status } from "../../lib/contract-types.js";
import { BaseController } from "../../lib/http/base-controller.js";
import { Reply } from "../../lib/http/reply.js";
import { AuthorityService } from "../../services/authorities/authority.service.js";
import type { StatusService } from "../../services/authorities/status.service.js";
import type { VerificationInput, VerificationService } from "../../services/authorities/verification.service.js";
import type { EndpointCheckService } from "../../services/authorities/endpoint-check.service.js";

export class AuthoritiesController extends BaseController<AuthorityService> {
  constructor(
    service: AuthorityService,
    private readonly status: StatusService,
    private readonly verifications: VerificationService,
    private readonly endpointChecks: EndpointCheckService,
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

  recordVerification = this.action(async (ctx, input) => {
    const authorityId = String(input.params.authorityId);
    const verification = await this.verifications.record(ctx, authorityId, input.body as VerificationInput);
    return Reply.created(verification, `/v1/authorities/${encodeURIComponent(authorityId)}/verifications/${verification.id}`);
  });

  revokeVerification = this.action(async (ctx, input) => {
    await this.verifications.revoke(ctx, String(input.params.authorityId), String(input.params.verificationId));
    return Reply.noContent();
  });

  checkEndpoints = this.action((ctx, input) => {
    const endpointIds = input.query.endpointId as string[] | undefined;
    return this.endpointChecks.checkNow(ctx, String(input.params.authorityId), endpointIds);
  });
}
