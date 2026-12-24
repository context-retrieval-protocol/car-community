import type { EndpointCheckPolicy } from "../authorities/endpoint-check.service.js";
import type { VerifierName } from "../authorities/verification.service.js";
import type { ReviewPolicy } from "../drafts/review.service.js";
import type { AccessPolicy } from "../../lib/http/access-policy.js";
import type { components } from "../../generated/contract.js";
import { BadRequestError, PreconditionFailedError } from "../../lib/errors.js";
import { isAllowableNetwork, parseNetwork } from "../../lib/net/address-policy.js";
import type { RequestContext } from "../../lib/request-context.js";
import type { SettingsChange, SettingsRepository, SettingsRow } from "../../repositories/settings.repository.js";
import { BaseService, type ServiceDependencies } from "../base.service.js";

export type Settings = components["schemas"]["Settings"];

/** How long an instance may answer from its copy of the settings before reading them again. */
const SETTINGS_TTL_MS = 5_000;

/**
 * The registry's settings. Reads are served from a copy kept for a few seconds, so every request need not read the
 * database; a change made on one instance reaches the others within that time.
 */
export class SettingsService extends BaseService implements AccessPolicy, ReviewPolicy, VerifierName, EndpointCheckPolicy {
  private copy: { row: SettingsRow; until: number } | undefined;

  constructor(
    deps: ServiceDependencies,
    private readonly settings: SettingsRepository,
    private readonly now: () => number = Date.now,
  ) {
    super(deps);
  }

  async current(): Promise<SettingsRow> {
    if (!this.copy || this.copy.until <= this.now()) {
      this.copy = { row: await this.settings.get(), until: this.now() + SETTINGS_TTL_MS };
    }
    return this.copy.row;
  }

  /** EndpointCheckPolicy: the hourly endpoint checks run while the setting is on (the default). */
  async endpointChecksEnabled(): Promise<boolean> {
    return (await this.current()).endpointChecks;
  }

  /** VerifierName: verifications are recorded under this registry's name. */
  async verifierName(): Promise<string> {
    return (await this.current()).name;
  }

  /** ReviewPolicy: submissions wait for a reviewer while the review setting is on (the default). */
  async reviewRequired(): Promise<boolean> {
    return (await this.current()).reviewRequired;
  }

  /** AccessPolicy: anonymous callers may discover only while the anonymous-discovery setting is on. */
  async anonymousDiscoveryAllowed(): Promise<boolean> {
    return (await this.current()).anonymousDiscovery;
  }

  /** NetworkPolicy: the private networks endpoint checks may reach (N6). */
  async allowedPrivateNetworks(): Promise<string[]> {
    return (await this.current()).allowedPrivateNetworks;
  }

  /** The settings as an administrator reads them, with the ETag a change must name. */
  async read(): Promise<{ settings: Settings; etag: string }> {
    const row = await this.settings.get();
    return { settings: SettingsService.entry(row), etag: SettingsService.etag(row) };
  }

  /**
   * Changes the settings (F26), if nobody changed them since the ETag read (412 otherwise). Settings not sent keep their
   * value. Each private network must lie inside the ranges an administrator may allow (decision 23).
   */
  async update(ctx: RequestContext, ifMatch: string | undefined, input: Settings): Promise<{ settings: Settings; etag: string }> {
    const match = /^(?:W\/)?"(\d+)"$/.exec(ifMatch?.trim() ?? "");
    if (!match) throw new BadRequestError("Send If-Match with the ETag of the settings you read.", undefined, "if-match-required");
    const current = await this.settings.get();
    const networks = input.allowedPrivateNetworks ?? current.allowedPrivateNetworks;
    const refused = networks.filter((n) => {
      const network = parseNetwork(n);
      return !network || !isAllowableNetwork(network);
    });
    if (refused.length) {
      throw new BadRequestError(
        `Endpoint checks may be allowed only into private networks (10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 100.64.0.0/10, fc00::/7), written as CIDR: ${refused.join(", ")}.`,
        refused.map(() => ({ check: "schema" as const, passed: false, path: "/body/allowedPrivateNetworks", message: "must be a private network in CIDR form" })),
        "network-not-allowed",
      );
    }
    const change: SettingsChange = {
      name: input.name.trim(),
      operator: input.operator.trim(),
      contact: input.contact.trim(),
      reviewRequired: input.reviewRequired,
      anonymousDiscovery: input.anonymousDiscovery,
      endpointChecks: input.endpointChecks,
      auditRetentionYears: input.auditRetentionYears ?? current.auditRetentionYears,
      allowedPrivateNetworks: [...new Set(networks.map((n) => n.trim()))],
    };
    const changed = (Object.keys(change) as (keyof SettingsChange)[]).filter((k) => JSON.stringify(change[k]) !== JSON.stringify(current[k]));
    await this.change(ctx, async (tx) => {
      if (!(await this.settings.in(tx).update(new Date(Number(match[1])), change, ctx.caller.actor))) throw new PreconditionFailedError();
      return { result: undefined, audit: changed.length ? { action: "settings.changed", subject: "settings", detail: { changed } } : undefined };
    });
    // This instance uses the new settings at once; others within a few seconds.
    this.copy = undefined;
    return this.read();
  }

  private static etag(row: Pick<SettingsRow, "updatedAt">): string {
    return `"${row.updatedAt.getTime()}"`;
  }

  private static entry(row: SettingsRow): Settings {
    const { updatedAt: _at, ...settings } = row;
    return settings;
  }
}
