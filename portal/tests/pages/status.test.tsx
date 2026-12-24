import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { authorityPage, cad, description, problem, result } from "../support/fixtures";
import { FakeRegistry } from "../support/fake-registry";
import { renderRoute } from "../support/render";

const ID = "urn:car:acme.example:architecture";
const PATH = `/authorities/${encodeURIComponent(ID)}`;
const REPLACEMENT = result({ authorityId: "urn:car:acme.example:governance", name: "Data Governance Authority" });
const RETIRED = result({ authorityId: "urn:car:acme.example:old", name: "Old Authority", status: { registration: "withdrawn", operation: "unavailable" } });

/** An authority page for someone signed in, a registry that answers a status change, and the calls it got. */
function setUp(role: "reader" | "publisher" | "administrator" = "publisher", overrides = {}) {
  const fake = new FakeRegistry()
    .signedInAs(role, { namespaces: role === "publisher" ? ["acme.example"] : [] })
    .on(/^\/v1\/authorities\/[^/]+$/, { body: description(overrides), headers: { etag: '"4.1000"' } })
    .on(/^\/v1\/authorities$/, { body: authorityPage([result(), REPLACEMENT, RETIRED]) })
    .onMethod("PUT", /\/status$/, (_url, body) => {
      // Read again afterwards, the authority has its new status and ETag, as from the real registry.
      fake.on(/^\/v1\/authorities\/[^/]+$/, { body: description({ ...overrides, status: body as never }), headers: { etag: '"4.2000"' } });
      return { body: cad({ status: body as never }), headers: { etag: '"4.2000"' } };
    });
  // The list of replacements answers late, as over a network, so the refreshed authority arrives first.
  const answer = fake.fetch;
  Object.assign(fake, {
    fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.pathname === "/v1/authorities") await new Promise((resolve) => setTimeout(resolve, 50));
      return answer(input, init);
    },
  });
  renderRoute(PATH, fake);
  return fake;
}

async function openDialog() {
  fireEvent.click(await screen.findByRole("button", { name: "Change status" }));
  return screen.findByRole("dialog", { name: "Change status" });
}

describe("Change status (F15, F16)", () => {
  it("is offered to publishers of the namespace, not to readers", async () => {
    setUp("reader");
    await screen.findByRole("heading", { level: 1, name: "Enterprise Architecture Authority" });
    expect(screen.queryByRole("button", { name: "Change status" })).not.toBeInTheDocument();
  });

  it("leaves a suspended authority to administrators (decision 20)", async () => {
    setUp("publisher", { status: { registration: "suspended", operation: "available" } });
    await screen.findByRole("heading", { level: 1, name: "Enterprise Architecture Authority" });
    expect(screen.queryByRole("button", { name: "Change status" })).not.toBeInTheDocument();
  });

  it("deprecates with a replacement, a planned date and a reason, sending the ETag read", async () => {
    const fake = setUp();
    const dialog = await openDialog();
    const registration = within(dialog).getByLabelText("Registration");
    expect(within(registration).getAllByRole("option").map((o) => o.textContent)).toEqual(["Active", "Deprecated", "Withdrawn"]);
    expect(within(dialog).queryByLabelText("Replaced by")).not.toBeInTheDocument();
    fireEvent.change(registration, { target: { value: "deprecated" } });
    const replacement = within(dialog).getByLabelText("Replaced by");
    // Neither itself nor a withdrawn authority can be the replacement.
    await waitFor(() => expect(within(replacement).getAllByRole("option").map((o) => o.textContent)).toEqual(["No replacement", "Data Governance Authority"]));
    fireEvent.change(replacement, { target: { value: REPLACEMENT.authorityId } });
    fireEvent.change(within(dialog).getByLabelText("Planned withdrawal date"), { target: { value: "2027-03-31" } });
    fireEvent.change(within(dialog).getByLabelText("Reason"), { target: { value: "Moving to data governance." } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Change status" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const [call] = fake.callsTo("PUT", /\/status$/);
    expect(call?.headers?.["if-match"]).toBe('"4.1000"');
    expect(call?.body).toEqual({ registration: "deprecated", operation: "available", statusDescription: "Moving to data governance.", replacedBy: REPLACEMENT.authorityId, plannedWithdrawal: "2027-03-31" });
  });

  it("withdraws only with a reason, and then as unavailable", async () => {
    const fake = setUp();
    const dialog = await openDialog();
    // A date planned while deprecating does not go with a withdrawal.
    fireEvent.change(within(dialog).getByLabelText("Registration"), { target: { value: "deprecated" } });
    fireEvent.change(within(dialog).getByLabelText("Planned withdrawal date"), { target: { value: "2027-03-31" } });
    fireEvent.change(within(dialog).getByLabelText("Registration"), { target: { value: "withdrawn" } });
    expect(within(dialog).getByLabelText("Availability")).toBeDisabled();
    expect(within(dialog).queryByLabelText("Planned withdrawal date")).not.toBeInTheDocument();
    expect(within(dialog).getByLabelText("Registration")).toHaveAccessibleDescription("Deprecated authorities stay discoverable and are clearly marked. Withdrawal is permanent and removes the endpoints.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Change status" }));
    expect(within(dialog).getByLabelText("Reason")).toHaveAccessibleDescription("Say why the authority is withdrawn.");
    expect(fake.callsTo("PUT", /\/status$/)).toHaveLength(0);
    fireEvent.change(within(dialog).getByLabelText("Reason"), { target: { value: "Retired." } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Change status" }));
    await waitFor(() => expect(fake.callsTo("PUT", /\/status$/)).toHaveLength(1));
    expect(fake.callsTo("PUT", /\/status$/)[0]?.body).toEqual({ registration: "withdrawn", operation: "unavailable", statusDescription: "Retired." });
  });

  it("sets availability alone", async () => {
    const fake = setUp();
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText("Availability"), { target: { value: "degraded" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Change status" }));
    await waitFor(() => expect(fake.callsTo("PUT", /\/status$/)).toHaveLength(1));
    expect(fake.callsTo("PUT", /\/status$/)[0]?.body).toEqual({ registration: "active", operation: "degraded" });
  });

  it("offers suspension to administrators", async () => {
    setUp("administrator");
    const dialog = await openDialog();
    expect(within(within(dialog).getByLabelText("Registration")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Active", "Deprecated", "Suspended", "Withdrawn"]);
  });

  it("says why the registry refused, and stays open", async () => {
    const fake = setUp();
    fake.onMethod("PUT", /\/status$/, { status: 412, body: problem(412, "Changed since you read it", "The record changed since you read it. Read it again and retry.") });
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText("Registration"), { target: { value: "deprecated" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Change status" }));
    expect(await within(dialog).findByText("The record changed since you read it. Read it again and retry.")).toBeInTheDocument();
  });
});
