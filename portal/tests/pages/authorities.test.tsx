import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { domain, problem, result } from "../support/fixtures";
import { authorities, FakeRegistry, page } from "../support/fake-registry";
import { renderRoute } from "../support/render";
import { viewport } from "../support/setup";

const AUTHORITIES = /^\/v1\/authorities$/;
const DOMAINS = /^\/v1\/domains$/;

const security = result({
  authorityId: "urn:car:acme.example:security",
  name: "Security Policy Authority",
  domains: [
    { id: "urn:car:domain:security", name: "Security", description: "Security policies" },
    { id: "urn:car:domain:architecture", name: "Architecture", description: "Architecture decisions" },
  ],
  status: { registration: "deprecated", operation: "available" },
  verification: { state: "not-verified" },
});

const architecture = result({ verification: { state: "verified", verifiedClaims: ["publisher-identity", "endpoint-control"] } });

function registry() {
  return new FakeRegistry()
    .on(DOMAINS, page([domain(), domain({ id: "urn:car:domain:security", name: "Security", authorityCount: 1 })]))
    .on(AUTHORITIES, authorities([architecture, security]));
}

const lastQuery = (fake: FakeRegistry) => Object.fromEntries(fake.requestsTo(AUTHORITIES).at(-1)?.searchParams ?? []);

describe("Authorities page", () => {
  it("lists the authorities with domain, registration and what this registry verified", async () => {
    renderRoute("/", registry());
    const table = await screen.findByRole("table", { name: "Authorities" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByRole("link", { name: "Enterprise Architecture Authority" })).toHaveAttribute("href", "/authorities/urn%3Acar%3Aacme.example%3Aarchitecture");
    expect(rows[0]).toHaveTextContent("urn:car:acme.example:architecture");
    expect(rows[0]).toHaveTextContent("Active");
    expect(rows[0]).toHaveTextContent("Publisher identity, endpoint control");
    expect(rows[1]).toHaveTextContent("Security, Architecture");
    expect(rows[1]).toHaveTextContent("Deprecated");
    expect(rows[1]).toHaveTextContent("Nothing verified");
    expect(screen.getAllByText("2 authorities. Complete result.")[0]).toBeInTheDocument();
    expect(screen.getAllByText("Sorted by name. Order is not a recommendation.")[0]).toBeInTheDocument();
    expect(document.title).toBe("Authorities · Context Authority Registry");
  });

  it("searches once typing pauses and keeps the search in the address", async () => {
    const fake = registry();
    const { router } = renderRoute("/", fake);
    await screen.findByRole("table", { name: "Authorities" });
    fireEvent.change(screen.getByRole("searchbox", { name: "Search authorities" }), { target: { value: "  policy " } });
    await waitFor(() => expect(lastQuery(fake).q).toBe("policy"));
    expect(router.state.location.search).toBe("?q=policy");
    expect(fake.requestsTo(AUTHORITIES)).toHaveLength(2);
  });

  it("filters by domain and registration status from the selects", async () => {
    const fake = registry();
    const { router } = renderRoute("/", fake);
    await screen.findByRole("table", { name: "Authorities" });
    const domainSelect = await screen.findByRole("combobox", { name: "Domain" });
    await within(domainSelect).findByRole("option", { name: "Security" });
    fireEvent.change(domainSelect, { target: { value: "urn:car:domain:security" } });
    await waitFor(() => expect(lastQuery(fake).domain).toBe("urn:car:domain:security"));
    fireEvent.change(screen.getByRole("combobox", { name: "Registration status" }), { target: { value: "withdrawn" } });
    await waitFor(() => expect(lastQuery(fake)).toMatchObject({ domain: "urn:car:domain:security", registration: "withdrawn" }));
    expect(router.state.location.search).toBe("?domain=urn%3Acar%3Adomain%3Asecurity&status=withdrawn");
  });

  it("opens with the filters in the address", async () => {
    const fake = registry();
    renderRoute("/?domain=urn%3Acar%3Adomain%3Asecurity&status=deprecated&q=policy", fake);
    await screen.findByRole("table", { name: "Authorities" });
    expect(lastQuery(fake)).toMatchObject({ q: "policy", domain: "urn:car:domain:security", registration: "deprecated" });
    expect(screen.getByRole("searchbox", { name: "Search authorities" })).toHaveValue("policy");
    expect(screen.getByRole("combobox", { name: "Registration status" })).toHaveValue("deprecated");
  });

  it("ignores a status the registry does not know", async () => {
    const fake = registry();
    renderRoute("/?status=everything", fake);
    await screen.findByRole("table", { name: "Authorities" });
    expect(lastQuery(fake).registration).toBeUndefined();
  });

  it("says when nothing matches and clears the filters", async () => {
    const fake = registry().on(AUTHORITIES, (url) => (url.searchParams.get("q") ? authorities([]) : authorities([result()])));
    const { router } = renderRoute("/?q=nothing", fake);
    expect((await screen.findAllByText("No authorities match"))[0]).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Clear filters" })[0]!);
    await screen.findByRole("link", { name: "Enterprise Architecture Authority" });
    expect(router.state.location.search).toBe("");
  });

  it("says when the registry holds no authorities, without a clear button", async () => {
    renderRoute("/", registry().on(AUTHORITIES, authorities([])));
    expect((await screen.findAllByText("No authorities yet"))[0]).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
  });

  it("shows the registry's problem instead of an empty list, and tries again", async () => {
    let calls = 0;
    const fake = registry().on(AUTHORITIES, () => (++calls === 1 ? { status: 429, body: problem(429, "Too many requests", "Try again in 30 seconds.") } : authorities([result()])));
    renderRoute("/", fake);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Too many requests");
    expect(screen.queryByText(/No authorities/)).toBeNull();
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await screen.findByRole("table", { name: "Authorities" });
  });

  it("says when the registry answered only in part", async () => {
    renderRoute("/", registry().on(AUTHORITIES, authorities([result()], { hasMore: true, nextCursor: "p2" })));
    expect(await screen.findByText(/^1 authority\. Partial result/)).toBeInTheDocument();
  });

  it("fetches the next page on request and adds it to the list", async () => {
    const fake = registry().on(AUTHORITIES, (url) =>
      url.searchParams.get("cursor") === "p2" ? authorities([security], { total: 2 }) : authorities([result()], { hasMore: true, nextCursor: "p2", total: 2 }),
    );
    renderRoute("/", fake);
    fireEvent.click(await screen.findByRole("button", { name: "Show more" }));
    await screen.findByRole("link", { name: "Security Policy Authority" });
    expect(lastQuery(fake).cursor).toBe("p2");
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("on a phone, lists the authorities and filters from a dialog", async () => {
    viewport.phone = true;
    const fake = registry();
    renderRoute("/", fake);
    const list = await screen.findByRole("list", { name: "Authorities" });
    expect(within(list).getAllByRole("listitem")[0]).toHaveTextContent("Verified: publisher identity, endpoint control");
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    const dialog = screen.getByRole("dialog", { name: "Filters" });
    const select = within(dialog).getByLabelText("Domain");
    await within(select).findByRole("option", { name: "Security" });
    fireEvent.change(select, { target: { value: "urn:car:domain:security" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Show authorities" }));
    await waitFor(() => expect(lastQuery(fake).domain).toBe("urn:car:domain:security"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
