import type { Logger } from "pino";
import type { Mailer } from "../../lib/mail/mailer.js";
import type { RequestContext } from "../../lib/request-context.js";
import { addressUnder } from "../../lib/public-address.js";
import { BaseService, type ServiceDependencies } from "../base.service.js";

/**
 * Alerts to administrators (F18): an audit event every time, a warning in the log, and an email to the configured
 * addresses when a mail server is set. An email that cannot be sent is logged and never undoes the alert's record.
 */
export class AlertService extends BaseService {
  constructor(
    deps: ServiceDependencies,
    private readonly mailer: Mailer,
    private readonly recipients: string[],
    private readonly log: Logger,
    private readonly registryUrl: string,
  ) {
    super(deps);
  }

  /** A verified namespace whose daily recheck no longer finds its DNS record. */
  async namespaceFailed(ctx: RequestContext, namespace: string, result: string): Promise<void> {
    await this.change(ctx, async () => ({ result: undefined, audit: { action: "alert.namespace-failed", subject: namespace, detail: { result } } }));
    this.log.warn({ namespace, result }, "Namespace recheck failed: publishing under it is stopped until its record is back");
    if (!this.mailer.enabled || !this.recipients.length) return;
    try {
      await this.mailer.send({
        to: this.recipients,
        subject: `Namespace ${namespace} failed its daily check`,
        text: [
          `The daily check of the namespace ${namespace} did not find its DNS record (${result}).`,
          "",
          "Its authorities stay published, but nothing new can be published under it until the record is back and the namespace is checked again.",
          "",
          `Namespaces: ${addressUnder(this.registryUrl, "namespaces").href}`,
        ].join("\n"),
      });
    } catch (error) {
      this.log.error({ err: error, namespace }, "Could not send the namespace alert email");
    }
  }
}
