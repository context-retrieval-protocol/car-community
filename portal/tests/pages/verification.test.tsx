import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { description } from "../support/fixtures";
import { FakeRegistry } from "../support/fake-registry";
import { renderRoute } from "../support/render";

const ID = "urn:car:acme.example:architecture";
const PATH = `/authorities/${encodeURIComponent(ID)}`;
const VERIFIED_ID = "8f0e4c0a-5a55-4f0e-9d0e-0b7f6f1c2a11";

function setUp(role: "reader" | "publisher" | "reviewer", overrides = {}) {
  const fake = new FakeRegistry()
    .signedInAs(role, { namespaces: role === "publisher" ? ["acme.example"] : [] })
    .on(/^\/v1\/authorities\/[^/]+$/, { body: description(overrides), headers: { etag: '"4.1000"' } })
    .onMethod("POST", /\/verifications$/, (_url, body) => {
      // Read again afterwards, the authority carries the new record, so the page refreshes under the dialog.
      fake.on(/^\/v1\/authorities\/[^/]+$/, { body: description({ ...overrides, name: "Enterprise Architecture Authority" }), headers: { etag: '"4.2000"' } });
      return { status: 201, body: { id: "11111111-2222-4333-8444-555555555555", verifiedBy: "Acme", verifiedAt: "2026-12-24T09:00:00Z", cadVersion: "4", ...(body as object) } };
    })
    .onMethod("DELETE", /\/verifications\/[^/]+$/, { status: 204 });
  renderRoute(PATH, fake);
  return fake;
}

describe("Record verification (F19)", () => {
  it("is not offered to publishers", async () => {
    setUp("publisher");
    await screen.findByRole("heading", { level: 1, name: "Enterprise Architecture Authority" });
    expect(screen.queryByRole("button", { name: "Record verification" })).not.toBeInTheDocument();
  });

  it("is not offered for a withdrawn authority", async () => {
    setUp("reviewer", { status: { registration: "withdrawn", operation: "unavailable" } });
    await screen.findByText(/^Withdrawn on/);
    expect(screen.queryByRole("button", { name: "Record verification" })).not.toBeInTheDocument();
  });

  it("records one claim with its basis and expiry, then closes", async () => {
    const fake = setUp("reviewer");
    fireEvent.click(await screen.findByRole("button", { name: "Record verification" }));
    const dialog = await screen.findByRole("dialog", { name: "Record verification" });
    expect(within(within(dialog).getByLabelText("Claim")).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Authority scope",
      "Authority identity",
      "Publisher identity",
      "Endpoint control",
    ]);
    expect(within(dialog).getByLabelText("Basis")).toHaveAccessibleDescription("Shown to everyone who can see this authority.");
    expect(within(dialog).getByText("This records that one claim was checked. It says nothing about the quality or completeness of the authority’s information.")).toBeInTheDocument();
    const submit = within(dialog).getByRole("button", { name: "Record verification" });
    expect(submit).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText("Claim"), { target: { value: "endpoint-control" } });
    fireEvent.change(within(dialog).getByLabelText("Basis"), { target: { value: "Challenge answered on both endpoints." } });
    fireEvent.change(within(dialog).getByLabelText("Expires"), { target: { value: "2027-12-21" } });
    fireEvent.click(submit);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(fake.callsTo("POST", /\/verifications$/)[0]?.body).toEqual({ claim: "endpoint-control", basis: "Challenge answered on both endpoints.", expiresAt: "2027-12-21T00:00:00Z" });
  });
});

describe("Revoking a verification (F19)", () => {
  it("lets reviewers revoke a verified claim", async () => {
    const fake = setUp("reviewer");
    fireEvent.click(await screen.findByRole("button", { name: "Revoke the verification of publisher identity" }));
    await waitFor(() => expect(fake.callsTo("DELETE", /\/verifications\//)).toHaveLength(1));
    expect(fake.callsTo("DELETE", /\/verifications\//)[0]?.url.pathname).toBe(`/v1/authorities/${encodeURIComponent(ID)}/verifications/${VERIFIED_ID}`);
  });

  it("offers no revoking to readers", async () => {
    setUp("reader");
    await screen.findByRole("table", { name: "Claims" });
    expect(screen.queryByRole("button", { name: /^Revoke/ })).not.toBeInTheDocument();
  });
});
