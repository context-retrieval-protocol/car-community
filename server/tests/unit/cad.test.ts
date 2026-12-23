import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { domainUri, isUpgraded, NOT_DECLARED, upgradeCad } from "../../src/lib/cad/cad-upgrade.js";
import { CAD_SCHEMA_ID, CAPABILITY, DeclaredCad, REGISTRY_FIELDS } from "../../src/lib/cad/declared-cad.js";
import { Contracts } from "../../src/lib/contracts.js";

const contracts = Contracts.instance();
const here = dirname(fileURLToPath(import.meta.url));
const read = (dir: string) =>
  readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => [f, JSON.parse(readFileSync(join(dir, f), "utf8")) as { cad: Record<string, unknown> }] as const);
const examples = read(join(here, "..", "..", "..", "examples", "authorities"));
const before = read(join(here, "..", "fixtures", "cad-before-0.10"));

type Cad = Record<string, unknown> & {
  scope: Record<string, unknown>;
  semanticModel: Record<string, unknown>;
  capabilities: { capabilityId: string; supported: boolean }[];
  mcpEndpoints: Record<string, unknown>[];
};
const example = (): Cad => structuredClone(examples[0]![1].cad) as Cad;
const issuesOf = (cad: unknown) => DeclaredCad.check(contracts, cad);
const paths = (cad: unknown) => issuesOf(cad).map((i) => i.path);

describe("DeclaredCad", () => {
  it.each(examples)("accepts the example %s", (_file, entry) => {
    expect(issuesOf(entry.cad)).toEqual([]);
  });

  it("checks against the specification's own CAD schema", () => {
    expect(contracts.schemaIds()).toContain(CAD_SCHEMA_ID);
    // The specification's example (section 8.6) passes once the registry's fields are taken out.
    const spec = JSON.parse(readFileSync(join(here, "..", "..", "..", "contracts", "schemas", "cad.schema.json"), "utf8"));
    expect(spec.required).toEqual(expect.arrayContaining(["authorityId", "capabilities", "semanticModel", "version", "status"]));
  });

  it.each(["authorityId", "name", "description", "domains", "scope", "semanticModel", "capabilities", "mcpEndpoints", "protocolSupport"])(
    "refuses a CAD without %s",
    (field) => {
      const cad = example();
      delete cad[field];
      expect(paths(cad)).toContain(`/${field}`);
    },
  );

  it.each(REGISTRY_FIELDS)("refuses %s from a publisher: only the registry writes it", (field) => {
    expect(paths({ ...example(), [field]: field === "status" ? { registration: "active", operation: "available" } : "1" })).toContain(`/${field}`);
  });

  it("refuses the registry's own extensions from a publisher, and unnamespaced ones", () => {
    expect(paths({ ...example(), extensions: { "car:replacedBy": "urn:car:acme.example:b" } })).toEqual(["/extensions/car:replacedBy"]);
    expect(issuesOf({ ...example(), extensions: { plain: 1 } }).length).toBeGreaterThan(0);
  });

  it("refuses unknown properties on the core CAD (CAR 8.5)", () => {
    expect(paths({ ...example(), origin: { type: "direct" } })).toContain("/origin");
  });

  const refusals: [string, (cad: Cad) => unknown, string][] = [
    ["the scope without resource types", (c: Cad) => delete c.scope.resourceTypeIds, "/scope/resourceTypeIds"],
    ["a resource type that is not a URI", (c: Cad) => (c.scope.resourceTypeIds = ["policy"]), "/scope/resourceTypeIds/0"],
    ["a domain without a description", (c: Cad) => delete (c.domains as Record<string, unknown>[])[0]!.description, "/domains/0/description"],
    ["a domain identifier that is not a URI", (c: Cad) => ((c.domains as Record<string, unknown>[])[0]!.id = "security"), "/domains/0/id"],
    ["a protocol other than CRP", (c: Cad) => (c.semanticModel.protocol = "REST"), "/semanticModel/protocol"],
    ["an unknown definition category", (c: Cad) => (c.semanticModel.definitionCategories = ["widget"]), "/semanticModel/definitionCategories/0"],
    ["an unknown selector location", (c: Cad) => (c.mcpEndpoints[0]!.authoritySelector = { parameter: "x", location: "cookie" }), "/mcpEndpoints/0/authoritySelector/location"],
    ["an unknown endpoint status", (c: Cad) => (c.mcpEndpoints[0]!.status = "up"), "/mcpEndpoints/0/status"],
    ["an endpoint without an identifier", (c: Cad) => delete c.mcpEndpoints[0]!.endpointId, "/mcpEndpoints/0/endpointId"],
  ];
  it.each(refusals)("refuses %s", (_name, change, path) => {
    const cad = example();
    change(cad);
    expect(paths(cad)).toContain(path);
  });

  it.each([CAPABILITY.graph, CAPABILITY.intent])("requires %s to be declared, supported or not (CAR 24)", (id) => {
    const cad = example();
    cad.capabilities = cad.capabilities.filter((c) => c.capabilityId !== id);
    expect(paths(cad)).toContain("/capabilities");
  });

  it("requires canonical capability identifiers, each declared once", () => {
    const cad = example();
    cad.capabilities.push({ capabilityId: "urn:example:capability:search", supported: true });
    expect(paths(cad)).toContain(`/capabilities/${cad.capabilities.length - 1}/capabilityId`);
    const twice = example();
    twice.capabilities.push({ ...twice.capabilities.find((c) => c.capabilityId === CAPABILITY.graph)!, supported: !twice.capabilities.find((c) => c.capabilityId === CAPABILITY.graph)!.supported });
    expect(paths(twice)).toContain(`/capabilities/${twice.capabilities.length - 1}/capabilityId`);
  });

  it("requires an endpoint's capabilities to be ones the CAD declares as supported (CAR 24)", () => {
    const cad = example();
    const unsupported = cad.capabilities.find((c) => !c.supported) ?? cad.capabilities[0]!;
    unsupported.supported = false;
    cad.mcpEndpoints[0]!.capabilityIds = [unsupported.capabilityId];
    expect(paths(cad)).toEqual(["/mcpEndpoints/0/capabilityIds/0"]);
  });
});

describe("upgradeCad (CADs stored before CAR schema 0.10)", () => {
  it.each(before)("turns %s into a CAD the specification accepts", (_file, entry) => {
    const upgraded = upgradeCad(entry.cad);
    expect(issuesOf(upgraded)).toEqual([]);
    expect(isUpgraded(upgraded)).toBe(true);
  });

  it.each(before)("leaves %s alone once converted", (_file, entry) => {
    const once = upgradeCad(entry.cad);
    expect(upgradeCad(once)).toBe(once);
  });

  it("keeps identity, names and protocol support as they were", () => {
    const [, entry] = before.find(([f]) => f === "acme-security.json")!;
    const upgraded = upgradeCad(entry.cad);
    for (const field of ["authorityId", "name", "description", "protocolSupport"]) expect(upgraded[field]).toEqual(entry.cad[field]);
  });

  it("declares nothing as supported that the earlier form did not say", () => {
    const upgraded = upgradeCad(before[0]![1].cad) as Cad;
    expect(upgraded.capabilities).toEqual([
      { capabilityId: CAPABILITY.graph, supported: false, limitations: [NOT_DECLARED] },
      { capabilityId: CAPABILITY.intent, supported: false, limitations: [NOT_DECLARED] },
    ]);
  });

  it("makes domain and definition identifiers URIs, and moves the index to its extension", () => {
    expect(domainUri("security")).toBe("urn:car:domain:security");
    expect(domainUri("urn:example:domain:x")).toBe("urn:example:domain:x");
    const [, entry] = before.find(([f]) => f === "acme-security.json")!;
    const upgraded = upgradeCad(entry.cad) as Cad & { extensions: Record<string, { id: string }[]> };
    expect(upgraded.scope.resourceTypeIds).toEqual(["urn:car:acme.example:security:acme.security-policy"]);
    expect(upgraded.extensions["car:definitionIndex"]!.map((e) => e.id)).toEqual(["urn:car:acme.example:security:acme.security-policy"]);
    expect(upgraded.semanticModel).toEqual({
      protocol: "CRP",
      discovery: { uri: "crp://acme.example/security", endpointIds: ["primary"] },
      definitionCategories: ["resource-type"],
    });
  });

  it("says so where the earlier form declared no resource types", () => {
    const [, entry] = before.find(([f]) => f === "globex-payments.json")!;
    expect((upgradeCad(entry.cad) as Cad).scope.resourceTypeIds).toEqual(["urn:car:globex.example:payments:resource-types-not-declared"]);
  });

  it("carries endpoints over: versions, authentication, scopes and the shared-endpoint selector", () => {
    const [, entry] = before.find(([f]) => f === "globex-data-governance.json")!;
    const endpoint = (upgradeCad(entry.cad) as Cad).mcpEndpoints[0]!;
    const old = (entry.cad.mcpEndpoints as Record<string, unknown>[])[0] as { id: string; selector: { name: string; value: string } };
    expect(endpoint.endpointId).toBe(old.id);
    expect(endpoint.authoritySelector).toEqual({
      parameter: old.selector.name,
      location: "header",
      description: `Set ${old.selector.name} to ${old.selector.value} to reach this authority.`,
    });
    const none = upgradeCad({ ...before[0]![1].cad, mcpEndpoints: [{ id: "p", uri: "https://x.example/mcp", transport: "streamable-http", authentication: { type: "none" } }] }) as Cad;
    expect(none.mcpEndpoints[0]!.authentication).toEqual({ required: false });
  });

  it("rewrites extension keys to the prefix:name form", () => {
    const upgraded = upgradeCad({ ...before[0]![1].cad, extensions: { "acme.example/team": "core" } }) as Cad & { extensions: Record<string, unknown> };
    expect(upgraded.extensions["acme.example:team"]).toBe("core");
    expect(upgraded.extensions).not.toHaveProperty("acme.example/team");
  });
});
