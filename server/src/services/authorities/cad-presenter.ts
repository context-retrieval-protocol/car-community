import type {
  AuthoritySummary,
  Cad,
  EndpointCheck,
  EndpointList,
  McpEndpoint,
  Origin,
  Status,
  Verification,
  VersionEntry,
} from "../../lib/contract-types.js";
import type { AuthorityRow, EndpointCheckRow, VerificationRow, VersionRow } from "../../repositories/authority.repository.js";
import { Visibility, type VisibilityScope } from "../visibility.js";

/**
 * Turns stored rows into the contract's shapes. The stored CAD holds what the publisher wrote; the fields only the
 * registry writes (version, status, verification, origin, lastUpdated) are added here, from the registry's own
 * records, so a publisher can never set them.
 */
export class CadPresenter {
  constructor(private readonly publicUrl: string) {}

  cad(row: AuthorityRow, verifications: VerificationRow[], scope: VisibilityScope): Cad {
    const cad = {
      ...(row.cad as Omit<Cad, "version" | "status" | "lastUpdated" | "verification" | "origin">),
      // Withdrawal removes the endpoints; the record and its history stay.
      mcpEndpoints: this.endpoints(row),
      version: String(row.version),
      status: this.status(row),
      lastUpdated: row.updatedAt.toISOString(),
      verification: verifications.map((v) => this.verification(v)),
      origin: this.origin(row),
    } as Cad;
    if (Visibility.seesSettings(scope, row)) {
      cad.visibility = row.visibilityLevel === "groups"
        ? { level: "groups", groups: row.visibilityGroups }
        : { level: row.visibilityLevel === "signed_in" ? "signed-in" : "public" };
    }
    return cad;
  }

  summary(row: AuthorityRow, verifications: VerificationRow[]): AuthoritySummary {
    const cad = row.cad as Pick<Cad, "name" | "description" | "domains" | "scope" | "semanticModel">;
    const summary: AuthoritySummary = {
      authorityId: row.authorityId,
      name: cad.name,
      description: cad.description,
      domains: cad.domains,
      scope: cad.scope,
      version: String(row.version),
      status: this.status(row),
      semanticModel: cad.semanticModel,
      verifiedClaims: [...new Set(verifications.map((v) => v.claim))],
      origin: this.origin(row),
      cadRef: this.cadRef(row.authorityId),
    };
    if (row.matchedOn.length) summary.matchedOn = row.matchedOn;
    return summary;
  }

  endpointList(row: AuthorityRow, checks: EndpointCheckRow[]): EndpointList {
    const endpoints = this.endpoints(row);
    const known = new Set(endpoints.map((e) => e.id));
    return {
      authorityId: row.authorityId,
      cadVersion: String(row.version),
      status: this.status(row),
      endpoints,
      // Only checks of endpoints the current version still has.
      checks: checks.filter((c) => known.has(c.endpointId)).map((c) => this.check(c)),
    };
  }

  versionEntry(row: VersionRow): VersionEntry {
    return {
      version: String(row.version),
      publishedAt: row.publishedAt.toISOString(),
      publishedBy: row.publishedBy,
      changedFields: row.changedFields,
    };
  }

  /** Where the full CAD is read: the REST address of the authority. */
  cadRef(authorityId: string): string {
    return `${this.publicUrl.replace(/\/$/, "")}/v1/authorities/${encodeURIComponent(authorityId)}`;
  }

  private endpoints(row: AuthorityRow): McpEndpoint[] {
    return row.registration === "withdrawn" ? [] : ((row.cad.mcpEndpoints as McpEndpoint[] | undefined) ?? []);
  }

  private status(row: AuthorityRow): Status {
    const status: Status = { registration: row.registration, operation: row.operation };
    if (row.statusReason) status.reason = row.statusReason;
    if (row.replacedBy) status.replacedBy = row.replacedBy;
    if (row.plannedWithdrawal) status.plannedWithdrawal = row.plannedWithdrawal.toISOString().slice(0, 10);
    return status;
  }

  private origin(row: AuthorityRow): Origin {
    const origin: Origin = { type: row.originType, registry: row.originRegistry };
    if (row.originRetrievedAt) origin.retrievedAt = row.originRetrievedAt.toISOString();
    return origin;
  }

  private verification(row: VerificationRow): Verification {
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
  }

  private check(row: EndpointCheckRow): EndpointCheck {
    const out: EndpointCheck = {
      endpointId: row.endpointId,
      result: row.result === "version_mismatch" ? "version-mismatch" : row.result,
      checkedAt: row.checkedAt.toISOString(),
    };
    if (row.detail) out.detail = row.detail;
    return out;
  }
}
