import { BaseRepository } from "./base.repository.js";

export interface SettingsRow {
  name: string;
  operator: string;
  contact: string;
  reviewRequired: boolean;
  anonymousDiscovery: boolean;
  endpointChecks: boolean;
  updatedAt: Date;
}

/** The one settings row (created by the first migration). */
export class SettingsRepository extends BaseRepository {
  async get(): Promise<SettingsRow> {
    return this.client.settings.findUniqueOrThrow({
      where: { id: 1 },
      select: { name: true, operator: true, contact: true, reviewRequired: true, anonymousDiscovery: true, endpointChecks: true, updatedAt: true },
    });
  }
}
