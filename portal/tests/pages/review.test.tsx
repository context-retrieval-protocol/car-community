import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { CheckResult, Draft } from "@/services/registry.service";
import { cad, description, problem, version } from "../support/fixtures";
import { FakeRegistry, page } from "../support/fake-registry";
import { renderRoute } from "../support/render";

const ID = "urn:car:acme.example:architecture";
const NEW_ID = "urn:car:acme.example:records-retention";
const ALL_PASS: CheckResult[] = (["schema", "identifier", "namespace", "endpoint", "selector", "overlap"] as const).map((check) => ({ check, passed: true }));

function submission(overrides: Partial<Draft> = {}): Draft {
  return {
    id: "d2",
    state: "in_review",
    authorityId: ID,
    baseVersion: "2",
    cad: { authorityId: ID, name: "Procurement Policy Authority" } as unknown as Draft["cad"],
    visibility: { level: "public" },
    checks: ALL_PASS,
    changes: [
      { path: "/mcpEndpoints", before: [{ uri: "https://procurement.acme.example/mcp" }], after: [{ uri: "https://context.acme.example/procurement/mcp" }] },
      { path: "/scope/limitations", before: ["Contract terms"], after: ["Contract terms", "Supplier risk ratings"] },
    ],
    createdBy: "kc|tomas",
    submittedBy: "kc|tomas",
    submittedByName: "Tomás Lind",
    submittedAt: "2026-12-21T10:00:00Z",
    updatedAt: "2026-12-21T10:00:00Z",
    ...overrides,
  };
}

const newRegistration = () =>
  submission({ id: "d1", authorityId: NEW_ID, baseVersion: undefined, changes: undefined, cad: { authorityId: NEW_ID, name: "Supplier Risk Authority" } as unknown as Draft["cad"], submittedByName: "Ines Duarte", submittedAt: "2026-12-20T09:00:00Z" });

const reviewer = () => new FakeRegistry().signedInAs("reviewer");

/**
 * The review queue answers late, as over a network: after a decision the menu's count reloads with it, and the draft,
 * read again in its new state, replaces the decision panel before the decision has finished.
 */
function slowQueue(fake: FakeRegistry): FakeRegistry {
  const answer = fake.fetch;
  Object.assign(fake, {
    fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.pathname === "/v1/drafts") await new Promise((resolve) => setTimeout(resolve, 50));
      return answer(input, init);
    },
  });
  return fake;
}

describe("Reviews page (F13)", () => {
  it("lists submissions waiting for approval, oldest first, as the queue gives them", async () => {
    const fake = reviewer().on(/^\/v1\/drafts$/, page([newRegistration(), submission()], { total: 2 }));
    renderRoute("/reviews", fake);
    const rows = within(await screen.findByRole("table", { name: "Reviews" })).getAllByRole("row").slice(1);
    expect(rows.map((row) => row.textContent)).toEqual([
      `Supplier Risk Authority${NEW_ID}New registrationInes Duarte20 Dec 2026`,
      `Procurement Policy Authority${ID}Version 2 to version 3Tomás Lind21 Dec 2026`,
    ]);
    expect(within(rows[1]!).getByRole("link", { name: "Procurement Policy Authority" })).toHaveAttribute("href", "/reviews/d2");
    expect(fake.requestsTo(/^\/v1\/drafts$/).every((url) => url.searchParams.get("state") === "in_review")).toBe(true);
    // The menu says how many wait.
    expect(await screen.findByRole("link", { name: "Reviews, 2 waiting" })).toHaveAttribute("aria-current", "page");
  });

  it("says when nothing waits, and shows no count in the menu", async () => {
    renderRoute("/reviews", reviewer().on(/^\/v1\/drafts$/, page([], { total: 0 })));
    expect(await screen.findByText("Nothing waiting for review")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Reviews" })).toBeInTheDocument();
  });

  it("is closed to publishers", async () => {
    renderRoute("/reviews", new FakeRegistry().signedInAs("publisher", { namespaces: ["acme.example"] }));
    expect(await screen.findByText("No access")).toBeInTheDocument();
  });
});

describe("Review a change (F13, F14)", () => {
  const open = (draft: Draft, fake = reviewer()) => {
    const registry = fake.on(/^\/v1\/drafts\/d\d$/, { body: draft, headers: { etag: '"3"' } }).on(/^\/v1\/drafts$/, page([draft]));
    return renderRoute(`/reviews/${draft.id}`, registry);
  };

  it("shows what the change does, field by field, its checks and the decision", async () => {
    open(submission());
    expect(await screen.findByRole("heading", { level: 1, name: "Procurement Policy Authority" })).toBeInTheDocument();
    expect(screen.getByText("Version 2 to version 3, submitted by Tomás Lind on 21 Dec 2026")).toBeInTheDocument();
    const rows = within(screen.getByRole("table", { name: "Changes" })).getAllByRole("row").slice(1);
    expect(rows.map((row) => row.textContent)).toEqual([
      "Endpoints1 endpoint− https://procurement.acme.example/mcp1 endpoint+ https://context.acme.example/procurement/mcp",
      "Does not coverContract termsContract termsSupplier risk ratings",
    ]);
    const checks = screen.getByRole("heading", { level: 2, name: "Checks" }).parentElement as HTMLElement;
    expect(within(checks).getAllByLabelText("Passed")).toHaveLength(6);
    expect(screen.getByLabelText("Note to the publisher")).toHaveAccessibleDescription("Required if you return the draft.");
    expect(screen.getByText("Approving publishes version 3. It does not verify the authority’s claims.")).toBeInTheDocument();
  });

  it("approves with the ETag read and the note, then goes back to the queue", async () => {
    const { registry } = open(submission(), slowQueue(reviewer()));
    registry.onMethod("POST", /^\/v1\/drafts\/d2\/approve$/, () => {
      // Read again afterwards, the draft is published: the decision panel goes, and the page must still move on.
      registry.on(/^\/v1\/drafts\/d2$/, { body: submission({ state: "published" }), headers: { etag: '"4"' } });
      return { body: cad({ version: "3" }) };
    });
    fireEvent.change(await screen.findByLabelText("Note to the publisher"), { target: { value: "Looks right." } });
    fireEvent.click(screen.getByRole("button", { name: "Approve and publish" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Reviews" })).toBeInTheDocument();
    const [call] = registry.callsTo("POST", /^\/v1\/drafts\/d2\/approve$/);
    expect(call?.headers?.["if-match"]).toBe('"3"');
    expect(call?.body).toEqual({ note: "Looks right." });
  });

  it("returns a change only with a note", async () => {
    const { registry } = open(submission(), slowQueue(reviewer()));
    registry.onMethod("POST", /^\/v1\/drafts\/d2\/return$/, () => {
      registry.on(/^\/v1\/drafts\/d2$/, { body: submission({ state: "returned", reviewNote: "Say why." }), headers: { etag: '"4"' } });
      return { body: submission({ state: "returned", reviewNote: "Say why." }), headers: { etag: '"4"' } };
    });
    fireEvent.click(await screen.findByRole("button", { name: "Return to publisher" }));
    expect(screen.getByLabelText("Note to the publisher")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Note to the publisher")).toHaveAccessibleDescription("Say what to change before you return the draft.");
    expect(registry.callsTo("POST", /\/return$/)).toHaveLength(0);
    fireEvent.change(screen.getByLabelText("Note to the publisher"), { target: { value: "Say why." } });
    fireEvent.click(screen.getByRole("button", { name: "Return to publisher" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Reviews" })).toBeInTheDocument();
    expect(registry.callsTo("POST", /\/return$/)[0]).toMatchObject({ body: { note: "Say why." }, headers: { "if-match": '"3"' } });
  });

  it("says why the registry refused, such as approving one's own submission", async () => {
    const { registry } = open(submission());
    registry.onMethod("POST", /\/approve$/, { status: 403, body: { ...problem(403, "Forbidden", "You submitted this change, so another reviewer must approve it."), code: "own-submission" } });
    fireEvent.click(await screen.findByRole("button", { name: "Approve and publish" }));
    expect(await screen.findByText("You submitted this change, so another reviewer must approve it.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Procurement Policy Authority" })).toBeInTheDocument();
  });

  it("shows a new registration whole, to be published as version 1", async () => {
    open(newRegistration());
    expect(await screen.findByText("New registration, submitted by Ines Duarte on 20 Dec 2026")).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Changes" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Description" })).toBeInTheDocument();
    expect(screen.getByText("Approving publishes version 1. It does not verify the authority’s claims.")).toBeInTheDocument();
  });

  it("shows the evidence a registration request offered, as text", async () => {
    open(newRegistration());
    open(submission({ id: "d3", registrationEvidence: ["https://acme.example/evidence"] }));
    expect(await screen.findByText("https://acme.example/evidence")).not.toHaveAttribute("href");
  });

  it("offers no decision once the change no longer waits", async () => {
    open(submission({ state: "returned", reviewNote: "Say why." }));
    expect(await screen.findByText("This change is no longer waiting for review.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve and publish" })).not.toBeInTheDocument();
  });
});

describe("History: what a version changed (F14)", () => {
  const PATH = `/authorities/${encodeURIComponent(ID)}/history`;
  const registry = () =>
    new FakeRegistry()
      .on(/^\/v1\/authorities\/[^/]+$/, { body: description() })
      .on(/\/versions$/, page([version({ publishedByName: "Tomás Lind", publishedBy: "kc|tomas" }), version({ version: "3", publishedBy: "kc|ines" }), version({ version: "1", changedFields: [] })]))
      .on(/\/versions\/4\/changes$/, { body: { version: "4", previousVersion: "3", changes: [{ path: "/mcpEndpoints", before: [{ uri: "https://a" }], after: [{ uri: "https://a" }, { uri: "https://gateway.acme.example/mcp" }] }] } })
      .on(/\/versions\/1\/changes$/, { body: { version: "1", changes: [] } });

  it("shows the current version's changes against the one before, and publishers by name", async () => {
    renderRoute(PATH, registry());
    const table = await screen.findByRole("table", { name: "Version 3 to version 4" });
    expect(within(table).getAllByRole("row")[1]).toHaveTextContent("Endpoints1 endpoint2 endpoints+ https://gateway.acme.example/mcp");
    const versions = within(screen.getByRole("table", { name: "Versions" })).getAllByRole("row").slice(1);
    expect(versions[0]).toHaveTextContent("Tomás Lind");
    expect(versions[1]).toHaveTextContent("kc|ines");
  });

  it("shows another version's changes when asked, and says the first changes nothing", async () => {
    renderRoute(PATH, registry());
    fireEvent.click(await screen.findByRole("link", { name: "Show what version 1 changed" }));
    expect(await screen.findByText("The first registration: there is no earlier version to compare.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Version 1" })).toBeInTheDocument();
  });
});

describe("Edit on an authority's page", () => {
  const PATH = `/authorities/${encodeURIComponent(ID)}`;
  const withAuthority = (fake: FakeRegistry, overrides = {}) => fake.on(/^\/v1\/authorities\/[^/]+$/, { body: description(overrides) });

  it("starts a change for publishers of its namespace", async () => {
    renderRoute(PATH, withAuthority(new FakeRegistry().signedInAs("publisher", { namespaces: ["acme.example"] })));
    expect(await screen.findByRole("link", { name: "Edit" })).toHaveAttribute("href", `/registrations/new?authority=${encodeURIComponent(ID)}`);
  });

  it("is not offered to readers, to publishers of other namespaces, or for a withdrawn authority", async () => {
    const { unmount } = renderRoute(PATH, withAuthority(new FakeRegistry().signedInAs("reader")));
    await screen.findByRole("heading", { level: 1, name: "Enterprise Architecture Authority" });
    expect(screen.queryByRole("link", { name: "Edit" })).not.toBeInTheDocument();
    unmount();
    const other = renderRoute(PATH, withAuthority(new FakeRegistry().signedInAs("publisher", { namespaces: ["globex.example"] })));
    await screen.findByRole("heading", { level: 1, name: "Enterprise Architecture Authority" });
    expect(screen.queryByRole("link", { name: "Edit" })).not.toBeInTheDocument();
    other.unmount();
    renderRoute(PATH, withAuthority(new FakeRegistry().signedInAs("administrator"), { status: { registration: "withdrawn", operation: "unavailable" } }));
    await screen.findAllByText("Enterprise Architecture Authority");
    expect(screen.queryByRole("link", { name: "Edit" })).not.toBeInTheDocument();
  });
});
