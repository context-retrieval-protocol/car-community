import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { cad, description, endpoints, version } from "../support/fixtures";
import { FakeRegistry, page } from "../support/fake-registry";
import { renderRoute } from "../support/render";

const ID = "urn:car:acme.example:architecture";
const PATH = `/authorities/${encodeURIComponent(ID)}`;
const registry = () => new FakeRegistry().on(/^\/v1\/authorities\/[^/]+$/, { body: description() });

describe("Endpoints tab", () => {
  it("describes each endpoint, how to select it on a shared one, and its newest check", async () => {
    const shared = {
      endpointId: "gateway",
      uri: "https://gateway.acme.example/mcp",
      transport: "streamable-http",
      protocolVersions: { mcp: ["2026-07-28"], crp: ["0.1"] },
      authentication: { required: true, schemes: ["oauth2"] },
      authoritySelector: { parameter: "X-Context-Authority", location: "header" as const, description: `Set X-Context-Authority to ${ID}.` },
    };
    const fake = registry().on(/\/endpoints$/, {
      body: endpoints({
        endpoints: [...cad().mcpEndpoints, shared],
        checks: [
          { endpointId: "primary", result: "unreachable", checkedAt: "2026-12-21T17:00:00Z", detail: "Timed out" },
          { endpointId: "primary", result: "reachable", checkedAt: "2026-12-21T18:00:00Z" },
        ],
      }),
    });
    renderRoute(`${PATH}/endpoints`, fake);
    const primary = (await screen.findByRole("heading", { level: 2, name: "primary" })).closest("div.rounded-\\[10px\\]") as HTMLElement;
    expect(primary).toHaveTextContent("https://context.acme.example/architecture/mcp");
    expect(primary).toHaveTextContent("Streamable HTTP");
    expect(primary).toHaveTextContent("MCP 2026-07-28, 2025-11-25");
    expect(primary).toHaveTextContent("CRP 0.1");
    expect(primary).toHaveTextContent("OAuth 2.1OAuth scopes: architecture.read");
    expect(primary).toHaveTextContent("This authority only");
    expect(primary).toHaveTextContent("Reachable 21 Dec 2026, 18:00. Reachable means it answered, not that it is trusted.");
    expect(primary).not.toHaveTextContent("Timed out");

    const gateway = screen.getByRole("heading", { level: 2, name: "gateway" }).closest("div.rounded-\\[10px\\]") as HTMLElement;
    expect(gateway).toHaveTextContent(`Several authorities. Select this one with the header X-Context-AuthoritySet X-Context-Authority to ${ID}.`);
    expect(gateway).toHaveTextContent("Not checked yet");
    expect(within(gateway).getByRole("button", { name: "Copy address" })).toBeInTheDocument();
  });
});

describe("Semantic model tab", () => {
  it("says where to read the definitions, which capabilities are declared, and shows the publisher's index", async () => {
    renderRoute(`${PATH}/semantic-model`, registry());
    expect(await screen.findByText("CRP 0.1 over MCP")).toBeInTheDocument();
    expect(screen.getByText("crp://acme.example/architecture/model")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "primary" })).toHaveAttribute("href", `${PATH}/endpoints`);
    expect(screen.getByText("Resource types, capabilities")).toBeInTheDocument();
    expect(screen.getByText("Context resolution")).toBeInTheDocument();
    expect(screen.getByText("Context graphs, intent")).toBeInTheDocument();
    expect(screen.getByText("A summary supplied by the publisher with version 4, to help search.")).toBeInTheDocument();
    const row = within(screen.getByRole("table", { name: "Definition index" })).getAllByRole("row")[1] as HTMLElement;
    expect(row).toHaveTextContent("Architecture decision");
    expect(row).toHaveTextContent("urn:acme:arch:decision");
    expect(row).toHaveTextContent("Resource type");
    expect(row).toHaveTextContent("2.1");
    expect(row).toHaveTextContent("Current");
  });

  it("says so when the publisher supplied no index", async () => {
    renderRoute(`${PATH}/semantic-model`, new FakeRegistry().on(/^\/v1\/authorities\/[^/]+$/, { body: description({ extensions: {} }) }));
    expect(await screen.findByText("No definition index")).toBeInTheDocument();
  });
});

describe("History tab", () => {
  it("lists every version, marks the current one and says what changed", async () => {
    const fake = registry().on(/\/versions$/, page([version(), version({ version: "3", changedFields: ["scope"], publishedBy: "Ines Duarte" }), version({ version: "1", changedFields: [] })]));
    renderRoute(`${PATH}/history`, fake);
    const rows = within(await screen.findByRole("table", { name: "Versions" })).getAllByRole("row").slice(1);
    expect(rows.map((row) => row.textContent)).toEqual([
      "4CurrentChanged the endpointsTomás Lind12 Nov 2026",
      "3SupersededChanged the scopeInes Duarte12 Nov 2026",
      "1SupersededFirst registrationTomás Lind12 Nov 2026",
    ]);
    expect(screen.getByText("3 versions. Complete result.")).toBeInTheDocument();
  });
});

describe("Description tab", () => {
  it("shows the description exactly as the API sent it", async () => {
    renderRoute(`${PATH}/description`, registry());
    const block = await screen.findByLabelText("urn-car-acme.example-architecture-v4.json");
    expect(JSON.parse(block.textContent ?? "")).toEqual(cad());
  });
});
