import type { components } from "@/generated/contract";
import { type RegistryClient, unwrap, unwrapEmpty, unwrapWithEtag } from "./registry-client";

type Schemas = components["schemas"];
/** A Context Authority Description: the CAR specification's CAD schema. */
export type Cad = Schemas["CarCad"];
/** One discovery result: the complete CAD and where it came from. */
export type AuthorityResult = Schemas["AuthorityPage"]["results"][number];
/** One authority as getAuthority returns it: the CAD, its provenance and the registry's verification records. */
export type AuthorityDescription = Schemas["AuthorityDescription"];
export type DomainEntry = Schemas["DomainEntry"];
export type DomainPage = Schemas["DomainPage"];
export type EndpointList = Schemas["EndpointList"];
export type McpEndpoint = Schemas["McpEndpoint"];
export type EndpointCheck = Schemas["EndpointCheck"];
export type VersionEntry = Schemas["VersionEntry"];
export type VersionPage = Schemas["VersionPage"];
export type Verification = Schemas["Verification"];
export type AuthorityStatus = Cad["status"];
export type RegistrationStatus = AuthorityStatus["registration"];
export type OperationStatus = AuthorityStatus["operation"];
export type VerificationClaim = Verification["claim"];
export type CapabilityDeclaration = Cad["capabilities"][number];
export type Visibility = Schemas["Visibility"];

/** One entry of the publisher's car:definitionIndex extension, a summary to help search. */
export interface DefinitionSummary {
  id: string;
  kind: "resource-type" | "relationship-type" | "capability";
  name: string;
  version: string;
  lifecycle: string;
}

/** The publisher's definition index, if the CAD carries one. */
export function definitionIndex(cad: Cad): DefinitionSummary[] {
  const index = cad.extensions?.["car:definitionIndex"];
  return Array.isArray(index) ? (index as DefinitionSummary[]) : [];
}

/** The replacement the registry publishes for a deprecated or withdrawn authority. */
export function replacedBy(cad: Cad): string | undefined {
  const value = cad.extensions?.["car:replacedBy"];
  return typeof value === "string" ? value : undefined;
}
export type RegistryInfo = Schemas["RegistryInfo"];
export type Namespace = Schemas["Namespace"];
export type NamespacePage = Schemas["NamespacePage"];
export type Draft = Schemas["Draft"];
export type DraftInput = Schemas["DraftInput"];
export type DraftState = Draft["state"];
export type CheckReport = Schemas["CheckReport"];
export type StatusInput = Schemas["Status"];
export type VerificationInput = Schemas["VerificationInput"];
export type AuditEvent = Schemas["AuditEvent"];
export type Settings = Schemas["Settings"];
export type InformationDomain = Schemas["InformationDomain"];

/** What the Audit log page searches by. */
export interface AuditFilters {
  q?: string;
  group?: "published" | "verified" | "access";
  /** Only events at or after this time. */
  from?: string;
}
export type Change = Schemas["Change"];
export type VersionChanges = Schemas["VersionChanges"];
export type CheckResult = Schemas["CheckResult"];
/** A draft as read or saved, with the ETag to send when it is saved next. */
export interface DraftWithEtag {
  draft: Draft;
  etag: string;
}
export type RoleAssignment = Schemas["RoleAssignment"];
export type RoleAssignmentInput = Schemas["RoleAssignmentInput"];
export type RoleAssignmentPage = Schemas["RoleAssignmentPage"];

/** The completeness flag, total and cursor every list page carries. */
export interface Page<T> {
  items: T[];
  completeness: "complete" | "partial";
  nextCursor?: string;
  total?: number;
  /** What the registry warns about the results, such as two authorities claiming one domain. */
  warnings?: string[];
}

export interface AuthorityFilters {
  q?: string;
  domain?: string;
  /** Unset means the registry's default: active and deprecated. */
  registration?: RegistrationStatus;
}

/** Every registration state, for lists that show withdrawn and pending authorities too. */
export const ALL_REGISTRATIONS: RegistrationStatus[] = ["pending", "active", "suspended", "deprecated", "withdrawn"];

/** Items per request; the contract allows up to 100 (200 for authorities). */
export const PAGE_SIZE = 50;

/** The registry's operations, one method per contract operation. Pages and hooks never call the client directly. */
export class RegistryService {
  constructor(private readonly client: RegistryClient) {}

  /** Discovery in the portal's page form: the specification's hasMore becomes completeness. */
  async listAuthorities(filters: AuthorityFilters, cursor?: string): Promise<Page<AuthorityResult>> {
    const query = {
      sort: "name" as const,
      limit: PAGE_SIZE,
      ...(filters.q ? { q: filters.q } : {}),
      ...(filters.domain ? { domain: [filters.domain] } : {}),
      ...(filters.registration ? { registration: [filters.registration] } : {}),
      ...(cursor ? { cursor } : {}),
    };
    const page = await unwrap(this.client.GET("/v1/authorities", { params: { query } }));
    return {
      items: page.results,
      completeness: page.page.hasMore ? "partial" : "complete",
      ...(page.page.nextCursor ? { nextCursor: page.page.nextCursor } : {}),
      ...(page.total === undefined ? {} : { total: page.total }),
      ...(page.warnings?.length ? { warnings: page.warnings } : {}),
    };
  }

  getAuthority(authorityId: string): Promise<AuthorityDescription> {
    return unwrap(this.client.GET("/v1/authorities/{authorityId}", { params: { path: { authorityId } } }));
  }

  /** The authority with the ETag a status change must name. */
  getAuthorityForChange(authorityId: string): Promise<{ description: AuthorityDescription; etag: string }> {
    return unwrapWithEtag(this.client.GET("/v1/authorities/{authorityId}", { params: { path: { authorityId } } })).then(({ data, etag }) => ({ description: data, etag }));
  }

  /** Changes registration status or availability; the answer is the CAD with its new status. */
  setStatus(authorityId: string, etag: string, input: StatusInput): Promise<Cad> {
    return unwrap(this.client.PUT("/v1/authorities/{authorityId}/status", { params: { path: { authorityId }, header: { "If-Match": etag } }, body: input }));
  }

  /** Checks the endpoints now, all or those named; the answer is the endpoints with their newest checks. */
  checkEndpoints(authorityId: string, endpointIds?: string[]): Promise<EndpointList> {
    return unwrap(
      this.client.POST("/v1/authorities/{authorityId}/endpoint-checks", { params: { path: { authorityId }, query: endpointIds ? { endpointId: endpointIds } : {} } }),
    );
  }

  /** One page of the audit log as JSON (the operation also answers CSV, through exportAuditEvents). */
  async listAuditEvents(filters: AuditFilters, cursor?: string): Promise<Page<AuditEvent>> {
    const page = await unwrap(
      this.client.GET("/v1/audit-events", { params: { query: { limit: PAGE_SIZE, ...filters, ...(cursor ? { cursor } : {}) } }, headers: { Accept: "application/json" } }),
    );
    return page as Page<AuditEvent>;
  }

  /** Every match as CSV, as the registry exports it. */
  async exportAuditEvents(filters: AuditFilters): Promise<string> {
    const csv = await unwrap(this.client.GET("/v1/audit-events", { params: { query: filters }, headers: { Accept: "text/csv" }, parseAs: "text" }));
    return csv as unknown as string;
  }

  getSettings(): Promise<{ settings: Settings; etag: string }> {
    return unwrapWithEtag(this.client.GET("/v1/settings")).then(({ data, etag }) => ({ settings: data, etag }));
  }

  putSettings(etag: string, settings: Settings): Promise<{ settings: Settings; etag: string }> {
    return unwrapWithEtag(this.client.PUT("/v1/settings", { params: { header: { "If-Match": etag } }, body: settings })).then(({ data, etag: next }) => ({ settings: data, etag: next }));
  }

  putDomain(domain: InformationDomain): Promise<InformationDomain> {
    return unwrap(this.client.PUT("/v1/domains/{domainId}", { params: { path: { domainId: domain.id } }, body: domain }));
  }

  recordVerification(authorityId: string, input: VerificationInput): Promise<Verification> {
    return unwrap(this.client.POST("/v1/authorities/{authorityId}/verifications", { params: { path: { authorityId } }, body: input }));
  }

  async revokeVerification(authorityId: string, verificationId: string): Promise<void> {
    await unwrapEmpty(this.client.DELETE("/v1/authorities/{authorityId}/verifications/{verificationId}", { params: { path: { authorityId, verificationId } } }));
  }

  getRegistryInfo(): Promise<RegistryInfo> {
    return unwrap(this.client.GET("/v1/registry"));
  }

  getEndpoints(authorityId: string): Promise<EndpointList> {
    return unwrap(this.client.GET("/v1/authorities/{authorityId}/endpoints", { params: { path: { authorityId } } }));
  }

  listVersions(authorityId: string, cursor?: string): Promise<VersionPage> {
    return unwrap(
      this.client.GET("/v1/authorities/{authorityId}/versions", {
        params: { path: { authorityId }, query: { limit: PAGE_SIZE, ...(cursor ? { cursor } : {}) } },
      }),
    );
  }

  getVersionChanges(authorityId: string, version: string): Promise<VersionChanges> {
    return unwrap(this.client.GET("/v1/authorities/{authorityId}/versions/{version}/changes", { params: { path: { authorityId, version } } }));
  }

  listDomains(cursor?: string): Promise<DomainPage> {
    return unwrap(this.client.GET("/v1/domains", { params: { query: { limit: PAGE_SIZE, ...(cursor ? { cursor } : {}) } } }));
  }

  /** The authorities registered under the given namespaces, in every state; all of them without namespaces. */
  async listRegistered(namespaces: string[] | undefined, cursor?: string): Promise<Page<AuthorityResult>> {
    const query = {
      sort: "name" as const,
      limit: PAGE_SIZE,
      registration: ALL_REGISTRATIONS,
      ...(namespaces ? { namespace: namespaces } : {}),
      ...(cursor ? { cursor } : {}),
    };
    const page = await unwrap(this.client.GET("/v1/authorities", { params: { query } }));
    return {
      items: page.results,
      completeness: page.page.hasMore ? "partial" : "complete",
      ...(page.page.nextCursor ? { nextCursor: page.page.nextCursor } : {}),
      ...(page.total === undefined ? {} : { total: page.total }),
    };
  }

  /**
   * Drafts newest change first: in one state when given (in_review is the review queue, oldest submission first), of
   * one authority when given.
   */
  listDrafts(cursor?: string, filter: { state?: DraftState; authorityId?: string } = {}): Promise<Page<Draft>> {
    return unwrap(this.client.GET("/v1/drafts", { params: { query: { limit: PAGE_SIZE, ...filter, ...(cursor ? { cursor } : {}) } } }));
  }

  getDraft(draftId: string): Promise<DraftWithEtag> {
    return unwrapWithEtag(this.client.GET("/v1/drafts/{draftId}", { params: { path: { draftId } } })).then(({ data, etag }) => ({ draft: data, etag }));
  }

  createDraft(input: DraftInput): Promise<DraftWithEtag> {
    return unwrapWithEtag(this.client.POST("/v1/drafts", { body: input })).then(({ data, etag }) => ({ draft: data, etag }));
  }

  saveDraft(draftId: string, etag: string, input: DraftInput): Promise<DraftWithEtag> {
    return unwrapWithEtag(
      this.client.PUT("/v1/drafts/{draftId}", { params: { path: { draftId }, header: { "If-Match": etag } }, body: input }),
    ).then(({ data, etag: next }) => ({ draft: data, etag: next }));
  }

  async deleteDraft(draftId: string): Promise<void> {
    await unwrapEmpty(this.client.DELETE("/v1/drafts/{draftId}", { params: { path: { draftId } } }));
  }

  checkDraft(draftId: string): Promise<CheckReport> {
    return unwrap(this.client.POST("/v1/drafts/{draftId}/check", { params: { path: { draftId } } }));
  }

  submitDraft(draftId: string, etag: string): Promise<DraftWithEtag> {
    return unwrapWithEtag(this.client.POST("/v1/drafts/{draftId}/submit", { params: { path: { draftId }, header: { "If-Match": etag } } })).then(({ data, etag: next }) => ({
      draft: data,
      etag: next,
    }));
  }

  /** Approves a submission; the answer is the CAD as published. */
  approveDraft(draftId: string, etag: string, note?: string): Promise<Cad> {
    return unwrap(this.client.POST("/v1/drafts/{draftId}/approve", { params: { path: { draftId }, header: { "If-Match": etag } }, body: note ? { note } : {} }));
  }

  returnDraft(draftId: string, etag: string, note: string): Promise<DraftWithEtag> {
    return unwrapWithEtag(this.client.POST("/v1/drafts/{draftId}/return", { params: { path: { draftId }, header: { "If-Match": etag } }, body: { note } })).then(
      ({ data, etag: next }) => ({ draft: data, etag: next }),
    );
  }

  listNamespaces(cursor?: string): Promise<NamespacePage> {
    return unwrap(this.client.GET("/v1/namespaces", { params: { query: { limit: PAGE_SIZE, ...(cursor ? { cursor } : {}) } } }));
  }

  addNamespace(name: string): Promise<Namespace> {
    return unwrap(this.client.POST("/v1/namespaces", { body: { name } }));
  }

  checkNamespace(namespace: string): Promise<Namespace> {
    return unwrap(this.client.POST("/v1/namespaces/{namespace}/check", { params: { path: { namespace } } }));
  }

  listRoles(cursor?: string): Promise<RoleAssignmentPage> {
    return unwrap(this.client.GET("/v1/role-assignments", { params: { query: { limit: PAGE_SIZE, ...(cursor ? { cursor } : {}) } } }));
  }

  assignRole(input: RoleAssignmentInput): Promise<RoleAssignment> {
    return unwrap(this.client.POST("/v1/role-assignments", { body: input }));
  }

  async removeRole(assignmentId: string): Promise<void> {
    await unwrapEmpty(this.client.DELETE("/v1/role-assignments/{assignmentId}", { params: { path: { assignmentId } } }));
  }
}
