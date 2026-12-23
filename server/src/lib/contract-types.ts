import type { components, operations } from "../generated/contract.js";

/**
 * TypeScript names for the contract's schemas and operation inputs, generated from contracts/car-openapi.yaml
 * (npm run contract:generate). Code uses these instead of declaring its own copies of the shapes.
 */
type Schemas = components["schemas"];

export type Cad = Schemas["Cad"];
export type CadInput = Schemas["CadInput"];
export type AuthoritySummary = Schemas["AuthoritySummary"];
export type AuthorityPage = Schemas["AuthorityPage"];
export type AuthorityId = Schemas["AuthorityId"];
export type Status = Schemas["Status"];
export type Origin = Schemas["Origin"];
export type Verification = Schemas["Verification"];
export type Visibility = Schemas["Visibility"];
export type McpEndpoint = Schemas["McpEndpoint"];
export type EndpointCheck = Schemas["EndpointCheck"];
export type EndpointList = Schemas["EndpointList"];
export type VersionEntry = Schemas["VersionEntry"];
export type VersionPage = Schemas["VersionPage"];
export type DomainEntry = Schemas["DomainEntry"];
export type DomainPage = Schemas["DomainPage"];
export type RoleAssignment = Schemas["RoleAssignment"];
export type RoleAssignmentInput = Schemas["RoleAssignmentInput"];
export type RoleAssignmentPage = Schemas["RoleAssignmentPage"];

/** An operation's query parameters after validate(): defaults filled in, so defaulted fields are present. */
export type QueryOf<Op extends keyof operations> = NonNullable<operations[Op]["parameters"]["query"]>;
export type PathOf<Op extends keyof operations> = operations[Op]["parameters"]["path"];

export type AuthoritySearch = QueryOf<"listAuthorities"> & { limit: number; sort: "name" | "-lastUpdated" };
export type PageRequest = { limit: number; cursor?: string };
