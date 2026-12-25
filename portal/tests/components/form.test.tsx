import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FormField, SwitchField } from "@/components/common/form/FormField";
import { Input } from "@/components/ui/input";

describe("FormField", () => {
  it("labels its field and describes it with the hint", () => {
    render(<FormField label="Issuer" hint="The provider's address.">{(p) => <Input {...p} defaultValue="https://sso.example" />}</FormField>);
    const field = screen.getByLabelText("Issuer");
    expect(field).toHaveValue("https://sso.example");
    expect(field).toHaveAccessibleDescription("The provider's address.");
  });

  it("gives no description without a hint", () => {
    render(<FormField label="Client id">{(p) => <Input {...p} />}</FormField>);
    expect(screen.getByLabelText("Client id")).not.toHaveAttribute("aria-describedby");
  });
});

describe("SwitchField", () => {
  it("is a labelled checkbox that says what it does, and reports each change", () => {
    const onChange = vi.fn();
    render(<SwitchField label="Review drafts" hint="Drafts wait for a reviewer." checked={false} onChange={onChange} />);
    const box = screen.getByRole("checkbox", { name: "Review drafts" });
    expect(box).not.toBeChecked();
    expect(box).toHaveAccessibleDescription("Drafts wait for a reviewer.");
    fireEvent.click(box);
    expect(onChange).toHaveBeenCalledWith(true);
  });
});
