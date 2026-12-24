import { describe, expect, it } from "vitest";
import { changeField, changeValue } from "@/lib/cad-changes";

describe("What a change shows (F14)", () => {
  it("names fields as the Register form does, the longest known path first", () => {
    expect(changeField("/scope/limitations")).toBe("Does not cover");
    expect(changeField("/scope")).toBe("Scope");
    expect(changeField("/protocolSupport/mcp")).toBe("MCP versions");
    expect(changeField("/semanticModel/discovery")).toBe("CRP entry reference");
    expect(changeField("/semanticModel/protocol")).toBe("Semantic model");
    expect(changeField("/extensions/car:definitionIndex")).toBe("Definition index");
    expect(changeField("/resourceReferences/0~1x")).toBe("resourceReferences / 0/x");
  });

  it("reads endpoints as a count, with the addresses added or removed", () => {
    const change = { path: "/mcpEndpoints", before: [{ uri: "https://a" }], after: [{ uri: "https://a" }, { uri: "https://b" }] };
    expect(changeValue(change, "before")).toEqual([{ text: "1 endpoint" }]);
    expect(changeValue(change, "after")).toEqual([{ text: "2 endpoints" }, { text: "+ https://b", note: true }]);
    expect(changeValue({ path: "/mcpEndpoints", before: [{ uri: "https://a" }], after: [{ uri: "https://c" }] }, "before")).toEqual([{ text: "1 endpoint" }, { text: "− https://a", note: true }]);
  });

  it("puts each item of a list on its own line, and leaves a missing side empty", () => {
    expect(changeValue({ path: "/scope/limitations", before: ["Contract terms.", "Supplier risk ratings."] }, "before")).toEqual([{ text: "Contract terms." }, { text: "Supplier risk ratings." }]);
    expect(changeValue({ path: "/scope/limitations", after: [] }, "after")).toEqual([{ text: "None" }]);
    expect(changeValue({ path: "/domains", after: [{ id: "a", name: "Legal" }, { id: "b", name: "Data" }] }, "after")).toEqual([{ text: "Legal" }, { text: "Data" }]);
    expect(changeValue({ path: "/name", after: "B" }, "before")).toEqual([]);
    expect(changeValue({ path: "/publisher", after: { name: "Acme" } }, "after")).toEqual([{ text: '{"name":"Acme"}' }]);
  });
});
