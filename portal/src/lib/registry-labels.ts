import type { StatusTone } from "@/components/common/status/StatusBadge";
import type {
  DefinitionSummary,
  EndpointCheck,
  McpEndpoint,
  OperationStatus,
  Origin,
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
  active: { label: "Active", tone: "good" },
  deprecated: { label: "Deprecated", tone: "attention" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
};

export const OPERATION: Record<OperationStatus, Labelled> = {
  available: { label: "Available", tone: "good" },
  unavailable: { label: "Unavailable", tone: "attention" },
};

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

export function signIn(authentication: McpEndpoint["authentication"]): { method: string; scopes: string[] } {
  const scopes = authentication.scopes ?? [];
  switch (authentication.type) {
    case "oauth2":
      return { method: "OAuth 2.1", scopes };
    case "mtls":
      return { method: "Mutual TLS", scopes };
    default:
      return { method: "None", scopes };
  }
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

export function origin(value: Origin): string {
  return value.type === "direct" ? "Registered here directly" : `Copied from ${value.registry}`;
}

const CAD_FIELD: Record<string, string> = {
  name: "name",
  description: "description",
  domains: "domains",
  scope: "scope",
  semanticModel: "semantic model",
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
