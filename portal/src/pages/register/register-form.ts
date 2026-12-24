import type { Visibility } from "@/services/registry.service";

/**
 * The Register form and the CAD it declares. The form holds what a publisher types; toCad turns it into a CAD in the
 * CAR specification's form (without the fields only the registry writes), and fromCad reads a saved draft back. The
 * form shows only part of a CAD (one domain, one documentation link), so a CAD it was filled from is changed in place:
 * only the fields the publisher changed are written, and everything the form does not show is kept. All are pure, so
 * the mapping is tested on its own.
 */

export const CAPABILITIES = [
  { id: "urn:crp:capability:context-resolution", label: "Context resolution" },
  { id: "urn:crp:capability:context-lenses", label: "Lenses, checklists and controls" },
  { id: "urn:crp:capability:context-graph", label: "Context graphs" },
  { id: "urn:crp:capability:context-intent", label: "Intent" },
] as const;

export const SIGN_IN = [
  { value: "oauth2", label: "OAuth 2.1" },
  { value: "mtls", label: "Mutual TLS" },
  { value: "none", label: "None" },
] as const;

export const DEFINITION_SETS = [
  { value: "resource-type,relationship-type,capability", label: "Resource types, relationship types, capabilities" },
  { value: "resource-type,relationship-type", label: "Resource types, relationship types" },
  { value: "resource-type", label: "Resource types" },
] as const;

export interface EndpointForm {
  uri: string;
  mcpVersions: string;
  crpVersions: string;
  signIn: (typeof SIGN_IN)[number]["value"];
  shared: boolean;
  /** The header that selects this authority on a shared endpoint. */
  selector: string;
}

export interface RegisterForm {
  name: string;
  publisher: string;
  namespace: string;
  shortId: string;
  description: string;
  documentation: string;
  domainId: string;
  covers: string;
  notCovered: string;
  boundaries: string;
  /** One identifier (a URI) per line. */
  resourceTypes: string;
  endpoints: EndpointForm[];
  entryRef: string;
  definitions: string;
  /** The capabilities supported; every canonical one is declared, supported or not. */
  capabilities: string[];
  visibility: Visibility["level"];
  groups: string;
}

export const emptyEndpoint = (): EndpointForm => ({ uri: "", mcpVersions: "2026-07-28", crpVersions: "0.1", signIn: "oauth2", shared: false, selector: "" });

export function emptyForm(namespace = ""): RegisterForm {
  return {
    name: "",
    publisher: "",
    namespace,
    shortId: "",
    description: "",
    documentation: "",
    domainId: "",
    covers: "",
    notCovered: "",
    boundaries: "",
    resourceTypes: "",
    endpoints: [emptyEndpoint()],
    entryRef: "",
    definitions: DEFINITION_SETS[0].value,
    capabilities: [CAPABILITIES[0].id],
    visibility: "signed-in",
    groups: "",
  };
}

export const authorityIdOf = (form: Pick<RegisterForm, "namespace" | "shortId">) => `urn:car:${form.namespace}:${form.shortId.trim()}`;

const lines = (text: string) => [...new Set(text.split("\n").map((l) => l.trim()).filter(Boolean))];
const items = (text: string) => [...new Set(text.split(",").map((v) => v.trim()).filter(Boolean))];
const endpointId = (index: number) => (index === 0 ? "primary" : `endpoint-${index + 1}`);

type Domains = { id: string; name: string; description: string }[];

/**
 * The CAD the form declares. Empty fields are left out, so the checks can say what is missing. Given the CAD the form
 * was filled from (base), that CAD with the publisher's changes: see changedCad.
 */
export function toCad(form: RegisterForm, domains: Domains, base?: Record<string, unknown>): Record<string, unknown> {
  return base ? changedCad(form, domains, base) : freshCad(form, domains);
}

function freshCad(form: RegisterForm, domains: Domains): Record<string, unknown> {
  const supported = new Set(form.capabilities);
  const domain = domains.find((d) => d.id === form.domainId);
  const mcp = [...new Set(form.endpoints.flatMap((e) => items(e.mcpVersions)))];
  const crp = [...new Set(form.endpoints.flatMap((e) => items(e.crpVersions)))];
  const cad: Record<string, unknown> = {
    authorityId: authorityIdOf(form),
    name: form.name.trim(),
    description: form.description.trim(),
    domains: domain ? [{ id: domain.id, name: domain.name, description: domain.description }] : [],
    scope: {
      description: form.covers.trim(),
      resourceTypeIds: lines(form.resourceTypes),
      ...(lines(form.notCovered).length ? { limitations: lines(form.notCovered) } : {}),
      ...(lines(form.boundaries).length ? { boundaries: lines(form.boundaries).map((value) => ({ dimension: "boundary", value })) } : {}),
    },
    semanticModel: {
      protocol: "CRP",
      discovery: { uri: form.entryRef.trim(), endpointIds: form.endpoints.map((_, i) => endpointId(i)) },
      definitionCategories: form.definitions.split(","),
    },
    capabilities: CAPABILITIES.map((c) => ({ capabilityId: c.id, supported: supported.has(c.id) })),
    mcpEndpoints: form.endpoints.map((e, i) => ({
      endpointId: endpointId(i),
      uri: e.uri.trim(),
      transport: "streamable-http",
      protocolVersions: { mcp: items(e.mcpVersions), crp: items(e.crpVersions) },
      authentication: e.signIn === "none" ? { required: false } : { required: true, schemes: [e.signIn] },
      ...(supported.has(CAPABILITIES[0].id) ? { capabilityIds: [CAPABILITIES[0].id] } : {}),
      ...(e.shared && e.selector.trim() ? { authoritySelector: { parameter: e.selector.trim(), location: "header" } } : {}),
    })),
    protocolSupport: { mcp, crp },
  };
  if (form.publisher.trim()) cad.publisher = { publisherId: `urn:car:publisher:${form.namespace}`, name: form.publisher.trim() };
  if (form.documentation.trim()) cad.documentation = [{ uri: form.documentation.trim() }];
  return cad;
}

/** Fields only the registry writes: a published CAD carries them, a declared one never does. */
const REGISTRY_FIELDS = ["version", "status", "verification", "createdAt", "updatedAt"];
const REGISTRY_EXTENSIONS = ["car:replacedBy", "car:plannedWithdrawal"];

function declaredPart(cad: Loose): Loose {
  const out: Loose = structuredClone(cad);
  for (const field of REGISTRY_FIELDS) delete out[field];
  const extensions = out.extensions as Loose | undefined;
  if (extensions && typeof extensions === "object") {
    for (const key of REGISTRY_EXTENSIONS) delete extensions[key];
    if (!Object.keys(extensions).length) delete out.extensions;
  }
  return out;
}

/** Sets a field, or removes it when the form leaves it empty. */
function put(target: Loose, key: string, value: unknown): void {
  if (value === undefined) delete target[key];
  else target[key] = value;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The base CAD with only what the publisher changed on the form. A field the form shows in part keeps the rest: a new
 * first domain keeps the others, an endpoint keeps its identifier and the details the form has no field for, a
 * capability keeps its versions and definition link.
 */
function changedCad(form: RegisterForm, domains: Domains, baseCad: Loose): Record<string, unknown> {
  const base = declaredPart(baseCad);
  const before = fromCad(base, { level: "public" });
  const fresh = freshCad(form, domains);
  const cad: Loose = structuredClone(base);
  const changed = (field: keyof RegisterForm) => !same(form[field], before[field]);

  if (changed("name")) put(cad, "name", fresh.name);
  if (changed("description")) put(cad, "description", fresh.description);
  if (changed("publisher")) put(cad, "publisher", fresh.publisher === undefined ? undefined : { ...((base.publisher as Loose | undefined) ?? {}), ...(fresh.publisher as Loose) });
  if (changed("documentation")) {
    const rest = array(base.documentation).slice(1);
    const first = array(fresh.documentation)[0];
    put(cad, "documentation", first || rest.length ? [...(first ? [{ ...(array(base.documentation)[0] ?? {}), ...first }] : []), ...rest] : undefined);
  }
  if (changed("domainId")) {
    const chosen = array(fresh.domains)[0];
    const rest = array(base.domains).slice(1).filter((d) => d.id !== chosen?.id);
    cad.domains = [...(chosen ? [chosen] : []), ...rest];
  }

  const scope: Loose = { ...((base.scope as Loose | undefined) ?? {}) };
  const freshScope = fresh.scope as Loose;
  if (changed("covers")) put(scope, "description", freshScope.description);
  if (changed("notCovered")) put(scope, "limitations", freshScope.limitations);
  if (changed("boundaries")) put(scope, "boundaries", freshScope.boundaries);
  if (changed("resourceTypes")) put(scope, "resourceTypeIds", freshScope.resourceTypeIds);
  cad.scope = scope;

  const model: Loose = { ...((base.semanticModel as Loose | undefined) ?? {}) };
  const freshModel = fresh.semanticModel as Loose;
  if (changed("entryRef")) model.discovery = { ...((model.discovery as Loose | undefined) ?? {}), uri: (freshModel.discovery as Loose).uri };
  if (changed("definitions")) model.definitionCategories = freshModel.definitionCategories;

  if (changed("endpoints")) {
    const baseEndpoints = array(base.mcpEndpoints);
    const freshEndpoints = array(fresh.mcpEndpoints);
    cad.mcpEndpoints = form.endpoints.map((e, i) => {
      const was = baseEndpoints[i];
      const shown = before.endpoints[i];
      const next = freshEndpoints[i] as Loose;
      if (!was || !shown) return next;
      const out: Loose = { ...was };
      if (e.uri !== shown.uri) out.uri = next.uri;
      if (e.mcpVersions !== shown.mcpVersions || e.crpVersions !== shown.crpVersions) out.protocolVersions = next.protocolVersions;
      if (e.signIn !== shown.signIn) out.authentication = next.authentication;
      if (e.shared !== shown.shared || e.selector !== shown.selector) put(out, "authoritySelector", next.authoritySelector);
      return out;
    });
    const versionsChanged = form.endpoints.some((e, i) => e.mcpVersions !== before.endpoints[i]?.mcpVersions || e.crpVersions !== before.endpoints[i]?.crpVersions);
    if (versionsChanged || form.endpoints.length !== before.endpoints.length) cad.protocolSupport = fresh.protocolSupport;
    if (form.endpoints.length !== before.endpoints.length) {
      model.discovery = { ...((model.discovery as Loose | undefined) ?? {}), endpointIds: array(cad.mcpEndpoints).map((e) => e.endpointId) };
    }
  }
  cad.semanticModel = model;

  if (changed("capabilities")) {
    const supported = new Set(form.capabilities);
    const declared = new Map(array(base.capabilities).map((c) => [text(c.capabilityId), c]));
    cad.capabilities = CAPABILITIES.map((c) => ({ ...(declared.get(c.id) ?? { capabilityId: c.id }), supported: supported.has(c.id) }));
    // An endpoint names only capabilities the CAD supports (CAR section 24).
    cad.mcpEndpoints = array(cad.mcpEndpoints).map((e) => {
      if (!Array.isArray(e.capabilityIds)) return e;
      const kept = strings(e.capabilityIds).filter((id) => supported.has(id));
      const out: Loose = { ...e };
      put(out, "capabilityIds", kept.length ? kept : undefined);
      return out;
    });
  }
  return cad;
}

export function toVisibility(form: Pick<RegisterForm, "visibility" | "groups">): Visibility {
  return form.visibility === "groups" ? { level: "groups", groups: items(form.groups) } : { level: form.visibility };
}

type Loose = Record<string, unknown>;
const text = (value: unknown) => (typeof value === "string" ? value : "");
const array = (value: unknown): Loose[] => (Array.isArray(value) ? (value as Loose[]) : []);
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);

/** The form a saved draft fills in: everything the form can show, read leniently since a draft may be incomplete. */
export function fromCad(cad: Loose, visibility: Visibility): RegisterForm {
  const [, , namespace = "", shortId = ""] = text(cad.authorityId).split(":");
  const scope = (cad.scope ?? {}) as Loose;
  const model = (cad.semanticModel ?? {}) as Loose;
  const categories = strings(model.definitionCategories).join(",");
  const endpoints = array(cad.mcpEndpoints).map((e): EndpointForm => {
    const versions = (e.protocolVersions ?? {}) as Loose;
    const auth = (e.authentication ?? {}) as Loose;
    const scheme = auth.required === false ? "none" : (strings(auth.schemes)[0] ?? "oauth2");
    const selector = (e.authoritySelector ?? undefined) as Loose | undefined;
    return {
      uri: text(e.uri),
      mcpVersions: strings(versions.mcp).join(", "),
      crpVersions: strings(versions.crp).join(", "),
      signIn: (SIGN_IN.find((s) => s.value === scheme)?.value ?? "oauth2") as EndpointForm["signIn"],
      shared: Boolean(selector),
      selector: text(selector?.parameter),
    };
  });
  return {
    name: text(cad.name),
    publisher: text((cad.publisher as Loose | undefined)?.name),
    namespace,
    shortId,
    description: text(cad.description),
    documentation: text(array(cad.documentation)[0]?.uri),
    domainId: text(array(cad.domains)[0]?.id),
    covers: text(scope.description),
    notCovered: strings(scope.limitations).join("\n"),
    boundaries: array(scope.boundaries).map((b) => text(b.value)).filter(Boolean).join("\n"),
    resourceTypes: strings(scope.resourceTypeIds).join("\n"),
    endpoints: endpoints.length ? endpoints : [emptyEndpoint()],
    entryRef: text((model.discovery as Loose | undefined)?.uri),
    definitions: DEFINITION_SETS.find((d) => d.value === categories)?.value ?? DEFINITION_SETS[0].value,
    capabilities: array(cad.capabilities).filter((c) => c.supported === true).map((c) => text(c.capabilityId)),
    visibility: visibility.level,
    groups: (visibility.groups ?? []).join(", "),
  };
}
