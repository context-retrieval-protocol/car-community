import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRoutes } from "@/app/routes";
import { auditAction, auditActor, auditSubject } from "@/lib/audit-labels";
import { suggestedDomainId } from "@/pages/domains/AddDomainDialog";
import type { AuditEvent, Settings } from "@/services/registry.service";
import { domain, problem } from "../support/fixtures";
import { FakeRegistry, page } from "../support/fake-registry";
import { renderRoute } from "../support/render";

afterEach(() => vi.useRealTimers());

const event = (overrides: Partial<AuditEvent>): AuditEvent => ({ id: crypto.randomUUID(), at: "2026-12-21T18:42:00Z", actor: "kc|ines", action: "draft.saved", subject: "d1", ...overrides });

describe("Audit wording", () => {
  it("says what each change was", () => {
    expect(auditAction({ action: "authority.published", detail: { version: 3 } })).toBe("Published version 3");
    expect(auditAction({ action: "authority.status-changed", detail: { from: { registration: "active" }, to: { registration: "deprecated" } } })).toBe("Marked deprecated");
    expect(auditAction({ action: "authority.status-changed", detail: { from: { registration: "deprecated" }, to: { registration: "active" } } })).toBe("Reinstated");
    expect(auditAction({ action: "authority.status-changed", detail: { from: { registration: "active" }, to: { registration: "active" } } })).toBe("Changed availability");
    expect(auditAction({ action: "verification.recorded", detail: { claim: "authority-scope" } })).toBe("Verified authority scope");
    expect(auditAction({ action: "role.assigned", detail: { role: "publisher" } })).toBe("Granted Publisher");
    expect(auditAction({ action: "something.new" })).toBe("something.new");
  });

  it("names who and what by the names kept, and the registry's own work as Registry", () => {
    expect(auditActor({ actor: "kc|ines", actorName: "Ines Duarte" })).toBe("Ines Duarte");
    expect(auditActor({ actor: "kc|ines" })).toBe("kc|ines");
    expect(auditActor({ actor: "system:namespace-recheck", actorName: "system:namespace-recheck" })).toBe("Registry");
    expect(auditSubject({ subject: "urn:car:acme.example:x", subjectName: "X Authority" })).toBe("X Authority");
    expect(auditSubject({ subject: "car-legal" })).toBe("car-legal");
  });
});

describe("Audit log page (F25)", () => {
  const admin = () => new FakeRegistry().signedInAs("administrator");

  it("lists changes as the board does, and searches as typing pauses", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fake = admin().on(/^\/v1\/audit-events$/, (url) =>
      url.searchParams.get("q") === "Procurement"
        ? page([event({ action: "draft.submitted", actorName: "Tomás Lind", subject: "urn:car:acme.example:procurement", subjectName: "Procurement Policy Authority" })], { total: 1 })
        : page([event({ actorName: "Ines Duarte", subjectName: "Records Retention Authority" }), event({ actor: "system:namespace-recheck", action: "alert.namespace-failed", subject: "records.acme.example" })], { total: 64 }),
    );
    renderRoute("/audit", fake);
    const rows = within(await screen.findByRole("table", { name: "Audit log" })).getAllByRole("row").slice(1);
    expect(rows[0]).toHaveTextContent(/Ines DuarteSaved draftRecords Retention Authority$/);
    expect(rows[1]).toHaveTextContent(/RegistryNamespace failed its daily checkrecords\.acme\.example$/);
    expect(screen.getByText("2 of 64 entries")).toBeInTheDocument();
    // The period: the last 30 days.
    const from = new Date(fake.requestsTo(/^\/v1\/audit-events$/)[0]!.searchParams.get("from") as string).getTime();
    expect(Math.round((Date.now() - from) / (24 * 3600 * 1000))).toBe(30);
    // Typing on is one search, once it pauses.
    fireEvent.change(screen.getByRole("searchbox", { name: "Search the log" }), { target: { value: "Procure" } });
    await act(async () => vi.advanceTimersByTime(100));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search the log" }), { target: { value: "Procurement" } });
    await act(async () => vi.advanceTimersByTime(400));
    expect(await screen.findByText("Procurement Policy Authority")).toBeInTheDocument();
    expect(fake.requestsTo(/^\/v1\/audit-events$/).filter((u) => u.searchParams.has("q"))).toHaveLength(1);
  });

  it("filters by kind of action and period, and pages with Previous and Next", async () => {
    const fake = admin().on(/^\/v1\/audit-events$/, (url) =>
      url.searchParams.get("cursor") === "c2" ? page([event({ actorName: "Second Page" })], { total: 2 }) : page([event({ actorName: "First Page" })], { total: 2, nextCursor: "c2", completeness: "partial" }),
    );
    renderRoute("/audit", fake);
    await screen.findByText("First Page");
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Second Page")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(await screen.findByText("First Page")).toBeInTheDocument();
    // A new filter starts again at the first page.
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(screen.getByText("Second Page")).toBeInTheDocument());
    fireEvent.change(screen.getByRole("combobox", { name: "Action" }), { target: { value: "verified" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Period" }), { target: { value: "12m" } });
    await waitFor(() => expect(fake.requestsTo(/^\/v1\/audit-events$/).at(-1)?.searchParams.get("group")).toBe("verified"));
    const last = fake.requestsTo(/^\/v1\/audit-events$/).at(-1)!;
    expect(Math.round((Date.now() - new Date(last.searchParams.get("from") as string).getTime()) / (24 * 3600 * 1000))).toBe(365);
    expect(last.searchParams.has("cursor")).toBe(false);
  });

  it("exports what the filters match as CSV", async () => {
    const fake = admin().on(/^\/v1\/audit-events$/, (url) => (url.searchParams.has("limit") ? page([event({})], { total: 1 }) : { body: "at,actor\n" }));
    const created: string[] = [];
    vi.spyOn(URL, "createObjectURL").mockImplementation(() => {
      created.push("blob");
      return "blob:audit";
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    renderRoute("/audit", fake);
    fireEvent.click(await screen.findByRole("button", { name: "Export CSV" }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    const exported = fake.calls.find((c) => c.headers?.accept === "text/csv");
    expect(exported?.url.searchParams.has("from")).toBe(true);
    expect(created).toHaveLength(1);
  });

  it("is for administrators only", async () => {
    renderRoute("/audit", new FakeRegistry().signedInAs("reviewer"));
    expect(await screen.findByText("No access")).toBeInTheDocument();
  });
});

describe("Settings page (F26)", () => {
  const SETTINGS: Settings = {
    name: "Acme Context Authority Registry",
    operator: "Acme Platform Team",
    contact: "context-registry@acme.example",
    reviewRequired: true,
    anonymousDiscovery: true,
    endpointChecks: true,
    auditRetentionYears: 7,
    allowedPrivateNetworks: ["10.20.0.0/16"],
  };
  const setUp = () =>
    new FakeRegistry()
      .signedInAs("administrator")
      .on(/^\/v1\/settings$/, { body: SETTINGS, headers: { etag: '"100"' } })
      .onMethod("PUT", /^\/v1\/settings$/, (_url, body) => ({ body: body as never, headers: { etag: '"200"' } }));

  it("shows the board's fields, and saves changes with the ETag read, then the next one", async () => {
    const fake = setUp();
    renderRoute("/settings", fake);
    expect(await screen.findByLabelText("Name")).toHaveValue("Acme Context Authority Registry");
    expect(screen.getByLabelText("Operator")).toHaveAccessibleDescription("Shown to agents as the source of verifications.");
    expect(screen.getByLabelText("Review drafts before publishing")).toBeChecked();
    fireEvent.click(screen.getByLabelText("Review drafts before publishing"));
    fireEvent.change(screen.getByLabelText("Private networks endpoint checks may reach"), { target: { value: "10.20.0.0/16\n\n192.168.5.0/24 \n10.20.0.0/16" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Saved.");
    const [first] = fake.callsTo("PUT", /^\/v1\/settings$/);
    expect(first?.headers?.["if-match"]).toBe('"100"');
    expect(first?.body).toEqual({ ...SETTINGS, reviewRequired: false, allowedPrivateNetworks: ["10.20.0.0/16", "192.168.5.0/24"] });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(fake.callsTo("PUT", /^\/v1\/settings$/)).toHaveLength(2));
    expect(fake.callsTo("PUT", /^\/v1\/settings$/)[1]?.headers?.["if-match"]).toBe('"200"');
  });

  it("leaves off a setting the host decides itself, and saves its stored value unchanged", async () => {
    const fake = setUp();
    renderRoute("/settings", fake, createRoutes({ hiddenSettings: ["anonymousDiscovery"] }));
    expect(await screen.findByLabelText("Review drafts before publishing")).toBeChecked();
    expect(screen.queryByLabelText("Allow discovery without signing in")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Saved.");
    expect(fake.callsTo("PUT", /^\/v1\/settings$/)[0]?.body).toEqual(SETTINGS);
  });

  it("shows every setting to a portal served on its own", async () => {
    renderRoute("/settings", setUp());
    expect(await screen.findByLabelText("Allow discovery without signing in")).toBeChecked();
  });

  it("says when someone changed the settings meanwhile, and offers the current ones", async () => {
    const fake = setUp();
    fake.onMethod("PUT", /^\/v1\/settings$/, { status: 412, body: { ...problem(412, "Changed since you read it", "The record changed since you read it. Read it again and retry."), code: "changed-since-read" } });
    renderRoute("/settings", fake);
    fireEvent.click(await screen.findByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("The record changed since you read it. Read it again and retry.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Load the current settings" }));
    await waitFor(() => expect(fake.requestsTo(/^\/v1\/settings$/).length).toBeGreaterThan(1));
  });
});

describe("Add domain (F26)", () => {
  it("suggests an identifier from the name", () => {
    expect(suggestedDomainId("  Records & Archives ")).toBe("urn:car:domain:records-archives");
    expect(suggestedDomainId("")).toBe("");
  });

  it("adds a domain for administrators, and is not offered to others", async () => {
    const fake = new FakeRegistry()
      .signedInAs("administrator")
      .on(/^\/v1\/domains$/, page([domain()]))
      .onMethod("PUT", /^\/v1\/domains\/[^/]+$/, (_url, body) => ({ body: body as never }));
    renderRoute("/domains", fake);
    fireEvent.click(await screen.findByRole("button", { name: "Add domain" }));
    const dialog = await screen.findByRole("dialog", { name: "Add domain" });
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "Records" } });
    expect(within(dialog).getByLabelText("Identifier")).toHaveValue("urn:car:domain:records");
    fireEvent.change(within(dialog).getByLabelText("Description"), { target: { value: "Record keeping" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add domain" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const [call] = fake.callsTo("PUT", /^\/v1\/domains\//);
    expect(call?.url.pathname).toBe(`/v1/domains/${encodeURIComponent("urn:car:domain:records")}`);
    expect(call?.body).toEqual({ id: "urn:car:domain:records", name: "Records", description: "Record keeping" });
  });

  it("is not offered to readers", async () => {
    renderRoute("/domains", new FakeRegistry().signedInAs("reader").on(/^\/v1\/domains$/, page([domain()])));
    await screen.findByRole("table", { name: "Domains" });
    expect(screen.queryByRole("button", { name: "Add domain" })).not.toBeInTheDocument();
  });
});
