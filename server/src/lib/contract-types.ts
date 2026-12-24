import type { components, operations } from "../generated/contract.js";

/**
 * TypeScript names for the contract's schemas and operation inputs, generated from contracts/car-openapi.yaml
 * (npm run contract:generate). Code uses these instead of declaring its own copies of the shapes.
 */
type Schemas = components["schemas"];

/** A Context Authority Description: the CAR specification's CAD schema (contracts/schemas/cad.schema.json). */
export type Cad = Schemas["CarCad"];
export type McpEndpoint = Schemas["CarCad_mcpEndpoint"];
export type InformationDomain = Schemas["CarCad_informationDomain"];
export type AuthorityStatus = Schemas["CarCad_authorityStatus"];
export type CadVerification = Schemas["CarCad_verification"];
export type CarError = Schemas["CarError"];

/** The specification's registry interface (section 13.9), as the MCP tools take and return it. */
export type DiscoveryRequest = Schemas["CarAuthorityDiscoveryRequest"];
export type DiscoveryResponse = Schemas["CarAuthorityDiscoveryResponse"];
export type DiscoveryResult = DiscoveryResponse["results"][number];
export type PageResponse = Schemas["CarAuthorityDiscoveryResponse_pageResponse"];
export type DescriptionResponse = Schemas["CarAuthorityDescriptionResponse"];
export type EndpointResponse = Schemas["CarEndpointRetrievalResponse"];

/** The REST forms, which add a few registry-only fields to the specification's answers. */
export type AuthorityPage = Schemas["AuthorityPage"];
export type AuthorityDescription = Schemas["AuthorityDescription"];
export type EndpointList = Schemas["EndpointList"];
export type AuthorityId = Schemas["AuthorityId"];
export type Status = Schemas["Status"];
export type Verification = Schemas["Verification"];
export type Visibility = Schemas["Visibility"];
export type EndpointCheck = Schemas["EndpointCheck"];
export type VersionEntry = Schemas["VersionEntry"];
export type VersionPage = Schemas["VersionPage"];
export type DomainEntry = Schemas["DomainEntry"];
export type DomainPage = Schemas["DomainPage"];
export type RegistryInfo = Schemas["RegistryInfo"];
export type Namespace = Schemas["Namespace"];
export type NamespaceInput = Schemas["NamespaceInput"];
export type NamespacePage = Schemas["NamespacePage"];
export type RoleAssignment = Schemas["RoleAssignment"];
export type RoleAssignmentInput = Schemas["RoleAssignmentInput"];
export type RoleAssignmentPage = Schemas["RoleAssignmentPage"];

/** An operation's query parameters after validate(): defaults filled in, so defaulted fields are present. */
export type QueryOf<Op extends keyof operations> = NonNullable<operations[Op]["parameters"]["query"]>;
export type PathOf<Op extends keyof operations> = operations[Op]["parameters"]["path"];

export type AuthoritySearch = QueryOf<"listAuthorities"> & { limit: number; sort: "name" | "-updatedAt" };
export type PageRequest = { limit: number; cursor?: string };

/** Review and publication: one difference between two CADs, a version's differences, and the specification's registration request (13.9.5). */
export type Change = Schemas["Change"];
export type VersionChanges = Schemas["VersionChanges"];
export type RegistrationRequest = Schemas["CarRegistrationRequest"];
export type RegistrationResponse = Schemas["CarRegistrationResponse"];
