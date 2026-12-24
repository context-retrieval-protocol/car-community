import type { EndpointCheckPolicy } from "../authorities/endpoint-check.service.js";
import type { VerifierName } from "../authorities/verification.service.js";
import type { ReviewPolicy } from "../drafts/review.service.js";
import type { AccessPolicy } from "../../lib/http/access-policy.js";
import type { SettingsRepository, SettingsRow } from "../../repositories/settings.repository.js";
import { BaseService, type ServiceDependencies } from "../base.service.js";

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
}
