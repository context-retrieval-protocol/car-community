import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MENU } from "@/app/menu";
import { AppShell } from "@/components/common/layout/AppShell";
import { PageHeader } from "@/components/common/layout/PageHeader";
import { Section } from "@/components/common/layout/Section";
import { Breadcrumb } from "@/components/common/navigation/Breadcrumb";
import { TabsNav } from "@/components/common/navigation/TabsNav";
import { renderWithRouter } from "../support/render";
import { viewport } from "../support/setup";

describe("PageHeader", () => {
  it("shows title, identifier, description, badges and actions", () => {
    render(<PageHeader title="Authorities" identifier="urn:car:x" description="Find who controls it." badges={<span>Active</span>} actions={<button type="button">Act</button>} />);
    expect(screen.getByRole("heading", { level: 1, name: "Authorities" })).toBeInTheDocument();
    expect(screen.getByText("urn:car:x")).toBeInTheDocument();
    expect(screen.getByText("Find who controls it.")).toBeInTheDocument();
    expect(screen.getByText("Active")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Act" })).toBeInTheDocument();
  });
});

describe("Section", () => {
  it("is a titled section with its explanation", () => {
    render(
      <Section title="Claims" description="Only the right-hand column has been checked.">
        <p>body</p>
      </Section>,
    );
    expect(screen.getByRole("heading", { level: 2, name: "Claims" })).toBeInTheDocument();
    expect(screen.getByText("Only the right-hand column has been checked.")).toBeInTheDocument();
  });
});

describe("Breadcrumb", () => {
  it("links up and marks where you are", () => {
    renderWithRouter(<Breadcrumb parent={{ to: "/", label: "Authorities" }} current="Enterprise Architecture Authority" />);
    const trail = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(trail).getByRole("link", { name: "Authorities" })).toHaveAttribute("href", "/");
    expect(within(trail).getByText("Enterprise Architecture Authority")).toHaveAttribute("aria-current", "page");
  });
});

describe("TabsNav", () => {
  const tabs = [
    { to: "/a/x", label: "Overview", end: true },
    { to: "/a/x/endpoints", label: "Endpoints" },
  ];

  it("renders tabs as links and marks the current one", () => {
    renderWithRouter(<TabsNav label="Authority" tabs={tabs} />, "/a/x/endpoints");
    const nav = screen.getByRole("navigation", { name: "Authority" });
    expect(within(nav).getByRole("link", { name: "Endpoints" })).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: "Overview" })).not.toHaveAttribute("aria-current");
  });

  it("marks the first tab only on its own address", () => {
    renderWithRouter(<TabsNav label="Authority" tabs={tabs} />, "/a/x");
    expect(screen.getByRole("link", { name: "Overview" })).toHaveAttribute("aria-current", "page");
  });
});

describe("AppShell", () => {
  it("lists the menu and marks the current page, Authorities included under an authority's address", () => {
    renderWithRouter(
      <AppShell title="Context Authority Registry" sections={MENU}>
        <p>page</p>
      </AppShell>,
      "/authorities/urn%3Acar%3Ax/history",
    );
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(within(nav).getAllByRole("link").map((link) => link.textContent)).toEqual(["Authorities", "Domains", "Connect an agent"]);
    expect(within(nav).getByRole("link", { name: "Authorities" })).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: "Domains" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("main")).toHaveTextContent("page");
  });

  it("on a phone, keeps the menu in a sheet behind the menu button", () => {
    viewport.phone = true;
    renderWithRouter(
      <AppShell title="Context Authority Registry" sections={MENU}>
        <p>page</p>
      </AppShell>,
      "/domains",
    );
    expect(screen.queryByRole("navigation", { name: "Main" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    const sheet = screen.getByRole("dialog", { name: "Menu" });
    expect(within(sheet).getByRole("link", { name: "Domains" })).toHaveAttribute("aria-current", "page");
    fireEvent.click(within(sheet).getByRole("link", { name: "Connect an agent" }));
    expect(screen.queryByRole("dialog", { name: "Menu" })).toBeNull();
  });
});
