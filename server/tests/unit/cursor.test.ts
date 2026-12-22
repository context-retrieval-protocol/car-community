import { describe, expect, it } from "vitest";
import { Cursor, toPage } from "../../src/lib/cursor.js";
import { RegistryError } from "../../src/lib/errors.js";

describe("Cursor", () => {
  it("round-trips the sort key for the same query", () => {
    const cursor = Cursor.encode("q1", ["Architecture", 42]);
    expect(Cursor.decode(cursor, "q1")).toEqual(["Architecture", 42]);
  });

  it("refuses a cursor from another query", () => {
    const cursor = Cursor.encode("q1", ["a"]);
    expect(() => Cursor.decode(cursor, "q2")).toThrow(RegistryError);
  });

  it.each(["not base64 json", Buffer.from('{"v":2,"q":"q1","k":[]}').toString("base64url"), Buffer.from('{"v":1,"q":"q1","k":[{}]}').toString("base64url")])(
    "refuses a malformed cursor: %s",
    (cursor) => {
      expect(() => Cursor.decode(cursor, "q1")).toThrow(/cursor is not valid/);
    },
  );
});

describe("toPage", () => {
  const options = { queryKey: "q", keyOf: (n: number) => [n], map: (n: number) => ({ n }) };

  it("is complete, without a cursor, when no extra row came back", () => {
    expect(toPage([1, 2], 2, options)).toEqual({ items: [{ n: 1 }, { n: 2 }], completeness: "complete" });
  });

  it("is partial, with a cursor after the last kept row, when the extra row came back", () => {
    const page = toPage([1, 2, 3], 2, { ...options, total: 7 });
    expect(page.items).toEqual([{ n: 1 }, { n: 2 }]);
    expect(page.completeness).toBe("partial");
    expect(page.total).toBe(7);
    expect(Cursor.decode(page.nextCursor ?? "", "q")).toEqual([2]);
  });
});
