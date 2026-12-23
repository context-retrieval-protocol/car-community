import type { AuthorityDescription, AuthorityResult, Cad, DomainEntry, EndpointList, VersionEntry } from "@/services/registry.service";

/** Registry answers shaped by the contract types, so a contract change breaks the tests at compile time. */

/** This registry's identifier, as /v1/registry gives it. */
export const REGISTRY_ID = "https://registry.test";

export function cad(overrides: Partial<Cad> = {}): Cad {
  return {
    authorityId: "urn:car:acme.example:architecture",
    name: "Enterprise Architecture Authority",
    description: "Maintains approved architecture decisions, policies and standards for Acme.",
    domains: [{ id: "urn:car:domain:architecture", name: "Architecture", description: "Architecture decisions, principles and standards" }],
    scope: {
      description: "Architecture decisions, policies and standards approved by the Architecture Board.",
      resourceTypeIds: ["urn:acme:arch:decision"],
      limitations: ["Does not cover HR, procurement or financial policies."],
      boundaries: [{ dimension: "organization", value: "Acme group companies in Canada and the United States" }],
    },
    semanticModel: {
      protocol: "CRP",
      discovery: { uri: "crp://acme.example/architecture/model", endpointIds: ["primary"] },
      definitionCategories: ["resource-type", "capability"],
    },
    capabilities: [
      { capabilityId: "urn:crp:capability:context-resolution", supported: true, versions: ["0.1"] },
      { capabilityId: "urn:crp:capability:context-graph", supported: false },
      { capabilityId: "urn:crp:capability:context-intent", supported: false },
    ],
    mcpEndpoints: [
      {
        endpointId: "primary",
        uri: "https://context.acme.example/architecture/mcp",
        transport: "streamable-http",
        protocolVersions: { mcp: ["2026-07-28", "2025-11-25"], crp: ["0.1"] },
        authentication: { required: true, schemes: ["oauth2"] },
        connectionRequirements: ["OAuth scopes: architecture.read"],
        capabilityIds: ["urn:crp:capability:context-resolution"],
      },
    ],
    protocolSupport: { mcp: ["2026-07-28", "2025-11-25"], crp: ["0.1"] },
    publisher: { publisherId: "urn:car:publisher:acme.example", name: "Acme Architecture Office" },
    documentation: [{ uri: "https://docs.acme.example/architecture" }],
    extensions: {
      "car:definitionIndex": [{ id: "urn:acme:arch:decision", kind: "resource-type", name: "Architecture decision", version: "2.1", lifecycle: "current" }],
    },
    version: "4",
    status: { registration: "active", operation: "available" },
    createdAt: "2026-10-01T09:00:00Z",
    updatedAt: "2026-11-12T15:20:00Z",
    verification: { state: "verified", verifiedClaims: ["publisher-identity"], verifierId: "Acme Context Authority Registry", verifiedAt: "2026-11-12T15:10:00Z" },
    ...overrides,
  };
}

/** getAuthority's answer: the CAD with its provenance and the registry's verification records. */
export function description(cadOverrides: Partial<Cad> = {}, overrides: Partial<AuthorityDescription> = {}): AuthorityDescription {
  const full = cad(cadOverrides);
  return {
    cad: full,
    sourceRegistry: REGISTRY_ID,
    retrievedAt: "2026-12-23T10:00:00Z",
    verification: full.verification ?? { state: "not-verified" },
    verifications:
      full.verification?.state === "verified"
        ? [
            {
              id: "8f0e4c0a-5a55-4f0e-9d0e-0b7f6f1c2a11",
              claim: "publisher-identity",
              basis: "Control of the acme.example namespace, by DNS record",
              verifiedBy: "Acme Context Authority Registry",
              verifiedAt: "2026-11-12T15:10:00Z",
              cadVersion: full.version,
            },
          ]
        : [],
    visibility: { level: "signed-in" },
    ...overrides,
  };
}

/** One discovery result. */
export function result(cadOverrides: Partial<Cad> = {}): AuthorityResult {
  const full = cad(cadOverrides);
  return { authorityId: full.authorityId, representation: "complete", cad: full, sourceRegistry: REGISTRY_ID, retrievedAt: "2026-12-23T10:00:00Z" };
}

/** listAuthorities' answer for these results. */
export function authorityPage(results: AuthorityResult[], page: { hasMore?: boolean; nextCursor?: string; total?: number } = {}) {
  return {
    results,
    page: { pageSize: 50, hasMore: page.hasMore ?? false, ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}) },
    total: page.total ?? results.length,
  };
}

export function domain(overrides: Partial<DomainEntry> = {}): DomainEntry {
  return { id: "urn:car:domain:architecture", name: "Architecture", description: "Architecture decisions, principles and standards", authorityCount: 2, ...overrides };
}

export function endpoints(overrides: Partial<EndpointList> = {}): EndpointList {
  const full = cad();
  return { authorityId: full.authorityId, endpoints: full.mcpEndpoints, retrievedAt: "2026-12-23T10:00:00Z", cadVersion: full.version, checks: [], ...overrides };
}

export function version(overrides: Partial<VersionEntry> = {}): VersionEntry {
  return { version: "4", publishedAt: "2026-11-12T15:20:00Z", publishedBy: "Tomás Lind", changedFields: ["mcpEndpoints"], ...overrides };
}

export function registryInfo() {
  return { registryId: REGISTRY_ID, name: "Context Authority Registry", specification: { name: "CAR", schemaVersion: "0.10" }, schemas: [], operations: [] };
}

export function problem(status: number, title: string, detail?: string) {
  return { type: "about:blank", title, status, carCode: status === 404 ? "authority-not-found" : "invalid-request", retryable: false, ...(detail ? { detail } : {}) };
}
