import type { StatusTone } from "@/components/common/status/StatusBadge";
import type {
  DefinitionSummary,
  Draft,
  EndpointCheck,
  McpEndpoint,
  OperationStatus,
  VersionEntry,
  RegistrationStatus,
  VerificationClaim,
  Visibility,
} from "@/services/registry.service";

/** The words and tones the portal shows for contract values. Every page reads them from here. */

export interface Labelled {
  label: string;
  tone: StatusTone;
}

export const REGISTRATION: Record<RegistrationStatus, Labelled> = {
  pending: { label: "Pending", tone: "neutral" },
  active: { label: "Active", tone: "good" },
  suspended: { label: "Suspended", tone: "error" },
  deprecated: { label: "Deprecated", tone: "attention" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
};

export const OPERATION: Record<OperationStatus, Labelled> = {
  available: { label: "Available", tone: "good" },
  unavailable: { label: "Unavailable", tone: "attention" },
  degraded: { label: "Degraded", tone: "attention" },
  unknown: { label: "Unknown", tone: "neutral" },
};

/** The canonical CRP capabilities (CAR 24), in the order the semantic model tab lists them. */
export const CAPABILITY: Record<string, string> = {
  "urn:crp:capability:context-resolution": "Context resolution",
  "urn:crp:capability:context-lenses": "Lenses, checklists and controls",
  "urn:crp:capability:context-graph": "Context graphs",
  "urn:crp:capability:context-intent": "Intent",
};

export function capability(id: string): string {
  return CAPABILITY[id] ?? id;
}

export const CHECK_RESULT: Record<EndpointCheck["result"], Labelled> = {
  reachable: { label: "Reachable", tone: "good" },
  unreachable: { label: "Unreachable", tone: "error" },
  "version-mismatch": { label: "Version mismatch", tone: "attention" },
};

export const CLAIM: Record<VerificationClaim, string> = {
  "publisher-identity": "Publisher identity",
  "registration-ownership": "Registration ownership",
  "authority-identity": "Authority identity",
  "authority-scope": "Authority scope",
  "endpoint-control": "Endpoint control",
};

/** Claims a registration always declares, in the order the overview lists them. */
export const DECLARED_CLAIMS: VerificationClaim[] = ["publisher-identity", "endpoint-control", "authority-scope", "authority-identity"];

export const DEFINITION_KIND: Record<DefinitionSummary["kind"], string> = {
  "resource-type": "Resource type",
  "relationship-type": "Relationship type",
  capability: "Capability",
};

const DEFINITION_CATEGORY: Record<string, string> = {
  "resource-type": "Resource types",
  "relationship-type": "Relationship types",
  capability: "Capabilities",
  schema: "Schemas",
  vocabulary: "Vocabularies",
  extension: "Extensions",
};

export function definitionCategory(category: string): string {
  return DEFINITION_CATEGORY[category] ?? category;
}

/** A definition's lifecycle is the publisher's word; the usual ones get a tone. */
export function lifecycle(value: string): Labelled {
  const word = value.toLowerCase();
  const tone: StatusTone = word === "current" ? "good" : word === "deprecated" ? "attention" : "neutral";
  return { label: value.charAt(0).toUpperCase() + value.slice(1), tone };
}

const TRANSPORT: Record<McpEndpoint["transport"], string> = { "streamable-http": "Streamable HTTP" };

export function transport(value: McpEndpoint["transport"]): string {
  return TRANSPORT[value] ?? value;
}

const SCHEME: Record<string, string> = { oauth2: "OAuth 2.1", mtls: "Mutual TLS" };

/** How to authenticate at an endpoint, and what else it asks of a connection. */
export function signIn(endpoint: Pick<McpEndpoint, "authentication" | "connectionRequirements">): { method: string; requirements: string[] } {
  const auth = endpoint.authentication;
  const requirements = endpoint.connectionRequirements ?? [];
  if (!auth) return { method: "Not stated", requirements };
  if (auth.required === false) return { method: "None", requirements };
  const schemes = (auth.schemes ?? []).map((scheme) => SCHEME[scheme] ?? scheme);
  return { method: schemes.length ? schemes.join(" or ") : "Required", requirements };
}

export function visibility(value: Visibility | undefined): string {
  switch (value?.level) {
    case "groups":
      return `Members of ${(value.groups ?? []).join(", ")}`;
    case "signed-in":
      return "Everyone signed in to this registry";
    default:
      return "Anyone, without signing in";
  }
}

/** Where an answer came from: this registry (registryId), or the one an aggregated record was copied from. */
export function origin(sourceRegistry: string, registryId: string | undefined): string {
  if (registryId === undefined) return sourceRegistry;
  return sourceRegistry === registryId ? "Registered here directly" : `Copied from ${sourceRegistry}`;
}

const CAD_FIELD: Record<string, string> = {
  name: "name",
  description: "description",
  domains: "domains",
  scope: "scope",
  semanticModel: "semantic model",
  capabilities: "capabilities",
  mcpEndpoints: "endpoints",
  protocolSupport: "protocol versions",
  publisher: "publisher",
  documentation: "documentation",
  resourceReferences: "resource references",
  extensions: "extensions",
  visibility: "visibility",
};

/** "Changed the scope and endpoints"; version 1 is the first registration. */
export function changeSummary(entry: Pick<VersionEntry, "version" | "changedFields">): string {
  if (entry.version === "1") return "First registration";
  const fields = (entry.changedFields ?? []).map((field) => CAD_FIELD[field] ?? field);
  const last = fields.pop();
  if (last === undefined) return "No change to the description";
  return `Changed the ${fields.length ? `${fields.join(", ")} and ${last}` : last}`;
}

export const NAMESPACE_STATE: Record<"pending" | "verified" | "failed", Labelled> = {
  pending: { label: "Pending", tone: "attention" },
  verified: { label: "Verified", tone: "good" },
  failed: { label: "Failed", tone: "error" },
};

/** What a check of a namespace's DNS record found, said to the person who ran it. Found needs no words: it verifies. */
export const NAMESPACE_CHECK: Record<"missing" | "mismatch" | "lookup-failed", string> = {
  missing: "The record was not found yet. DNS changes can take a few minutes to appear; check again shortly.",
  mismatch: "A TXT record is there, but its value is different. Copy the value above and replace it.",
  "lookup-failed": "The DNS lookup failed, so nothing changed. Try again in a moment.",
};

export const DRAFT_STATE: Record<"draft" | "in_review" | "returned" | "published", Labelled> = {
  draft: { label: "Draft", tone: "neutral" },
  in_review: { label: "In review", tone: "progress" },
  returned: { label: "Returned", tone: "attention" },
  published: { label: "Published", tone: "good" },
};

/** A draft's name as typed so far, or its identifier while it has none. */
export function draftName(draft: Pick<Draft, "cad" | "authorityId">): string {
  const typed = (draft.cad as { name?: unknown }).name;
  return typeof typed === "string" && typed.trim() ? typed : (draft.authorityId ?? "Untitled draft");
}

/** What a submission changes: a new registration, or the next version of a published one ("Version 2 to version 3"). */
export function draftChange(draft: Pick<Draft, "baseVersion">): string {
  if (!draft.baseVersion) return "New registration";
  return `Version ${draft.baseVersion} to version ${Number(draft.baseVersion) + 1}`;
}

/** The version a submission is published as when approved. */
export function nextVersion(draft: Pick<Draft, "baseVersion">): number {
  return draft.baseVersion ? Number(draft.baseVersion) + 1 : 1;
}

/** Who submitted, by the name kept with the submission (decision 19). */
export function submitter(draft: Pick<Draft, "submittedBy" | "submittedByName">): string {
  return draft.submittedByName ?? draft.submittedBy ?? "Unknown";
}

/** What each draft check states when it passes, as the Register board's checklist says it. */
export function checkTitle(check: "schema" | "identifier" | "namespace" | "endpoint" | "selector" | "overlap", namespace: string): string {
  switch (check) {
    case "schema":
      return "Description is complete";
    case "identifier":
      return "Identifier is available";
    case "namespace":
      return `You can publish to ${namespace || "this namespace"}`;
    case "endpoint":
      return "Endpoint answers";
    case "selector":
      return "Shared endpoints say how to select this authority";
    case "overlap":
      return `No other active authority holds this domain in ${namespace || "this namespace"}`;
  }
}
