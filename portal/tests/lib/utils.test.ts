import { describe, expect, it } from "vitest";
import { cn } from "@/lib/utils";

describe("cn", () => {
  it("keeps the board's text sizes beside a text colour", () => {
    expect(cn("text-small text-muted-foreground")).toBe("text-small text-muted-foreground");
    expect(cn("text-code", "text-muted-foreground")).toBe("text-code text-muted-foreground");
  });

  it("still lets a later class of the same kind win", () => {
    expect(cn("px-2", "px-4")).toBe("px-4");
    expect(cn("text-small", "text-base")).toBe("text-base");
  });
});
