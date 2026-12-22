import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StatusBadge } from "@/components/common/status/StatusBadge";
import { NotVerified, VerifiedMark } from "@/components/common/status/VerifiedMark";
import { OperationBadge, RegistrationBadge } from "@/components/registry/AuthorityStatusBadges";

describe("StatusBadge", () => {
  it("always shows the word, with a dot in the tone's colour", () => {
    const { container } = render(<StatusBadge label="Deprecated" tone="attention" />);
    expect(screen.getByText("Deprecated")).toBeInTheDocument();
    const dot = container.querySelector("[data-tone]");
    expect(dot).toHaveAttribute("data-tone", "attention");
    expect(dot).toHaveClass("bg-attention");
    expect(dot).toHaveAttribute("aria-hidden", "true");
  });

  it("has no dot without a tone", () => {
    const { container } = render(<StatusBadge label="Version 4" />);
    expect(screen.getByText("Version 4")).toBeInTheDocument();
    expect(container.querySelector("[data-tone]")).toBeNull();
  });

  it("maps registration and operation states to the board's words and tones", () => {
    const { container } = render(
      <>
        <RegistrationBadge status="withdrawn" />
        <OperationBadge status="unavailable" />
      </>,
    );
    expect(screen.getByText("Withdrawn")).toBeInTheDocument();
    expect(screen.getByText("Unavailable")).toBeInTheDocument();
    expect([...container.querySelectorAll("[data-tone]")].map((dot) => dot.getAttribute("data-tone"))).toEqual(["neutral", "attention"]);
  });
});

describe("VerifiedMark", () => {
  it("names the date and the basis", () => {
    render(<VerifiedMark verifiedAt="2026-11-12T15:10:00Z" basis="Control of the namespace, by DNS record" />);
    expect(screen.getByText("Verified 12 Nov 2026")).toBeInTheDocument();
    expect(screen.getByText("Control of the namespace, by DNS record")).toBeInTheDocument();
  });

  it("puts the claim first and the date under it when given a title", () => {
    render(<VerifiedMark title="Publisher identity" verifiedAt="2026-11-12T15:10:00Z" />);
    expect(screen.getByText("Publisher identity")).toBeInTheDocument();
    expect(screen.getByText("Verified 12 Nov 2026")).toBeInTheDocument();
  });

  it("says not verified without a shield", () => {
    const { container } = render(<NotVerified />);
    expect(screen.getByText("Not verified")).toBeInTheDocument();
    expect(container.querySelector("svg")).toBeNull();
  });
});
