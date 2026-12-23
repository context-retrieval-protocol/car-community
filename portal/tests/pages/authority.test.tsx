import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { description, problem } from "../support/fixtures";
import { FakeRegistry } from "../support/fake-registry";
import { renderRoute } from "../support/render";
import { viewport } from "../support/setup";

const ID = "urn:car:acme.example:architecture";
const PATH = `/authorities/${encodeURIComponent(ID)}`;
const ONE = /^\/v1\/authorities\/[^/]+$/;

const answering = (body: ReturnType<typeof description>) =>
  new FakeRegistry().on(ONE, (url) => (decodeURIComponent(url.pathname.split("/")[3] ?? "") === body.cad.authorityId ? { body } : undefined));

describe("Authority overview", () => {
  it("shows the header, the tabs as links, and each section of the board", async () => {
    renderRoute(PATH, answering(description()));
    expect(await screen.findByRole("heading", { level: 1, name: "Enterprise Architecture Authority" })).toBeInTheDocument();
    expect(document.title).toBe("Enterprise Architecture Authority · Context Authority Registry");
    for (const badge of ["Active", "Available", "Version 4"]) expect(screen.getByText(badge)).toBeInTheDocument();
    const tabs = screen.getByRole("navigation", { name: "Authority" });
    expect(within(tabs).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([PATH, `${PATH}/endpoints`, `${PATH}/semantic-model`, `${PATH}/history`, `${PATH}/description`]);
    expect(within(tabs).getByRole("link", { name: "Overview" })).toHaveAttribute("aria-current", "page");
    expect(within(screen.getByRole("navigation", { name: "Breadcrumb" })).getByRole("link", { name: "Authorities" })).toHaveAttribute("href", "/");

    expect(screen.getByText("Maintains approved architecture decisions, policies and standards for Acme.")).toBeInTheDocument();
    expect(screen.getAllByText("Does not cover HR, procurement or financial policies.")[0]).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Architecture" })).toHaveAttribute("href", "/?domain=urn%3Acar%3Adomain%3Aarchitecture");
    expect(screen.getByText("Everyone signed in to this registry")).toBeInTheDocument();
    expect(await screen.findByText("Registered here directly")).toBeInTheDocument();
    expect(screen.getByText("12 Nov 2026")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "docs.acme.example/architecture" })).toHaveAttribute("href", "https://docs.acme.example/architecture");
  });

  it("puts what the publisher declares beside what this registry verified, claim by claim", async () => {
    renderRoute(PATH, answering(description()));
    const table = await screen.findByRole("table", { name: "Claims" });
    const rows = within(table).getAllByRole("row").slice(1).map((row) => [...row.querySelectorAll("th, td")].map((cell) => cell.textContent));
    expect(rows).toEqual([
      ["Publisher identity", "Acme Architecture Office", "Verified 12 Nov 2026Control of the acme.example namespace, by DNS record"],
      ["Endpoint control", "1 endpoint", "Not verified"],
      ["Authority scope", "Architecture decisions, policies and standards approved by the Architecture Board.", "Not verified"],
      ["Authority identity", ID, "Not verified"],
    ]);
  });

  it("lists registration ownership only once it is verified, and shows the newest verification of a claim", async () => {
    const verified = (claim: "registration-ownership" | "publisher-identity", verifiedAt: string, basis: string) => ({ id: `${claim}-${verifiedAt}`, claim, basis, verifiedBy: "R", verifiedAt });
    renderRoute(
      PATH,
      answering(
        description(
          {},
          {
            verifications: [
              verified("publisher-identity", "2026-11-12T00:00:00Z", "Newer check"),
              verified("publisher-identity", "2026-01-01T00:00:00Z", "Older check"),
              verified("registration-ownership", "2026-11-01T00:00:00Z", "Owner proved control"),
            ],
          },
        ),
      ),
    );
    const table = await screen.findByRole("table", { name: "Claims" });
    expect(within(table).getByRole("rowheader", { name: "Registration ownership" })).toBeInTheDocument();
    expect(within(table).getByText("Newer check")).toBeInTheDocument();
    expect(within(table).queryByText("Older check")).toBeNull();
  });

  it("answers a missing or hidden authority with the same not-found page", async () => {
    renderRoute(`/authorities/${encodeURIComponent("urn:car:acme.example:payroll")}`, new FakeRegistry());
    expect(await screen.findByRole("heading", { level: 1, name: "Authority not found" })).toBeInTheDocument();
    expect(screen.getByText("urn:car:acme.example:payroll")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to authorities" })).toHaveAttribute("href", "/");
    expect(screen.queryByRole("navigation", { name: "Authority" })).toBeNull();
    expect(document.title).toBe("Authority not found · Context Authority Registry");
  });

  it("shows any other failure with a retry, not as not found", async () => {
    let calls = 0;
    renderRoute(PATH, new FakeRegistry().on(ONE, () => (++calls === 1 ? { status: 500, body: problem(500, "The registry failed.") } : { body: description() })));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The registry failed.");
    expect(screen.queryByText("Authority not found")).toBeNull();
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Enterprise Architecture Authority" })).toBeInTheDocument();
  });

  it("on a phone, follows the phone board: back link, scope, claims as a list and the endpoint to copy", async () => {
    viewport.phone = true;
    renderRoute(PATH, answering(description()));
    await screen.findByRole("heading", { level: 1, name: "Enterprise Architecture Authority" });
    expect(screen.getAllByRole("link", { name: "Authorities" }).some((link) => link.getAttribute("href") === "/")).toBe(true);
    expect(screen.getAllByText("Declared, not verified")).toHaveLength(3);
    expect(screen.getAllByText("Verified 12 Nov 2026").length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: "Copy address" })).toHaveLength(1);
    expect(screen.getByText("Finding an endpoint here does not grant access to it.")).toBeInTheDocument();
  });
});

describe("Withdrawn authority", () => {
  const withdrawn = description({
    authorityId: "urn:car:initech.example:legacy-integration",
    name: "Legacy Integration Authority",
    status: { registration: "withdrawn", operation: "unavailable", statusDescription: "The systems it described were retired." },
    extensions: { "car:replacedBy": ID },
    updatedAt: "2026-09-30T10:00:00Z",
    verification: { state: "not-verified" },
  });
  const withdrawnPath = `/authorities/${encodeURIComponent(withdrawn.cad.authorityId)}`;

  it("keeps the record for reference, names the replacement and offers no tabs or endpoints", async () => {
    const fake = new FakeRegistry().on(ONE, (url) => {
      const id = decodeURIComponent(url.pathname.split("/")[3] ?? "");
      return id === withdrawn.cad.authorityId ? { body: withdrawn } : id === ID ? { body: description() } : undefined;
    });
    renderRoute(withdrawnPath, fake);
    expect(await screen.findByRole("heading", { level: 2, name: "Withdrawn on 30 Sep 2026" })).toBeInTheDocument();
    expect(screen.getByText("The systems it described were retired.")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Replaced by Enterprise Architecture Authority" })).toHaveAttribute("href", PATH);
    expect(screen.getByText("No longer offered for connection")).toBeInTheDocument();
    expect(screen.getByText("None")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Authority" })).toBeNull();
    expect(screen.queryByText("Available")).toBeNull();
  });

  it("names the replacement by identifier when it cannot be read", async () => {
    renderRoute(withdrawnPath, answering(withdrawn));
    expect(await screen.findByRole("link", { name: `Replaced by ${ID}` })).toBeInTheDocument();
  });
});
