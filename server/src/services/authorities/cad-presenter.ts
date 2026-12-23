import { REGISTRY_EXTENSIONS } from "../../lib/cad/declared-cad.js";
import type {
  AuthorityStatus,
  Cad,
  CadVerification,
  DiscoveryResult,
  EndpointCheck,
  McpEndpoint,
  Verification,
  Visibility as VisibilitySetting,
  VersionEntry,
} from "../../lib/contract-types.js";
import type { AuthorityRow, EndpointCheckRow, VerificationRow, VersionRow } from "../../repositories/authority.repository.js";

/** Where an answer came from (CAR 13.9): the registry it was obtained from, and when. */
export interface Provenance {
  sourceRegistry: string;
  retrievedAt: string;
}

/**
 * Turns stored rows into the specification's shapes. The stored CAD holds what the publisher declared; the fields
 * only the registry writes (version, status, verification, createdAt, updatedAt and the car:replacedBy and
 * car:plannedWithdrawal extensions) are added here, from the registry's own records, so a publisher can never set
 * them and registry claims never mix with declared ones (CAR 13.10).
 */
export class CadPresenter {
  /** This registry's identifier: its public address. */
  readonly registryId: string;

  constructor(publicUrl: string) {
    this.registryId = publicUrl.replace(/\/$/, "");
  }

  cad(row: AuthorityRow, verifications: VerificationRow[]): Cad {
    const declared = row.cad as Omit<Cad, "version" | "status">;
    const extensions = { ...declared.extensions, ...this.statusExtensions(row) };
    const cad: Cad = {
      ...declared,
      version: String(row.version),
      status: this.status(row),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      verification: this.verification(verifications),
    };
    if (Object.keys(extensions).length) cad.extensions = extensions;
    return cad;
  }

  /** One discovery result: always the complete CAD, since the specification's result schema requires it. */
  result(row: AuthorityRow, verifications: VerificationRow[], at: Date): DiscoveryResult {
    return { authorityId: row.authorityId, representation: "complete", cad: this.cad(row, verifications), ...this.provenance(row, at) };
  }

  /**
   * The endpoints a client may connect to. A withdrawn authority has none: its CAD still lists what it declared (the
   * schema requires at least one), but endpoint retrieval no longer offers them (CAR 14.5).
   */
  endpoints(row: AuthorityRow, endpointIds?: string[]): McpEndpoint[] {
    if (row.registration === "withdrawn") return [];
    const all = (row.cad.mcpEndpoints as McpEndpoint[] | undefined) ?? [];
    return endpointIds?.length ? all.filter((e) => endpointIds.includes(e.endpointId)) : all;
  }

  /** An aggregated record names the registry it came from; everything else came from this one. */
  provenance(row: AuthorityRow, at: Date): Provenance {
    if (row.originType === "aggregated") {
      return { sourceRegistry: row.originRegistry, retrievedAt: (row.originRetrievedAt ?? at).toISOString() };
    }
    return { sourceRegistry: this.registryId, retrievedAt: at.toISOString() };
  }

  /**
   * The registry's verification, separate from what the publisher declared (CAR 15.1): verified while at least one
   * recorded claim is in force, with every such claim listed.
   */
  verification(rows: VerificationRow[]): CadVerification {
    if (!rows.length) return { state: "not-verified" };
    const verifiers = [...new Set(rows.map((r) => r.verifiedBy))];
    const expiries = rows.map((r) => r.expiresAt).filter((d): d is Date => d !== null);
    const out: CadVerification = {
      state: "verified",
      verifiedClaims: [...new Set(rows.map((r) => r.claim))],
      verifiedAt: new Date(Math.max(...rows.map((r) => r.verifiedAt.getTime()))).toISOString(),
    };
    if (verifiers.length === 1) out.verifierId = verifiers[0] as string;
    // Every claim lasts at least until the earliest expiry among them.
    if (expiries.length === rows.length) out.expiresAt = new Date(Math.min(...expiries.map((d) => d.getTime()))).toISOString();
    return out;
  }

  /** The verification records behind the summary, with their basis (REST only). */
  verificationRecords(rows: VerificationRow[]): Verification[] {
    return rows.map((row) => {
      const out: Verification = {
        id: row.id,
        claim: row.claim as Verification["claim"],
        basis: row.basis,
        verifiedBy: row.verifiedBy,
        verifiedAt: row.verifiedAt.toISOString(),
        cadVersion: String(row.cadVersion),
      };
      if (row.expiresAt) out.expiresAt = row.expiresAt.toISOString();
      return out;
    });
  }

  visibility(row: AuthorityRow): VisibilitySetting {
    if (row.visibilityLevel === "groups") return { level: "groups", groups: row.visibilityGroups };
    return { level: row.visibilityLevel === "signed_in" ? "signed-in" : "public" };
  }

  versionEntry(row: VersionRow): VersionEntry {
    return {
      version: String(row.version),
      publishedAt: row.publishedAt.toISOString(),
      publishedBy: row.publishedBy,
      changedFields: row.changedFields,
    };
  }

  check(row: EndpointCheckRow): EndpointCheck {
    const out: EndpointCheck = {
      endpointId: row.endpointId,
      result: row.result === "version_mismatch" ? "version-mismatch" : row.result,
      checkedAt: row.checkedAt.toISOString(),
    };
    if (row.detail) out.detail = row.detail;
    return out;
  }

  private status(row: AuthorityRow): AuthorityStatus {
    const status: AuthorityStatus = { registration: row.registration, operation: row.operation };
    if (row.statusReason) status.statusDescription = row.statusReason;
    return status;
  }

  private statusExtensions(row: AuthorityRow): Record<string, string> {
    const out: Record<string, string> = {};
    if (row.replacedBy) out[REGISTRY_EXTENSIONS.replacedBy] = row.replacedBy;
    if (row.plannedWithdrawal) out[REGISTRY_EXTENSIONS.plannedWithdrawal] = row.plannedWithdrawal.toISOString().slice(0, 10);
    return out;
  }
}
