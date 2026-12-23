import type { components } from "@/generated/contract";
import { type RegistryClient, unwrap, unwrapEmpty } from "./registry-client";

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
    };
  }

  getAuthority(authorityId: string): Promise<AuthorityDescription> {
    return unwrap(this.client.GET("/v1/authorities/{authorityId}", { params: { path: { authorityId } } }));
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

  listDomains(cursor?: string): Promise<DomainPage> {
    return unwrap(this.client.GET("/v1/domains", { params: { query: { limit: PAGE_SIZE, ...(cursor ? { cursor } : {}) } } }));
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
