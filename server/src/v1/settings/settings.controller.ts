import { BaseController } from "../../lib/http/base-controller.js";
import { Reply } from "../../lib/http/reply.js";
import type { Settings, SettingsService } from "../../services/settings/settings.service.js";

export class SettingsController extends BaseController<SettingsService> {
  constructor(service: SettingsService) {
    super(service);
  }

  get = this.action(async () => {
    const { settings, etag } = await this.service.read();
    return Reply.ok(settings, { ETag: etag });
  });

  put = this.action(async (ctx, input) => {
    const { settings, etag } = await this.service.update(ctx, input.headers["if-match"] as string | undefined, input.body as Settings);
    return Reply.ok(settings, { ETag: etag });
  });
}
