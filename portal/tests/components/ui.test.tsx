import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Pager } from "@/components/common/data/Pager";
import { Input } from "@/components/ui/input";

describe("Input", () => {
  it("rings a date field when any of its parts has keyboard focus (WCAG 2.4.7)", () => {
    render(
      <>
        <Input aria-label="When" type="date" />
        <Input aria-label="What" />
      </>,
    );
    expect(screen.getByLabelText("When").className).toContain("focus-within:ring-[3px]");
    expect(screen.getByLabelText("What").className).not.toContain("focus-within:");
    expect(screen.getByLabelText("What").className).toContain("focus-visible:ring-[3px]");
  });
});

describe("Pager", () => {
  it("counts what is shown of the total, and offers only the moves there are", () => {
    render(<Pager shown={50} total={137} noun={["entry", "entries"]} onNext={() => undefined} />);
    expect(screen.getByText("50 of 137 entries")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next" })).toBeEnabled();
  });
});
