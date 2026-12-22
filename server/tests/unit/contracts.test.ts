import { describe, expect, it } from "vitest";
import { Contracts } from "../../src/lib/contracts.js";

const contracts = Contracts.instance();

describe("Contracts: operations", () => {
  it("loads every operation in the OpenAPI file", () => {
    expect(contracts.allOperations()).toHaveLength(28);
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

  it("checks response bodies for contract tests", () => {
    const check = contracts.responseValidator("listDomains", 200);
    expect(check({ items: [{ id: "architecture", name: "Architecture", authorityCount: 2 }], completeness: "complete" }).ok).toBe(true);
    expect(check({ items: [] }).ok).toBe(false);
  });

  it("knows the problem schema shared by error responses", () => {
    const check = contracts.responseValidator("getAuthority", 404);
    expect(check({ type: "about:blank", title: "Not found", status: 404 }).ok).toBe(true);
  });
});

describe("Contracts: MCP tools", () => {
  it("loads the four tools", () => {
    expect(contracts.allTools().map((t) => t.name).sort()).toEqual(["ca_describe", "ca_discover", "ca_endpoints", "ca_list_domains"]);
  });

  it("fills tool input defaults and refuses unknown arguments", () => {
    const check = contracts.toolValidator("ca_discover", "input");
    expect(check({})).toEqual({ ok: true, value: { registration: ["active", "deprecated"], limit: 25 } });
    expect(check({ rank: true }).ok).toBe(false);
  });
});
