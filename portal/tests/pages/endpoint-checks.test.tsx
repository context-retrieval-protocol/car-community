import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { description, endpoints, problem } from "../support/fixtures";
import { FakeRegistry } from "../support/fake-registry";
import { renderRoute } from "../support/render";

const ID = "urn:car:acme.example:architecture";
const PATH = `/authorities/${encodeURIComponent(ID)}/endpoints`;
const OLD = { endpointId: "primary", result: "reachable" as const, checkedAt: "2026-12-21T18:00:00Z" };

function setUp(role: "reader" | "publisher") {
  const fake = new FakeRegistry()
    .signedInAs(role, { namespaces: role === "publisher" ? ["acme.example"] : [] })
    .on(/^\/v1\/authorities\/[^/]+$/, { body: description() })
    .on(/\/endpoints$/, { body: endpoints({ checks: [OLD] }) })
    .onMethod("POST", /\/endpoint-checks$/, {
      body: endpoints({ checks: [{ endpointId: "primary", result: "unreachable", checkedAt: "2026-12-24T09:00:00Z", detail: "No answer from this address." }] }),
    });
  renderRoute(PATH, fake);
  return fake;
}

describe("Check now (F22)", () => {
  it("checks one endpoint for its publishers and shows the new result", async () => {
    const fake = setUp("publisher");
    expect(await screen.findByText(/Reachable means it answered, not that it is trusted/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Check now, primary" }));
    expect(await screen.findByText(/No answer from this address/)).toBeInTheDocument();
    const [call] = fake.callsTo("POST", /\/endpoint-checks$/);
    expect(call?.url.searchParams.getAll("endpointId")).toEqual(["primary"]);
    // The list was not read again: the answer carried the new check.
    expect(fake.requestsTo(/\/endpoints$/)).toHaveLength(1);
  });

  it("is not offered to readers, who still see the last check", async () => {
    setUp("reader");
    expect(await screen.findByText(/Reachable means it answered, not that it is trusted/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Check now/ })).not.toBeInTheDocument();
  });

  it("says why a check was refused", async () => {
    const fake = setUp("publisher");
    fake.onMethod("POST", /\/endpoint-checks$/, { status: 409, body: problem(409, "Conflicts with current state", "A withdrawn authority offers no endpoints to check.") });
    fireEvent.click(await screen.findByRole("button", { name: "Check now, primary" }));
    await waitFor(() => expect(screen.getByText("A withdrawn authority offers no endpoints to check.")).toBeInTheDocument());
  });
});
