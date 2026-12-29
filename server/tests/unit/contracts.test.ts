import { describe, expect, it } from "vitest";
import { Contracts } from "../../src/lib/contracts.js";

const contracts = Contracts.instance();

describe("Contracts: operations", () => {
  it("loads every operation in the OpenAPI file", () => {
    expect(contracts.allOperations()).toHaveLength(31);
  });

  it("converts contract paths to Express paths", () => {
    expect(contracts.operation("getAuthority").expressPath).toBe("/v1/authorities/:authorityId");
    expect(contracts.operation("revokeVerification").expressPath).toBe("/v1/authorities/:authorityId/verifications/:verificationId");
  });

  it.each([
    ["listAuthorities", "reader", true],
    ["listDomains", "reader", true],
    ["createDraft", "publisher", false],
    ["approveDraft", "reviewer", false],
    ["addNamespace", "administrator", false],
    ["putSettings", "administrator", false],
  ] as const)("%s needs %s (anonymous allowed: %s)", (operationId, role, anonymous) => {
    const op = contracts.operation(operationId);
    expect(op.minimumRole).toBe(role);
    expect(op.allowsAnonymous).toBe(anonymous);
  });

  it("refuses an operation the contract does not have", () => {
    expect(() => contracts.operation("noSuchOperation")).toThrow(/no operation/);
  });
});

describe("Contracts: request checks", () => {
  it("coerces query text and fills defaults", () => {
    const check = contracts.parameterValidator("listAuthorities", "query");
    const result = check({ limit: "10", registration: "withdrawn" });
    expect(result).toEqual({ ok: true, value: { limit: 10, registration: ["withdrawn"], sort: "name" } });
    expect(check({})).toEqual({ ok: true, value: { limit: 25, sort: "name" } });
  });

  it("refuses values outside the contract and unknown query parameters", () => {
    const check = contracts.parameterValidator("listAuthorities", "query");
    const result = check({ limit: "0", colour: "red" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.map((i) => i.path).sort()).toEqual(["/query/colour", "/query/limit"]);
    }
  });

  it("checks path parameters against referenced schemas", () => {
    const check = contracts.parameterValidator("getAuthority", "path");
    expect(check({ authorityId: "urn:car:acme.example:architecture" }).ok).toBe(true);
    expect(check({ authorityId: "not-a-urn" }).ok).toBe(false);
  });

  it("requires headers the contract requires, by lower-case name", () => {
    const check = contracts.parameterValidator("saveDraft", "header");
    expect(check({ "if-match": '"3"' }).ok).toBe(true);
    const missing = check({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.issues[0]?.path).toBe("/header/if-match");
  });

  it("checks bodies strictly, without coercion", () => {
    const check = contracts.bodyValidator("returnDraft");
    expect(check({ note: "Add the limitations." }).ok).toBe(true);
    const empty = check({});
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.issues[0]).toEqual({ path: "/body/note", message: "must have required property 'note'" });
    expect(check({ note: 5 }).ok).toBe(false);
  });

  it("checks named schemas such as CadInput", () => {
    const check = contracts.schemaValidator("Visibility");
    expect(check({ level: "groups", groups: ["architects"] }).ok).toBe(true);
    expect(check({ level: "everyone" }).ok).toBe(false);
  });

  it("checks authority identifiers: a lower-case domain, then a name of letters of either case, digits, - and _", () => {
    const check = contracts.schemaValidator("AuthorityId");
    for (const id of [
      "urn:car:acme.example:architecture",
      "urn:car:rkito.com:7dfF8O6mC0Sy4-tmOzjyx-steering",
      "urn:car:rkito.com:_o42_",
      "urn:car:rkito.com:Q",
      "urn:car:rkito.com:-tmOzjyx-steering",
      `urn:car:rkito.com:A${"b".repeat(62)}Z`,
    ]) {
      expect(check(id).ok, id).toBe(true);
    }
    for (const id of [
      "urn:car:rkito.com:7dfF8O6mC0Sy4 tmOzjyx-steering",
      "urn:car:rkito.com:steering.v2",
      "urn:car:rkito.com:steering~2",
      "urn:car:rkito.com:org:steering",
      "urn:car:rkito.com:-",
      "urn:car:rkito.com:steering-",
      "urn:car:rkito.com:",
      `urn:car:rkito.com:A${"b".repeat(63)}Z`,
      "urn:cad:rkito.com:steering",
      "URN:CAR:rkito.com:steering",
      "urn:car:Rkito.com:steering",
      "urn:car:rkito_com:steering",
    ]) {
      expect(check(id).ok, id).toBe(false);
    }
  });

  it("checks response bodies for contract tests", () => {
    const check = contracts.responseValidator("listDomains", 200);
    expect(check({ items: [{ id: "urn:car:domain:architecture", name: "Architecture", description: "Decisions", authorityCount: 2 }], completeness: "complete" }).ok).toBe(true);
    expect(check({ items: [] }).ok).toBe(false);
  });

  it("knows the problem schema shared by error responses", () => {
    const check = contracts.responseValidator("getAuthority", 404);
    expect(check({ type: "about:blank", title: "Not found", status: 404, carCode: "authority-not-found", retryable: false }).ok).toBe(true);
  });
});

describe("Contracts: MCP tools", () => {
  it("loads the four tools", () => {
    expect(contracts.allTools().map((t) => t.name).sort()).toEqual(["ca_describe", "ca_discover", "ca_endpoints", "ca_list_domains"]);
  });

  it("checks tool input against the specification: one criterion at least, nothing unknown", () => {
    const check = contracts.toolValidator("ca_discover", "input");
    expect(check({ textQuery: "security" })).toEqual({ ok: true, value: { textQuery: "security" } });
    expect(check({}).ok).toBe(false);
    expect(check({ page: { pageSize: 5 } }).ok).toBe(false);
    expect(check({ textQuery: "security", rank: true }).ok).toBe(false);
    expect(check({ domains: ["not a uri"] }).ok).toBe(false);
  });

  it("resolves the specification's schemas from contracts/schemas by their $id", () => {
    expect(contracts.schemaIds()).toHaveLength(11);
    // The seven provider provisioning schemas (CAR 14.11) are loaded, and listed only for a host that offers provisioning.
    const provisioning = contracts.schemaIds({ provisioning: true }).filter((id) => !contracts.schemaIds().includes(id));
    expect(provisioning).toHaveLength(7);
    expect(provisioning.every((id) => id.startsWith("https://contextauthorityregistry.org/schemas/provider-provisioning/0.12/"))).toBe(true);
    expect(contracts.specValidator("https://contextauthorityregistry.org/schemas/provider-provisioning/0.12/metadata.schema.json")({}).ok).toBe(false);
    expect(contracts.schemaIds()).toContain("https://contextauthorityregistry.org/schemas/cad/0.12/cad.schema.json");
    const output = contracts.toolValidator("ca_discover", "output");
    expect(output({ results: [], page: { pageSize: 25, hasMore: false } }).ok).toBe(true);
    // hasMore true requires nextCursor (CAR 13.9.7).
    expect(output({ results: [], page: { pageSize: 25, hasMore: true } }).ok).toBe(false);
  });
});
