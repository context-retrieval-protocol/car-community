import { describe, expect, it } from "vitest";
import { csvField } from "../../src/services/audit/audit.service.js";

describe("csvField", () => {
  it("quotes a field holding a comma, quote or line break, doubling its quotes", () => {
    expect(csvField("plain")).toBe("plain");
    expect(csvField("a,b")).toBe('"a,b"');
    expect(csvField('say "hi"')).toBe('"say ""hi"""');
    expect(csvField("two\nlines")).toBe('"two\nlines"');
  });

  it("defuses a field a spreadsheet would run as a formula", () => {
    for (const start of ["=", "+", "-", "@", "\t", "\r"]) expect(csvField(`${start}SUM(A1)`).startsWith(`'${start}`) || csvField(`${start}SUM(A1)`).startsWith(`"'${start}`)).toBe(true);
    expect(csvField("=HYPERLINK(1),x")).toBe(`"'=HYPERLINK(1),x"`);
  });
});
