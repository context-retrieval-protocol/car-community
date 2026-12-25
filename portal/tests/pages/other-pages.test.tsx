import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import toolContract from "../../../contracts/car-mcp-tools.json";
import { TOOL_SUMMARY } from "@/pages/connect/ConnectPage";
import { domain, problem } from "../support/fixtures";
import { FakeRegistry, page } from "../support/fake-registry";
import { renderRoute } from "../support/render";

describe("Domains page", () => {
  it("lists each domain with the number of authorities linked to the filtered directory", async () => {
    renderRoute("/domains", new FakeRegistry().on(/^\/v1\/domains$/, page([domain(), domain({ id: "urn:car:domain:data", name: "Data", description: "Data governance, ownership and quality", authorityCount: 1 })])));
    const rows = within(await screen.findByRole("table", { name: "Domains" })).getAllByRole("row").slice(1);
    expect(rows[0]).toHaveTextContent("Architecture");
    expect(rows[0]).toHaveTextContent("Architecture decisions, principles and standards");
    expect(within(rows[0]!).getByRole("link", { name: "2 authorities in Architecture" })).toHaveAttribute("href", "/?domain=urn%3Acar%3Adomain%3Aarchitecture");
    expect(rows[0]).toHaveTextContent("urn:car:domain:architecture");
    expect(rows[1]).toHaveTextContent("Data governance, ownership and quality");
    expect(screen.getByText("2 domains. Complete result.")).toBeInTheDocument();
    expect(document.title).toBe("Domains · Context Authority Registry");
  });

  it("shows a failure as a failure", async () => {
    renderRoute("/domains", new FakeRegistry().on(/^\/v1\/domains$/, { status: 503, body: problem(503, "The registry is not ready.") }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The registry is not ready.");
  });
});

describe("Connect an agent page", () => {
  it("gives this registry's MCP address, a client configuration and the tools in the contract's order", () => {
    renderRoute("/connect");
    const address = `${window.location.origin}/mcp`;
    expect(screen.getAllByText(address)[0]).toBeInTheDocument();
    expect(JSON.parse(screen.getByLabelText("Client configuration").textContent ?? "")).toEqual({ mcpServers: { "context-authority-registry": { type: "http", url: address } } });
    const tools = within(screen.getByRole("table", { name: "Tools" })).getAllByRole("rowheader").map((cell) => cell.textContent);
    expect(tools).toEqual(toolContract.tools.map((tool) => tool.name));
  });

  it("gives the MCP address under the path the registry is served from", () => {
    const base = document.createElement("base");
    base.href = "/t/acme/";
    document.head.append(base);
    try {
      renderRoute("/connect");
      expect(screen.getAllByText(`${window.location.origin}/t/acme/mcp`)[0]).toBeInTheDocument();
    } finally {
      base.remove();
    }
  });

  it("has a reader's summary for every tool in the contract", () => {
    expect(Object.keys(TOOL_SUMMARY).sort()).toEqual(toolContract.tools.map((tool) => tool.name).sort());
  });
});

describe("Unknown address", () => {
  it("says there is no page there", () => {
    renderRoute("/nothing-here");
    expect(screen.getByRole("heading", { level: 1, name: "Page not found" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to authorities" })).toHaveAttribute("href", "/");
  });
});
