import { BaseController } from "../../lib/http/base-controller.js";
import { Reply } from "../../lib/http/reply.js";
import type { AuditQuery, AuditService } from "../../services/audit/audit.service.js";

export class AuditController extends BaseController<AuditService> {
  constructor(service: AuditService) {
    super(service);
  }

  /** JSON by default; Accept: text/csv exports every match. */
  list = this.action(async (ctx, input, req) => {
    const query = input.query as unknown as AuditQuery;
    if (req.accepts(["application/json", "text/csv"]) === "text/csv") {
      const csv = await this.service.csv(ctx, query);
      return Reply.text(csv, "text/csv; charset=utf-8", { "Content-Disposition": 'attachment; filename="audit-log.csv"' });
    }
    return this.service.list(ctx, query);
  });
}
