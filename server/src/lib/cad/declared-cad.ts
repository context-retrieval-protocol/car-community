import type { Contracts, ValidationIssue } from "../contracts.js";

/** The $id of the CAR specification's CAD schema (contracts/schemas/cad.schema.json). */
export const CAD_SCHEMA_ID = "https://contextauthorityregistry.org/schemas/cad/0.10/cad.schema.json";

/** CAD fields only the registry writes, from its own records. A publisher's CAD never carries them. */
export const REGISTRY_FIELDS = ["version", "status", "verification", "createdAt", "updatedAt"] as const;

/** Extensions the registry writes from its status records (decision 15). */
export const REGISTRY_EXTENSIONS = { replacedBy: "car:replacedBy", plannedWithdrawal: "car:plannedWithdrawal" } as const;

/** The extension under which a publisher may index its definitions for search, each with its version. */
export const DEFINITION_INDEX = "car:definitionIndex";

/** Canonical CRP capability identifiers (CAR sections 8.5 and 24). */
export const CAPABILITY = {
  resolution: "urn:crp:capability:context-resolution",
  lenses: "urn:crp:capability:context-lenses",
  graph: "urn:crp:capability:context-graph",
  intent: "urn:crp:capability:context-intent",
} as const;

/**
 * A declared CAD: what a publisher writes and the registry stores, the specification's CAD without the fields only
 * the registry writes. It is checked by filling those fields with placeholders and validating the whole against the
 * specification's schema, so the rule is the specification's, written once.
 */
export const DeclaredCad = {
  /**
   * The declared part of a full CAD, such as a registration request carries (decision 18): the fields and extensions
   * only the registry writes are set aside, and named, so the registry can say it ignored them.
   */
  declared(value: Record<string, unknown>): { cad: Record<string, unknown>; ignored: string[] } {
    const cad: Record<string, unknown> = { ...value };
    const ignored: string[] = [];
    for (const field of REGISTRY_FIELDS) {
      if (field in cad) {
        delete cad[field];
        ignored.push(field);
      }
    }
    const extensions = cad.extensions;
    if (extensions && typeof extensions === "object" && !Array.isArray(extensions)) {
      const kept: Record<string, unknown> = { ...(extensions as Record<string, unknown>) };
      for (const key of Object.values(REGISTRY_EXTENSIONS)) {
        if (key in kept) {
          delete kept[key];
          ignored.push(`extensions.${key}`);
        }
      }
      if (Object.keys(kept).length) cad.extensions = kept;
      else delete cad.extensions;
    }
    return { cad, ignored };
  },

  check(contracts: Contracts, value: unknown): ValidationIssue[] {
    if (!value || typeof value !== "object" || Array.isArray(value)) return [{ path: "", message: "must be object" }];
    const cad = value as Record<string, unknown>;
    const issues: ValidationIssue[] = [];
    for (const field of REGISTRY_FIELDS) {
      if (field in cad) issues.push({ path: `/${field}`, message: "is written by the registry, not the publisher" });
    }
    const extensions = cad.extensions as Record<string, unknown> | undefined;
    for (const key of Object.values(REGISTRY_EXTENSIONS)) {
      if (extensions && typeof extensions === "object" && key in extensions) {
        issues.push({ path: `/extensions/${key}`, message: "is written by the registry, not the publisher" });
      }
    }
    const placeholders = { version: "1", status: { registration: "active", operation: "available" } };
    const result = contracts.specValidator(CAD_SCHEMA_ID)({ ...cad, ...placeholders });
    if (!result.ok) return [...issues, ...result.issues];
    return [...issues, ...capabilityIssues(cad as { capabilities: { capabilityId: string; supported: boolean }[]; mcpEndpoints: { capabilityIds?: string[] }[] })];
  },
};

/**
 * CAR section 24: capability declarations use the canonical identifiers, and an endpoint's capability identifiers are
 * consistent with the CAD's: each one is declared there as supported.
 */
function capabilityIssues(cad: { capabilities: { capabilityId: string; supported: boolean }[]; mcpEndpoints: { capabilityIds?: string[] }[] }): ValidationIssue[] {
  const canonical = new Set<string>(Object.values(CAPABILITY));
  const issues: ValidationIssue[] = [];
  const seen = new Set<string>();
  cad.capabilities.forEach((c, i) => {
    if (!canonical.has(c.capabilityId)) issues.push({ path: `/capabilities/${i}/capabilityId`, message: "must be one of the canonical CRP capability identifiers" });
    if (seen.has(c.capabilityId)) issues.push({ path: `/capabilities/${i}/capabilityId`, message: "is declared twice" });
    seen.add(c.capabilityId);
  });
  const supported = new Set(cad.capabilities.filter((c) => c.supported).map((c) => c.capabilityId));
  cad.mcpEndpoints.forEach((endpoint, e) =>
    (endpoint.capabilityIds ?? []).forEach((id, i) => {
      if (!supported.has(id)) issues.push({ path: `/mcpEndpoints/${e}/capabilityIds/${i}`, message: "must be a capability the CAD declares as supported" });
    }),
  );
  return issues;
}
