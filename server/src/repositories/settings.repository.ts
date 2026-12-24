import { BaseRepository } from "./base.repository.js";

export interface SettingsRow {
  name: string;
  operator: string;
  contact: string;
  reviewRequired: boolean;
  anonymousDiscovery: boolean;
  endpointChecks: boolean;
  auditRetentionYears: number;
  allowedPrivateNetworks: string[];
  updatedAt: Date;
}

export type SettingsChange = Omit<SettingsRow, "updatedAt">;

const SELECT = {
  name: true,
  operator: true,
  contact: true,
  reviewRequired: true,
  anonymousDiscovery: true,
  endpointChecks: true,
  auditRetentionYears: true,
  allowedPrivateNetworks: true,
  updatedAt: true,
} as const;

/** The one settings row (created by the first migration). */
export class SettingsRepository extends BaseRepository {
  async get(): Promise<SettingsRow> {
    return this.client.settings.findUniqueOrThrow({ where: { id: 1 }, select: SELECT });
  }

  /** Changes the settings if they have not changed since they were read (their last change time); false otherwise. */
  async update(readAt: Date, change: SettingsChange, updatedBy: string): Promise<boolean> {
    const result = await this.client.settings.updateMany({ where: { id: 1, updatedAt: readAt }, data: { ...change, updatedBy } });
    return result.count === 1;
  }
}
