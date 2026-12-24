import { describe, expect, it } from "vitest";
import { cadChanges } from "../../src/lib/cad-diff.js";
import { DeclaredCad } from "../../src/lib/cad/declared-cad.js";
import { VisibilitySetting } from "../../src/lib/visibility-setting.js";

describe("cadChanges (F14)", () => {
  it("compares objects field by field and lists whole, sorted by path", () => {
    const before = { name: "A", scope: { description: "x", limitations: ["a"] }, mcpEndpoints: [{ uri: "https://a" }], same: { k: 1 } };
    const after = { name: "B", scope: { description: "x", limitations: ["a", "b"] }, mcpEndpoints: [{ uri: "https://a" }, { uri: "https://b" }], same: { k: 1 } };
    expect(cadChanges(before, after)).toEqual([
      { path: "/mcpEndpoints", before: [{ uri: "https://a" }], after: [{ uri: "https://a" }, { uri: "https://b" }] },
      { path: "/name", before: "A", after: "B" },
      { path: "/scope/limitations", before: ["a"], after: ["a", "b"] },
    ]);
  });

  it("leaves out before for an added field and after for a removed one", () => {
    expect(cadChanges({ documentation: "https://d" }, { extensions: { a: 1 } })).toEqual([
      { path: "/documentation", before: "https://d" },
      { path: "/extensions", after: { a: 1 } },
    ]);
  });

  it("escapes / and ~ in keys as JSON Pointer does", () => {
    expect(cadChanges({ extensions: { "car:a/b~c": 1 } }, { extensions: { "car:a/b~c": 2 } })).toEqual([{ path: "/extensions/car:a~1b~0c", before: 1, after: 2 }]);
  });

  it("finds nothing between equal CADs", () => {
    expect(cadChanges({ a: { b: [1] } }, { a: { b: [1] } })).toEqual([]);
  });
});

describe("DeclaredCad.declared (decision 18)", () => {
  it("sets aside every field and extension only the registry writes, and names them", () => {
    const { cad, ignored } = DeclaredCad.declared({
      authorityId: "urn:car:a.example:x",
      version: "3",
      status: {},
      verification: {},
      createdAt: "t",
      updatedAt: "t",
      extensions: { "car:replacedBy": "urn:car:a.example:y", "car:plannedWithdrawal": "2027-01-01", "car:definitionIndex": [] },
    });
    expect(cad).toEqual({ authorityId: "urn:car:a.example:x", extensions: { "car:definitionIndex": [] } });
    expect(ignored).toEqual(["version", "status", "verification", "createdAt", "updatedAt", "extensions.car:replacedBy", "extensions.car:plannedWithdrawal"]);
  });

  it("drops extensions left empty, and keeps a declared CAD as it is", () => {
    expect(DeclaredCad.declared({ name: "A", extensions: { "car:replacedBy": "x" } }).cad).toEqual({ name: "A" });
    expect(DeclaredCad.declared({ name: "A", extensions: { "x:y": 1 } })).toEqual({ cad: { name: "A", extensions: { "x:y": 1 } }, ignored: [] });
  });
});

describe("VisibilitySetting (F17)", () => {
  it("converts each level both ways, keeping groups only for groups", () => {
    expect(VisibilitySetting.toStored({ level: "signed-in" })).toEqual({ visibilityLevel: "signed_in", visibilityGroups: [] });
    expect(VisibilitySetting.toStored({ level: "public", groups: ["a"] } as never)).toEqual({ visibilityLevel: "public", visibilityGroups: [] });
    expect(VisibilitySetting.toStored({ level: "groups", groups: ["a", "a", "b"] })).toEqual({ visibilityLevel: "groups", visibilityGroups: ["a", "b"] });
    expect(VisibilitySetting.fromStored({ visibilityLevel: "signed_in", visibilityGroups: [] })).toEqual({ level: "signed-in" });
    expect(VisibilitySetting.fromStored({ visibilityLevel: "public", visibilityGroups: [] })).toEqual({ level: "public" });
    expect(VisibilitySetting.fromStored({ visibilityLevel: "groups", visibilityGroups: ["a"] })).toEqual({ level: "groups", groups: ["a"] });
  });
});
