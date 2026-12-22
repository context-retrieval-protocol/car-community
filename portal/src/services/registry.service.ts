import type { components } from "@/generated/contract";
import { type RegistryClient, unwrap, unwrapEmpty } from "./registry-client";

type Schemas = components["schemas"];
export type Cad = Schemas["Cad"];
export type AuthoritySummary = Schemas["AuthoritySummary"];
export type AuthorityPage = Schemas["AuthorityPage"];
export type DomainEntry = Schemas["DomainEntry"];
export type DomainPage = Schemas["DomainPage"];
export type EndpointList = Schemas["EndpointList"];
export type McpEndpoint = Schemas["McpEndpoint"];
export type EndpointCheck = Schemas["EndpointCheck"];
export type VersionEntry = Schemas["VersionEntry"];
export type VersionPage = Schemas["VersionPage"];
export type Verification = Schemas["Verification"];
export type AuthorityStatus = Schemas["Status"];
export type RegistrationStatus = AuthorityStatus["registration"];
export type OperationStatus = AuthorityStatus["operation"];
export type VerificationClaim = Verification["claim"];
export type DefinitionSummary = Schemas["DefinitionSummary"];
export type Visibility = Schemas["Visibility"];
export type Origin = Schemas["Origin"];
export type RoleAssignment = Schemas["RoleAssignment"];
export type RoleAssignmentInput = Schemas["RoleAssignmentInput"];
export type RoleAssignmentPage = Schemas["RoleAssignmentPage"];

/** The completeness flag, total and cursor every list page carries. */
export interface Page<T> {
  items: T[];
  completeness: "complete" | "partial";
  nextCursor?: string;
  total?: number;
}

export interface AuthorityFilters {
  q?: string;
  domain?: string;
  /** Unset means the registry's default: active and deprecated. */
  registration?: RegistrationStatus;
}

/** Items per request; the contract allows up to 100. */
export const PAGE_SIZE = 50;

/** The registry's operations, one method per contract operation. Pages and hooks never call the client directly. */
export class RegistryService {
  constructor(private readonly client: RegistryClient) {}

  listAuthorities(filters: AuthorityFilters, cursor?: string): Promise<AuthorityPage> {
    const query = {
      sort: "name" as const,
      limit: PAGE_SIZE,
      ...(filters.q ? { q: filters.q } : {}),
      ...(filters.domain ? { domain: filters.domain } : {}),
      ...(filters.registration ? { registration: [filters.registration] } : {}),
      ...(cursor ? { cursor } : {}),
    };
    return unwrap(this.client.GET("/v1/authorities", { params: { query } }));
  }

  getAuthority(authorityId: string): Promise<Cad> {
    return unwrap(this.client.GET("/v1/authorities/{authorityId}", { params: { path: { authorityId } } }));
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

  listDomains(cursor?: string): Promise<DomainPage> {
    return unwrap(this.client.GET("/v1/domains", { params: { query: { limit: PAGE_SIZE, ...(cursor ? { cursor } : {}) } } }));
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
