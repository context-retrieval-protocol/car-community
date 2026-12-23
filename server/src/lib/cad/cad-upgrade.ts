import { CAPABILITY, DEFINITION_INDEX } from "./declared-cad.js";

/**
 * Converts a declared CAD written before step 7 (the registry's first contract draft) to the CAR specification's CAD
 * schema 0.10. Nothing is invented as support: context-graph and context-intent are declared unsupported, which the
 * schema requires to be stated, and anything the earlier form did not carry is said to be undeclared. Run once by
 * npm run migrate on every stored version and draft; a CAD already in the new form is returned unchanged.
 */

/** Said wherever the earlier form had nothing to carry over. */
export const NOT_DECLARED = "Not declared by the publisher before CAR schema 0.10.";

/** Domain identifiers became URIs; the earlier ones were short names such as "security". */
export const DOMAIN_ID_PREFIX = "urn:car:domain:";

type Json = Record<string, unknown>;

interface OldEndpoint {
  id: string;
  uri: string;
  transport: string;
  mcpVersions?: string[];
  crpVersions?: string[];
  authentication?: { type: "none" | "oauth2" | "mtls"; scopes?: string[]; documentation?: string };
  selector?: { type: "header" | "meta"; name: string; value: string };
}

interface OldIndexEntry {
  id: string;
  kind: string;
  name: string;
  version: string;
  lifecycle: string;
}

const URI = /^[A-Za-z][A-Za-z0-9+.-]*:/;
const CATEGORIES = new Set(["resource-type", "relationship-type", "capability", "schema", "vocabulary", "extension"]);
const EXTENSION_KEY = /^([a-z0-9.-]+)\/([A-Za-z0-9._-]+)$/;

/** True when the CAD is already in the CAR schema 0.10 form. */
export function isUpgraded(cad: Json): boolean {
  return Array.isArray(cad.capabilities);
}

export function domainUri(id: string): string {
  return URI.test(id) ? id : `${DOMAIN_ID_PREFIX}${id}`;
}

/** A definition identifier as a URI: the earlier index allowed short names, which belong to their authority. */
function definitionUri(authorityId: string, id: string): string {
  return URI.test(id) ? id : `${authorityId}:${id}`;
}

export function upgradeCad(old: Json): Json {
  if (isUpgraded(old)) return old;
  const authorityId = String(old.authorityId ?? "");
  const namespace = authorityId.split(":")[2] ?? "unknown";
  const semantic = (old.semanticModel ?? {}) as Json;
  const index = ((semantic.index as OldIndexEntry[] | undefined) ?? []).map((e) => ({ ...e, id: definitionUri(authorityId, e.id) }));
  const scope = (old.scope ?? {}) as { description?: string; limitations?: string[]; boundaries?: string[] };
  const resourceTypeIds = index.filter((e) => e.kind === "resource-type").map((e) => e.id);

  const cad: Json = {
    authorityId,
    name: old.name,
    description: old.description,
    domains: ((old.domains as { id: string; name: string; description?: string }[] | undefined) ?? []).map((d) => ({
      id: domainUri(d.id),
      name: d.name,
      description: d.description || d.name,
    })),
    scope: {
      description: scope.description ?? NOT_DECLARED,
      resourceTypeIds: resourceTypeIds.length ? [...new Set(resourceTypeIds)] : [`${authorityId}:resource-types-not-declared`],
      ...(scope.limitations?.length ? { limitations: [...new Set(scope.limitations)] } : {}),
      ...(scope.boundaries?.length ? { boundaries: scope.boundaries.map((value) => ({ dimension: "boundary", value })) } : {}),
    },
    semanticModel: {
      protocol: "CRP",
      discovery: {
        uri: String(semantic.entryRef ?? `${authorityId}:semantic-model`),
        ...(Array.isArray(semantic.endpointIds) && semantic.endpointIds.length ? { endpointIds: [...new Set(semantic.endpointIds as string[])] } : {}),
      },
      ...categories(semantic.definitionCategories),
    },
    capabilities: [
      { capabilityId: CAPABILITY.graph, supported: false, limitations: [NOT_DECLARED] },
      { capabilityId: CAPABILITY.intent, supported: false, limitations: [NOT_DECLARED] },
    ],
    mcpEndpoints: ((old.mcpEndpoints as OldEndpoint[] | undefined) ?? []).map(endpoint),
    protocolSupport: old.protocolSupport,
  };

  const publisher = old.publisher as { name?: string; contact?: string } | undefined;
  if (publisher?.name) {
    cad.publisher = { publisherId: `urn:car:publisher:${namespace}`, name: publisher.name, ...(publisher.contact ? { contact: publisher.contact } : {}) };
  }
  if (Array.isArray(old.documentation) && old.documentation.length) cad.documentation = [...new Set(old.documentation as string[])].map((uri) => ({ uri }));
  if (Array.isArray(old.resourceReferences) && old.resourceReferences.length) {
    cad.resourceReferences = [...new Set(old.resourceReferences as string[])].map((uri) => ({ uri }));
  }
  const extensions: Json = {};
  for (const [key, value] of Object.entries((old.extensions as Json | undefined) ?? {})) {
    const match = EXTENSION_KEY.exec(key);
    extensions[match ? `${match[1]}:${match[2]}` : key] = value;
  }
  if (index.length) extensions[DEFINITION_INDEX] = index;
  if (Object.keys(extensions).length) cad.extensions = extensions;
  return cad;
}

function categories(value: unknown): Json {
  const kept = [...new Set(((value as string[] | undefined) ?? []).filter((c) => CATEGORIES.has(c)))];
  return kept.length ? { definitionCategories: kept } : {};
}

function endpoint(old: OldEndpoint): Json {
  const auth = old.authentication;
  const out: Json = { endpointId: old.id, uri: old.uri, transport: old.transport };
  const versions: Json = {};
  if (old.mcpVersions?.length) versions.mcp = [...new Set(old.mcpVersions)];
  if (old.crpVersions?.length) versions.crp = [...new Set(old.crpVersions)];
  if (Object.keys(versions).length) out.protocolVersions = versions;
  if (auth) {
    out.authentication = {
      required: auth.type !== "none",
      ...(auth.type === "none" ? {} : { schemes: [auth.type] }),
      ...(auth.documentation ? { documentationUri: auth.documentation } : {}),
    };
    if (auth.scopes?.length) out.connectionRequirements = [`OAuth scopes: ${[...new Set(auth.scopes)].join(" ")}`];
  }
  if (old.selector) {
    out.authoritySelector = {
      parameter: old.selector.name,
      location: old.selector.type === "header" ? "header" : "request",
      description: `Set ${old.selector.name} to ${old.selector.value} to reach this authority.`,
    };
  }
  return out;
}
