import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { authorityIdOf, emptyForm, fromCad, toCad, toVisibility } from "@/pages/register/register-form";
import type { CheckResult, Draft } from "@/services/registry.service";
import { authorityPage, cad as cadFixture, description, domain, problem, result } from "../support/fixtures";
import { authorities, FakeRegistry, page } from "../support/fake-registry";
import { renderRoute } from "../support/render";

const DOMAINS = [domain({ id: "urn:car:domain:legal", name: "Legal", description: "Legal records" })];
const NAMESPACES = [{ name: "acme.example", state: "verified" as const, publisherGroups: [], authorityCount: 0 }];
const ALL_PASS: CheckResult[] = (["schema", "identifier", "namespace", "endpoint", "selector", "overlap"] as const).map((check) => ({ check, passed: true }));

function draftFrom(body: { cad: Record<string, unknown>; visibility: Draft["visibility"] }, id = "d1"): Draft {
  return { id, state: "draft", authorityId: String(body.cad.authorityId), cad: body.cad as Draft["cad"], visibility: body.visibility, checks: [], createdBy: "kc|pat", updatedAt: "2026-12-23T18:42:00Z" };
}

/** A registry that keeps drafts, as the real one does, and answers checks with the given results. */
function registry(checks: CheckResult[] = ALL_PASS) {
  const saved: { method: string; body: unknown; ifMatch: string | null }[] = [];
  let revision = 0;
  const fake = new FakeRegistry()
    .signedInAs("publisher", { namespaces: ["acme.example"] })
    .on(/^\/v1\/namespaces$/, page(NAMESPACES))
    .on(/^\/v1\/domains$/, page(DOMAINS))
    .onMethod("POST", /^\/v1\/drafts$/, (_url, body) => {
      saved.push({ method: "POST", body, ifMatch: null });
      revision = 1;
      return { status: 201, body: draftFrom(body as never), headers: { etag: '"1"' } };
    })
    .onMethod("PUT", /^\/v1\/drafts\/d1$/, (_url, body) => {
      saved.push({ method: "PUT", body, ifMatch: null });
      revision += 1;
      return { body: draftFrom(body as never), headers: { etag: `"${revision}"` } };
    })
    .onMethod("POST", /^\/v1\/drafts\/d1\/check$/, { body: { passed: checks.every((c) => c.passed), checks } });
  return { fake, saved };
}

const field = (label: string) => screen.getByLabelText(label, { exact: true });
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });

afterEach(() => vi.useRealTimers());

describe("The Register form's CAD (register-form)", () => {
  it("declares a CAD in the specification's form, every canonical capability declared", () => {
    const form = {
      ...emptyForm("acme.example"),
      name: "Records Retention Authority",
      publisher: "Acme Records Office",
      shortId: "records-retention",
      description: "Retention schedules.",
      domainId: "urn:car:domain:legal",
      covers: "The approved retention schedule.",
      notCovered: "The records themselves.\nContract terms.",
      resourceTypes: "urn:acme:records:schedule",
      entryRef: "crp://acme.example/records",
      endpoints: [{ uri: "https://records.acme.example/mcp", mcpVersions: "2026-07-28", crpVersions: "0.1", signIn: "oauth2" as const, shared: true, selector: "X-Context-Authority" }],
    };
    const cad = toCad(form, DOMAINS);
    expect(cad).toMatchObject({
      authorityId: "urn:car:acme.example:records-retention",
      domains: [{ id: "urn:car:domain:legal", name: "Legal", description: "Legal records" }],
      scope: { description: "The approved retention schedule.", resourceTypeIds: ["urn:acme:records:schedule"], limitations: ["The records themselves.", "Contract terms."] },
      semanticModel: { protocol: "CRP", discovery: { uri: "crp://acme.example/records", endpointIds: ["primary"] } },
      mcpEndpoints: [{ endpointId: "primary", authentication: { required: true, schemes: ["oauth2"] }, authoritySelector: { parameter: "X-Context-Authority", location: "header" } }],
      protocolSupport: { mcp: ["2026-07-28"], crp: ["0.1"] },
      publisher: { publisherId: "urn:car:publisher:acme.example", name: "Acme Records Office" },
    });
    expect((cad.capabilities as { capabilityId: string; supported: boolean }[]).map((c) => [c.capabilityId.split(":").at(-1), c.supported])).toEqual([
      ["context-resolution", true],
      ["context-lenses", false],
      ["context-graph", false],
      ["context-intent", false],
    ]);
  });

  it("reads a saved draft back into the same form", () => {
    const form = { ...emptyForm("acme.example"), name: "N", shortId: "n", resourceTypes: "urn:a\nurn:b", notCovered: "x", visibility: "groups" as const, groups: "legal, audit" };
    const back = fromCad(toCad(form, DOMAINS), toVisibility(form));
    expect(back).toEqual({ ...form, publisher: "", documentation: "", domainId: "" });
    expect(authorityIdOf(back)).toBe("urn:car:acme.example:n");
  });
});

describe("Changing a CAD the form was filled from (register-form)", () => {
  // A published CAD carries more than the form shows: a second domain, endpoint details, capability versions, extensions.
  const published = () => ({
    ...cadFixture(),
    domains: [
      { id: "urn:car:domain:architecture", name: "Architecture", description: "Architecture decisions" },
      { id: "urn:car:domain:legal", name: "Legal", description: "Legal records" },
    ],
  });

  it("keeps everything when nothing was changed, without the fields only the registry writes", () => {
    const base = published();
    const cad = toCad(fromCad(base, { level: "public" }), DOMAINS, base);
    const { version: _v, status: _s, verification: _vf, createdAt: _c, updatedAt: _u, ...declared } = base;
    expect(cad).toEqual(declared);
  });

  it("writes only what changed, and keeps what the form does not show", () => {
    const base = published();
    const form = fromCad(base, { level: "public" });
    const cad = toCad({ ...form, description: "Revised.", notCovered: "Contract terms." }, DOMAINS, base) as typeof base;
    expect(cad.description).toBe("Revised.");
    expect(cad.scope).toEqual({ ...base.scope, limitations: ["Contract terms."] });
    expect(cad.domains).toEqual(base.domains);
    expect(cad.extensions).toEqual(base.extensions);
    expect(cad.mcpEndpoints).toEqual(base.mcpEndpoints);
    expect(cad.capabilities).toEqual(base.capabilities);
  });

  it("changes an endpoint's address and keeps its identifier and the details the form has no field for", () => {
    const base = published();
    const form = fromCad(base, { level: "public" });
    const cad = toCad({ ...form, endpoints: [{ ...form.endpoints[0]!, uri: "https://gateway.acme.example/mcp" }] }, DOMAINS, base) as typeof base;
    expect(cad.mcpEndpoints).toEqual([{ ...base.mcpEndpoints[0], uri: "https://gateway.acme.example/mcp" }]);
    expect(cad.protocolSupport).toEqual(base.protocolSupport);
  });

  it("replaces the domain the form shows and keeps the others", () => {
    const base = { ...published(), domains: [published().domains[0]!, { id: "urn:car:domain:data", name: "Data", description: "Data governance" }] };
    const cad = toCad({ ...fromCad(base, { level: "public" }), domainId: "urn:car:domain:legal" }, DOMAINS, base) as typeof base;
    expect(cad.domains.map((d) => d.id)).toEqual(["urn:car:domain:legal", "urn:car:domain:data"]);
  });

  it("keeps each capability's versions, and an endpoint names only supported ones", () => {
    const base = published();
    const form = fromCad(base, { level: "public" });
    const cad = toCad({ ...form, capabilities: ["urn:crp:capability:context-graph"] }, DOMAINS, base) as typeof base;
    expect(cad.capabilities.find((c) => c.capabilityId === "urn:crp:capability:context-resolution")).toEqual({ capabilityId: "urn:crp:capability:context-resolution", supported: false, versions: ["0.1"] });
    expect(cad.capabilities.find((c) => c.capabilityId === "urn:crp:capability:context-graph")?.supported).toBe(true);
    expect(cad.mcpEndpoints[0]).not.toHaveProperty("capabilityIds");
  });

  it("removes a field the publisher emptied", () => {
    const base = published();
    const cad = toCad({ ...fromCad(base, { level: "public" }), documentation: "" }, DOMAINS, base);
    expect(cad).not.toHaveProperty("documentation");
  });
});

describe("Register page (F9, F10)", () => {
  it("follows the board: identity, scope, endpoint, semantic model and visibility, with Submit for review held back", async () => {
    renderRoute("/registrations/new", registry().fake);
    expect(await screen.findByRole("heading", { level: 1, name: "Register an authority" })).toBeInTheDocument();
    for (const heading of ["Identity", "Scope", "Endpoint", "Semantic model", "Visibility", "Before you submit"]) {
      expect(screen.getByRole("heading", { level: 2, name: heading })).toBeInTheDocument();
    }
    expect(field("Namespace")).toHaveValue("acme.example");
    expect(screen.getByRole("button", { name: "Submit for review" })).toBeDisabled();
    expect(screen.getByText("The checks run once the draft is saved.")).toBeInTheDocument();
  });

  it("saves the draft by itself once the identifier is complete, then shows each check live", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { fake, saved } = registry([...ALL_PASS.slice(0, 3), { check: "endpoint", passed: false, path: "/cad/mcpEndpoints/0/uri", message: "No answer from this address." }, ...ALL_PASS.slice(4)]);
    renderRoute("/registrations/new", fake);
    await screen.findByRole("heading", { level: 1, name: "Register an authority" });
    type("Name", "Records Retention Authority");
    type("Short identifier", "records-retention");
    type("Address", "https://records.acme.example/mcp");
    expect(screen.getByText("urn:car:acme.example:records-retention")).toBeInTheDocument();
    await act(async () => vi.advanceTimersByTime(1600));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toMatchObject({ method: "POST", body: { cad: { authorityId: "urn:car:acme.example:records-retention", name: "Records Retention Authority" }, visibility: { level: "signed-in" } } });

    const checklist = (await screen.findByRole("heading", { level: 2, name: "Before you submit" })).parentElement as HTMLElement;
    await waitFor(() => expect(within(checklist).getAllByLabelText("Passed")).toHaveLength(5));
    expect(within(checklist).getByLabelText("Not yet")).toBeInTheDocument();
    expect(checklist).toHaveTextContent("You can publish to acme.example");
    // The failure also shows at the field.
    expect(field("Address")).toHaveAttribute("aria-invalid", "true");
    expect(field("Address")).toHaveAccessibleDescription("No answer from this address.");
    expect(screen.getByText(/^Draft saved at \d\d:\d\d\.$/)).toBeInTheDocument();
    // A draft that fails a check cannot be submitted.
    expect(screen.getByRole("button", { name: "Submit for review" })).toBeDisabled();
  });

  it("saves again with the draft's ETag after more changes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { fake, saved } = registry();
    const calls: (string | null)[] = [];
    const tracking = fake.onMethod("PUT", /^\/v1\/drafts\/d1$/, (url, body) => {
      calls.push(url.searchParams.get("x"));
      return { body: draftFrom(body as never), headers: { etag: '"2"' } };
    });
    renderRoute("/registrations/new", tracking);
    await screen.findByRole("heading", { level: 1, name: "Register an authority" });
    type("Short identifier", "records-retention");
    await act(async () => vi.advanceTimersByTime(1600));
    await waitFor(() => expect(saved).toHaveLength(1));
    type("Name", "Retention");
    await act(async () => vi.advanceTimersByTime(1600));
    await waitFor(() => expect(tracking.callsTo("PUT", /^\/v1\/drafts\/d1$/)).toHaveLength(1));
    expect(tracking.callsTo("PUT", /^\/v1\/drafts\/d1$/)[0]?.headers?.["if-match"]).toBe('"1"');
  });

  it("saves a name with upper case and underscores, as a CA Provider names its organizations' authorities", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { fake, saved } = registry();
    renderRoute("/registrations/new", fake);
    await screen.findByRole("heading", { level: 1, name: "Register an authority" });
    type("Short identifier", "7dfF8O6mC0Sy4-tmOzjyx_A-steering");
    expect(screen.getByText("urn:car:acme.example:7dfF8O6mC0Sy4-tmOzjyx_A-steering")).toBeInTheDocument();
    expect(screen.queryByText(/^Letters, digits, hyphens and underscores/)).not.toBeInTheDocument();
    await act(async () => vi.advanceTimersByTime(1600));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toMatchObject({ body: { cad: { authorityId: "urn:car:acme.example:7dfF8O6mC0Sy4-tmOzjyx_A-steering" } } });
  });

  it.each(["steering.v2", "-steering", "steering-", "org:steering", `A${"b".repeat(63)}Z`])("does not save the name %s", async (shortId) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { fake, saved } = registry();
    renderRoute("/registrations/new", fake);
    await screen.findByRole("heading", { level: 1, name: "Register an authority" });
    type("Short identifier", shortId);
    await act(async () => vi.advanceTimersByTime(3000));
    expect(saved).toHaveLength(0);
    expect(screen.getByText("Letters, digits, hyphens and underscores, at most 64, not beginning or ending with a hyphen.")).toBeInTheDocument();
  });

  it("does not save before the identifier is complete, and says so", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { fake, saved } = registry();
    renderRoute("/registrations/new", fake);
    await screen.findByRole("heading", { level: 1, name: "Register an authority" });
    type("Name", "Something");
    type("Short identifier", "Not Valid");
    await act(async () => vi.advanceTimersByTime(3000));
    expect(saved).toHaveLength(0);
    expect(screen.getByText("Letters, digits, hyphens and underscores, at most 64, not beginning or ending with a hyphen.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save draft" })).toBeDisabled();
    // Enter in a field submits the form: still nothing is saved.
    await act(async () => fireEvent.submit(field("Name").closest("form") as HTMLFormElement));
    expect(saved).toHaveLength(0);
  });

  it("opens a saved draft in the form, with its last checks", async () => {
    const cad = toCad({ ...emptyForm("acme.example"), name: "Saved One", shortId: "saved-one" }, DOMAINS);
    const fake = registry().fake.on(/^\/v1\/drafts\/d9$/, { body: { ...draftFrom({ cad, visibility: { level: "public" } }, "d9"), checks: ALL_PASS }, headers: { etag: '"4"' } });
    renderRoute("/registrations/drafts/d9", fake);
    expect(await screen.findByDisplayValue("Saved One")).toBeInTheDocument();
    expect(field("Who can find it")).toHaveValue("public");
    expect(screen.getAllByLabelText("Passed")).toHaveLength(6);
  });
});

describe("Submitting and changing (F9, F13)", () => {
  /** A form filled until its first save, with every check passed. */
  async function savedForm(fake: FakeRegistry) {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderRoute("/registrations/new", fake);
    await screen.findByRole("heading", { level: 1, name: "Register an authority" });
    type("Short identifier", "records-retention");
    await act(async () => vi.advanceTimersByTime(1600));
    await waitFor(() => expect(screen.getAllByLabelText("Passed")).toHaveLength(6));
  }

  it("submits a saved draft that passes every check, with its ETag, then shows Registrations", async () => {
    const { fake } = registry();
    fake
      .onMethod("POST", /^\/v1\/drafts\/d1\/submit$/, (_url) => ({ body: { ...draftFrom({ cad: { authorityId: "urn:car:acme.example:records-retention" }, visibility: { level: "public" } }), state: "in_review" }, headers: { etag: '"2"' } }))
      .on(/^\/v1\/drafts$/, page([]))
      .on(/^\/v1\/authorities$/, { body: authorityPage([]) });
    await savedForm(fake);
    const submit = screen.getByRole("button", { name: "Submit for review" });
    expect(submit).toBeEnabled();
    // A change not saved yet holds it back again.
    type("Name", "Retention");
    expect(submit).toBeDisabled();
    await act(async () => vi.advanceTimersByTime(1600));
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);
    expect(await screen.findByRole("heading", { level: 1, name: "Registrations" })).toBeInTheDocument();
    expect(fake.callsTo("POST", /\/submit$/)[0]?.headers?.["if-match"]).toBe('"2"');
  });

  it("shows the checks that fail on submission in the checklist and at their fields", async () => {
    const { fake } = registry();
    const failure = { check: "endpoint", passed: false, path: "/cad/mcpEndpoints/0/uri", message: "No answer from this address." };
    fake.onMethod("POST", /\/submit$/, { status: 422, body: { ...problem(422, "One or more checks failed", "The draft does not pass every check yet."), errors: [failure] } });
    await savedForm(fake);
    fireEvent.click(screen.getByRole("button", { name: "Submit for review" }));
    expect(await screen.findByText("The draft does not pass every check yet.")).toBeInTheDocument();
    expect(screen.getByLabelText("Not yet")).toBeInTheDocument();
    expect(field("Address")).toHaveAccessibleDescription("No answer from this address.");
  });

  it("shows a draft in review as it is, with nothing to change", async () => {
    const cad = toCad({ ...emptyForm("acme.example"), name: "Waiting One", shortId: "waiting-one" }, DOMAINS);
    const draft = { ...draftFrom({ cad, visibility: { level: "public" } }, "d9"), state: "in_review" as const, submittedAt: "2026-12-23T10:00:00Z", checks: ALL_PASS };
    renderRoute("/registrations/drafts/d9", registry().fake.on(/^\/v1\/drafts\/d9$/, { body: draft, headers: { etag: '"3"' } }));
    expect(await screen.findByText("Submitted for review on 23 Dec 2026. It cannot be changed while it waits.")).toBeInTheDocument();
    expect(field("Name")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save draft" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Submit for review" })).toBeDisabled();
  });

  it("starts a change from the published CAD, keeping what the form does not show", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const id = "urn:car:acme.example:architecture";
    const { fake, saved } = registry();
    fake.on(/^\/v1\/drafts$/, page([])).on(/^\/v1\/authorities\/[^/]+$/, { body: description() });
    renderRoute(`/registrations/new?authority=${encodeURIComponent(id)}`, fake);
    expect(await screen.findByRole("heading", { level: 1, name: "Edit Enterprise Architecture Authority" })).toBeInTheDocument();
    expect(fake.requestsTo(/^\/v1\/drafts$/)[0]?.searchParams.get("authorityId")).toBe(id);
    expect(field("Short identifier")).toBeDisabled();
    expect(field("Namespace")).toBeDisabled();
    type("Description", "Revised.");
    await act(async () => vi.advanceTimersByTime(1600));
    await waitFor(() => expect(saved).toHaveLength(1));
    const sent = (saved[0]!.body as { cad: Record<string, unknown> }).cad;
    const { version: _v, status: _s, verification: _vf, createdAt: _c, updatedAt: _u, ...declared } = cadFixture();
    expect(sent).toEqual({ ...declared, description: "Revised." });
  });

  it("opens the authority's open draft instead of starting a second one", async () => {
    const open = { ...draftFrom({ cad: { authorityId: "urn:car:acme.example:architecture", name: "Open One" }, visibility: { level: "public" } }, "d7"), baseVersion: "4" };
    const fake = registry().fake.on(/^\/v1\/drafts$/, page([open])).on(/^\/v1\/drafts\/d7$/, { body: open, headers: { etag: '"5"' } });
    const { router } = renderRoute(`/registrations/new?authority=${encodeURIComponent("urn:car:acme.example:architecture")}`, fake);
    expect(await screen.findByDisplayValue("Open One")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/registrations/drafts/d7");
  });
});

describe("Registrations page", () => {
  it("joins published authorities and drafts, one row per authority", async () => {
    const draft = draftFrom({ cad: { authorityId: "urn:car:acme.example:records-retention", name: "Records Retention Authority" }, visibility: { level: "public" } });
    const change: Draft = { ...draftFrom({ cad: { authorityId: "urn:car:acme.example:architecture", name: "Enterprise Architecture Authority" }, visibility: { level: "public" } }, "d2"), state: "returned", reviewNote: "State what is out of scope" };
    const fake = new FakeRegistry()
      .signedInAs("publisher", { namespaces: ["acme.example"] })
      .on(/^\/v1\/authorities$/, (url) => (url.searchParams.getAll("namespace").join() === "acme.example" ? authorities([result()]) : { body: authorityPage([]) }))
      .on(/^\/v1\/drafts$/, page([draft, change]));
    renderRoute("/registrations", fake);
    const rows = within(await screen.findByRole("table", { name: "Registrations" })).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Enterprise Architecture Authorityurn:car:acme.example:architectureVersion 4ActiveReturnedState what is out of scope");
    expect(within(rows[0]!).getByRole("link", { name: "Enterprise Architecture Authority" })).toHaveAttribute("href", "/registrations/drafts/d2");
    expect(rows[1]).toHaveTextContent("Records Retention Authorityurn:car:acme.example:records-retentionNot publishedDraft");
    expect(screen.getByRole("link", { name: "Register an authority" })).toHaveAttribute("href", "/registrations/new");
    // Every state of what the publisher's groups registered, under their namespaces only.
    const asked = fake.requestsTo(/^\/v1\/authorities$/).at(-1)!;
    expect(asked.searchParams.getAll("namespace")).toEqual(["acme.example"]);
    expect(asked.searchParams.getAll("registration")).toEqual(["pending", "active", "suspended", "deprecated", "withdrawn"]);
  });

  it("is closed to readers", async () => {
    renderRoute("/registrations", new FakeRegistry().signedInAs("reader"));
    expect(await screen.findByText("No access")).toBeInTheDocument();
  });
});

describe("Overlapping authorities on the Authorities page (decision 10)", () => {
  it("flags each authority a warning names, and says with which", async () => {
    const warning = "urn:car:acme.example:architecture and urn:car:acme.example:design both claim the domain urn:car:domain:architecture in the namespace acme.example.";
    const other = result({ authorityId: "urn:car:acme.example:security", name: "Security Policy Authority" });
    renderRoute("/", new FakeRegistry().on(/^\/v1\/domains$/, page([])).on(/^\/v1\/authorities$/, { body: { ...authorityPage([result(), other]), warnings: [warning] } }));
    const rows = within(await screen.findByRole("table", { name: "Authorities" })).getAllByRole("row").slice(1);
    expect(rows[0]).toHaveTextContent(`Shares a domain${warning}`);
    expect(rows[1]).not.toHaveTextContent("Shares a domain");
  });
});
