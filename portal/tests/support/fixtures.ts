import type { AuthoritySummary, Cad, DomainEntry, EndpointList, VersionEntry } from "@/services/registry.service";

/** Registry answers shaped by the contract types, so a contract change breaks the tests at compile time. */

export function cad(overrides: Partial<Cad> = {}): Cad {
  return {
    authorityId: "urn:car:acme.example:architecture",
    name: "Enterprise Architecture Authority",
    description: "Maintains approved architecture decisions, policies and standards for Acme.",
    domains: [{ id: "architecture", name: "Architecture" }],
    scope: {
      description: "Architecture decisions, policies and standards approved by the Architecture Board.",
      limitations: ["Does not cover HR, procurement or financial policies."],
      boundaries: ["Acme group companies in Canada and the United States"],
    },
    semanticModel: {
      protocol: "CRP",
      crpVersions: ["0.1"],
      entryRef: "crp://acme.example/architecture/model",
      endpointIds: ["primary"],
      definitionCategories: ["resource-type", "capability"],
      index: [{ id: "urn:acme:arch:decision", kind: "resource-type", name: "Architecture decision", version: "2.1", lifecycle: "current" }],
    },
    mcpEndpoints: [
      {
        id: "primary",
        name: "Primary",
        uri: "https://context.acme.example/architecture/mcp",
        transport: "streamable-http",
        mcpVersions: ["2026-07-28", "2025-11-25"],
        crpVersions: ["0.1"],
        authentication: { type: "oauth2", scopes: ["architecture.read"] },
      },
    ],
    protocolSupport: { mcp: ["2026-07-28", "2025-11-25"], crp: ["0.1"] },
    publisher: { name: "Acme Architecture Office" },
    documentation: ["https://docs.acme.example/architecture"],
    version: "4",
    status: { registration: "active", operation: "available" },
    lastUpdated: "2026-11-12T15:20:00Z",
    verification: [
      {
        id: "8f0e4c0a-5a55-4f0e-9d0e-0b7f6f1c2a11",
        claim: "publisher-identity",
        basis: "Control of the acme.example namespace, by DNS record",
        verifiedBy: "Acme Context Authority Registry",
        verifiedAt: "2026-11-12T15:10:00Z",
        cadVersion: "4",
      },
    ],
    origin: { type: "direct", registry: "Acme Context Authority Registry" },
    visibility: { level: "signed-in" },
    ...overrides,
  };
}

export function summary(overrides: Partial<AuthoritySummary> = {}): AuthoritySummary {
  const full = cad();
  return {
    authorityId: full.authorityId,
    name: full.name,
    description: full.description,
    domains: full.domains,
    scope: full.scope,
    version: full.version,
    status: full.status,
    semanticModel: full.semanticModel,
    verifiedClaims: ["publisher-identity", "endpoint-control"],
    origin: full.origin,
    cadRef: `/v1/authorities/${encodeURIComponent(full.authorityId)}`,
    ...overrides,
  };
}

export function domain(overrides: Partial<DomainEntry> = {}): DomainEntry {
  return { id: "architecture", name: "Architecture", description: "Architecture decisions, principles and standards", authorityCount: 2, ...overrides };
}

export function endpoints(overrides: Partial<EndpointList> = {}): EndpointList {
  const full = cad();
  return { authorityId: full.authorityId, cadVersion: full.version, status: full.status, endpoints: full.mcpEndpoints, checks: [], ...overrides };
}

export function version(overrides: Partial<VersionEntry> = {}): VersionEntry {
  return { version: "4", publishedAt: "2026-11-12T15:20:00Z", publishedBy: "Tomás Lind", changedFields: ["mcpEndpoints"], ...overrides };
}

export function problem(status: number, title: string, detail?: string) {
  return { type: "about:blank", title, status, ...(detail ? { detail } : {}) };
}
